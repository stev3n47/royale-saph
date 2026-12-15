// The game's sound: music, effects and cries through Web Audio, on three volumes the player sets (master, music,
// effects) that are kept between visits. Browsers allow sound only after a tap or a key, so nothing is created or
// downloaded before the first one. Each file downloads the first time it is wanted and is kept for the session;
// one that fails stays silent. soundMap.js says what plays when.
import { MUSIC_LEVEL, SOUNDS, cryUrl, loopPoints, musicUrl, soundsFor } from './soundMap.js';

const STORAGE_KEY = 'royale-saph.audio';
export const DEFAULT_VOLUMES = Object.freeze({ master: 0.8, music: 0.7, effects: 0.9 });
/** Music under the pause menu plays this much quieter. */
const PAUSED_MUSIC = 0.35;
/** How far music dips under a big moment of yours (a cut-in, a fanfare). */
const DUCK_LEVEL = 0.35;
const FADE_OUT = 0.8;
const FADE_IN = 0.4;
/** At most this many effects at once, and this many cries. */
const MAX_VOICES = 14;
const MAX_CRIES = 3;
const CRY_GAIN = 0.55;
/** The same sound again within this many seconds is skipped, unless it is louder. */
const REPEAT_GAP = 0.04;
/** A sound still downloading when it is wanted plays if it arrives within this many seconds, or not at all. */
const LATE_LIMIT = 0.25;

/** Volumes from storage, each 0 to 1; the defaults for any missing or broken. */
export function readVolumes(storage) {
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null') ?? {};
    const out = { ...DEFAULT_VOLUMES };
    for (const key of Object.keys(out)) {
      const v = Number(saved[key]);
      if (saved[key] !== undefined && Number.isFinite(v)) out[key] = Math.max(0, Math.min(1, v));
    }
    return out;
  } catch {
    return { ...DEFAULT_VOLUMES };
  }
}

function writeVolumes(storage, volumes) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(volumes));
  } catch {
    // Private browsing and full storage keep the volumes for this visit only.
  }
}

/**
 * @param {object} [options]
 * @param {Storage|null} [options.storage] - where the volumes are kept (localStorage)
 * @param {EventTarget|null} [options.gestures] - where the first tap or key unlocks sound (window)
 * @param {() => AudioContext} [options.createContext]
 * @param {typeof fetch} [options.fetch]
 */
export function createAudio({
  storage = globalThis.localStorage ?? null,
  gestures = globalThis.window ?? null,
  createContext = () => new (globalThis.AudioContext ?? globalThis.webkitAudioContext)(),
  fetch: fetchFile = globalThis.fetch?.bind(globalThis),
} = {}) {
  const volumes = readVolumes(storage);
  /** { state: 'locked'|'running'|'suspended'|'unsupported', music, loaded, failed, played, voices }. */
  const report = { state: 'locked', music: null, loaded: 0, failed: 0, played: 0, voices: 0 };
  let ctx = null;
  let master = null;
  let musicBus = null;
  let sfxBus = null;
  let noise = null;
  const buffers = new Map(); // url -> Promise<AudioBuffer|null>
  const lastPlayed = new Map(); // sound -> { time, gain }
  let voices = 0;
  let cries = 0;
  let paused = false;
  let hidden = false;
  let duckUntil = 0;
  let wanted = null;
  let current = null; // { name, source, gain }
  let pending = null; // a track still downloading
  let musicToken = 0;
  let listener = { id: -1, x: 0, y: 0 };

  function applyVolumes(ramp = 0.05) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const duck = ctx.currentTime < duckUntil ? DUCK_LEVEL : 1;
    master.gain.setTargetAtTime(volumes.master, t, ramp);
    musicBus.gain.setTargetAtTime(volumes.music * MUSIC_LEVEL * (paused ? PAUSED_MUSIC : 1) * duck, t, ramp);
    sfxBus.gain.setTargetAtTime(volumes.effects, t, ramp);
  }

  /** The first tap or key: sound starts, and the music that was wanted. */
  function unlock() {
    if (!ctx) {
      try {
        ctx = createContext();
      } catch {
        report.state = 'unsupported';
        removeGestures();
        return;
      }
      master = ctx.createGain();
      master.connect(ctx.destination);
      musicBus = ctx.createGain();
      musicBus.connect(master);
      sfxBus = ctx.createGain();
      sfxBus.connect(master);
      musicBus.gain.value = 0;
      ctx.onstatechange = () => {
        report.state = ctx.state;
      };
      applyVolumes(0.01);
      // The music starts downloading at once; it plays once sound is running.
      startMusic(wanted);
    }
    report.state = ctx.state;
    if (ctx.state === 'running') {
      removeGestures();
      return;
    }
    if (hidden) return;
    ctx
      .resume?.()
      .then(() => {
        report.state = ctx?.state ?? report.state;
        if (ctx?.state === 'running') removeGestures();
      })
      .catch(() => {});
  }
  const gestureTypes = ['pointerdown', 'keydown', 'touchend'];
  function removeGestures() {
    for (const type of gestureTypes) gestures?.removeEventListener(type, unlock, true);
  }
  for (const type of gestureTypes) gestures?.addEventListener(type, unlock, true);

  // A hidden tab is silent.
  const doc = globalThis.document;
  const onVisibility = () => {
    hidden = doc.visibilityState === 'hidden';
    if (!ctx) return;
    if (hidden) ctx.suspend?.().catch(() => {});
    else ctx.resume?.().catch(() => {});
  };
  doc?.addEventListener?.('visibilitychange', onVisibility);

  /** A file, downloaded and decoded once: its AudioBuffer, or null if it failed. */
  function load(url) {
    if (!url || !ctx || !fetchFile) return Promise.resolve(null);
    if (!buffers.has(url)) {
      const loading = fetchFile(url, { mode: 'cors' })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((data) => new Promise((resolve, reject) => ctx.decodeAudioData(data, resolve, reject)))
        .then((buffer) => {
          report.loaded++;
          return buffer;
        })
        .catch((err) => {
          report.failed++;
          console.warn(`[audio] ${url.split('/').pop()}: ${err?.message ?? err}`);
          return null;
        });
      loading.then((buffer) => {
        loading.buffer = buffer;
      });
      buffers.set(url, loading);
    }
    return buffers.get(url);
  }

  /** Plays `buffer` now (plus `delay`) through a gain and a pan into `bus`; calls `done` when it ends. */
  function startBuffer(buffer, { gain, pan, delay, rate }, bus, done) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate ?? 1;
    const amp = ctx.createGain();
    amp.gain.value = gain;
    let out = amp;
    if (pan && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      amp.connect(panner);
      out = panner;
    }
    source.connect(amp);
    out.connect(bus);
    source.onended = () => {
      out.disconnect();
      if (out !== amp) amp.disconnect();
      done?.();
    };
    source.start(ctx.currentTime + Math.max(0, delay ?? 0));
    report.played++;
  }

  const running = () => ctx && ctx.state === 'running' && !hidden;

  /** Plays a cue from soundsFor() or a sound by name: { sound, gain, pan, delay, rate } or { cry, ... }. */
  function play(cue) {
    if (!running()) return;
    if (cue.duck) {
      duckUntil = Math.max(duckUntil, ctx.currentTime + cue.duck);
      applyVolumes(0.08);
      setTimeout(() => applyVolumes(0.3), cue.duck * 1000 + 20);
      return;
    }
    if (cue.cry !== undefined) return playCry(cue);
    const def = SOUNDS[cue.sound];
    if (!def) return;
    const gain = (cue.gain ?? 1) * def.gain;
    const last = lastPlayed.get(cue.sound);
    if (last && ctx.currentTime - last.time < REPEAT_GAP && gain <= last.gain) return;
    if (voices >= MAX_VOICES) return;
    lastPlayed.set(cue.sound, { time: ctx.currentTime, gain });
    if (def.synth) {
      voices++;
      report.voices = voices;
      synthesize(def.synth, { ...cue, gain }, () => (report.voices = --voices));
      return;
    }
    const wantedAt = ctx.currentTime;
    const start = (buffer) => {
      if (!buffer || !running() || ctx.currentTime - wantedAt > LATE_LIMIT || voices >= MAX_VOICES) return;
      voices++;
      report.voices = voices;
      startBuffer(buffer, { ...cue, gain }, sfxBus, () => (report.voices = --voices));
    };
    const loading = load(def.url);
    if (loading.buffer !== undefined) start(loading.buffer);
    else loading.then(start);
  }

  /** A Pokémon's cry: { cry: dex, gain, pan, delay, rate }. */
  function playCry(cue) {
    const url = cryUrl(cue.cry);
    if (!url || cries >= MAX_CRIES) return;
    const wantedAt = ctx.currentTime;
    load(url).then((buffer) => {
      // A cry waits longer than an effect: it is never part of a quick exchange.
      if (!buffer || !running() || cries >= MAX_CRIES || ctx.currentTime - wantedAt > 1.5) return;
      cries++;
      startBuffer(buffer, { ...cue, gain: (cue.gain ?? 1) * CRY_GAIN }, sfxBus, () => cries--);
    });
  }

  function startMusic(name) {
    if (!ctx) return;
    if (current?.name === name || (name && pending === name)) return;
    const token = ++musicToken;
    pending = name;
    if (current) {
      const { source, gain } = current;
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + FADE_OUT);
      try {
        source.stop(t + FADE_OUT + 0.05);
      } catch {
        // Already stopped.
      }
      current = null;
    }
    report.music = name;
    if (!name) return;
    load(musicUrl(name)).then((buffer) => {
      if (token !== musicToken || !ctx) return;
      pending = null;
      if (!buffer) return;
      const points = loopPoints(name, buffer.duration);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = points.loop;
      if (points.loop) {
        source.loopStart = points.loopStart;
        source.loopEnd = points.loopEnd;
      }
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(points.gain, t + FADE_IN);
      source.connect(gain).connect(musicBus);
      source.start(t, points.offset);
      source.onended = () => gain.disconnect();
      current = { name, source, gain };
    });
  }

  /** The synthesized sounds: short enough to build each time, from oscillators and a noise buffer. */
  function synthesize(name, { gain, pan, delay }, done) {
    const t = ctx.currentTime + Math.max(0, delay ?? 0);
    const out = ctx.createGain();
    out.gain.value = gain;
    let node = out;
    if (pan && ctx.createStereoPanner) {
      node = ctx.createStereoPanner();
      node.pan.value = pan;
      out.connect(node);
    }
    node.connect(sfxBus);
    let end = t;
    const tone = (type, freq, at, length, level = 1, to = null) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, at);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, at + length);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(level, at + 0.008);
      env.gain.exponentialRampToValueAtTime(0.001, at + length);
      osc.connect(env).connect(out);
      osc.start(at);
      osc.stop(at + length + 0.02);
      end = Math.max(end, at + length + 0.02);
      return osc;
    };
    const whoosh = (from, to, length, level = 1) => {
      if (!noise) {
        noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = noise.getChannelData(0);
        // A fixed pattern: the same whoosh every time, and no draw on anyone's random numbers.
        let s = 0x9e3779b9;
        for (let i = 0; i < data.length; i++) {
          s ^= s << 13;
          s ^= s >>> 17;
          s ^= s << 5;
          data[i] = ((s >>> 0) / 0xffffffff) * 2 - 1;
        }
      }
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(from, t);
      filter.frequency.exponentialRampToValueAtTime(to, t + length);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level, t + length * 0.3);
      env.gain.exponentialRampToValueAtTime(0.001, t + length);
      src.connect(filter).connect(env).connect(out);
      src.start(t);
      src.stop(t + length + 0.02);
      end = Math.max(end, t + length + 0.02);
    };
    if (name === 'whoosh') whoosh(700, 2600, 0.2, 0.9);
    else if (name === 'swish') whoosh(500, 5000, 0.42, 1);
    else if (name === 'ready') {
      tone('triangle', 1318.5, t, 0.12, 0.6);
      tone('triangle', 1760, t + 0.09, 0.22, 0.6);
    } else if (name === 'megaReady') {
      [1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone('triangle', f, t + i * 0.07, 0.2, 0.55));
    } else if (name === 'megaChord') {
      tone('sawtooth', 110, t, 0.7, 0.25, 440);
      tone('square', 220, t, 0.7, 0.12, 880);
      [523.25, 659.25, 784, 1046.5].forEach((f) => tone('triangle', f, t + 0.68, 0.7, 0.3));
    } else if (name === 'alarm') {
      for (let i = 0; i < 3; i++) {
        tone('square', 660, t + i * 0.28, 0.12, 0.5);
        tone('square', 880, t + i * 0.28 + 0.13, 0.12, 0.5);
      }
    }
    setTimeout(() => {
      node.disconnect();
      if (node !== out) out.disconnect();
      done?.();
    }, (end - ctx.currentTime) * 1000 + 50);
  }

  return {
    report,
    /** The volumes, 0 to 1: { master, music, effects }. */
    get volumes() {
      return { ...volumes };
    },
    setVolume(kind, value) {
      if (!(kind in volumes)) return;
      volumes[kind] = Math.max(0, Math.min(1, Number(value) || 0));
      writeVolumes(storage, volumes);
      applyVolumes();
    },
    /** The music for now, by name (soundMap.js's MUSIC), or null for none. Switching fades one out and the next in. */
    music(name) {
      wanted = name ?? null;
      startMusic(wanted);
    },
    /** Under the pause menu the music plays quieter. */
    setPaused(on) {
      paused = Boolean(on);
      applyVolumes(0.15);
    },
    /** Downloads these sounds (keys of SOUNDS) or music tracks ahead of need, once sound is on. */
    preload(names) {
      if (!ctx) return;
      for (const name of names) load(SOUNDS[name]?.url ?? musicUrl(name));
    },
    /** Whose ears: the player's trainer id and where they are. */
    listen(id, x, y) {
      listener = { id, x, y };
    },
    /** Plays the sounds of these events, from where the listener is. */
    handle(events) {
      if (!running()) return;
      const at = { playerId: listener.id, px: listener.x, py: listener.y };
      for (const e of events) for (const cue of soundsFor(e, at)) play(cue);
    },
    play,
    /** Plays a sound by name, in the middle at full volume. */
    ui(sound) {
      play({ sound, gain: 1, pan: 0, delay: 0, rate: 1 });
    },
    /** Plays the cry of Pokémon `dex`. */
    cry(dex, options = {}) {
      if (running()) play({ cry: dex, gain: 1, pan: 0, delay: 0, rate: 1, ...options });
    },
    dispose() {
      removeGestures();
      doc?.removeEventListener?.('visibilitychange', onVisibility);
      ctx?.close?.();
      ctx = null;
    },
  };
}
