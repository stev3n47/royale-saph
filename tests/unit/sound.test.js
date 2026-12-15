import { describe, expect, it } from 'vitest';
import { ARENA } from '../../src/assets/arenaAssets.js';
import { DEFAULT_VOLUMES, createAudio, readVolumes } from '../../src/audio/audio.js';
import {
  DUMP_ASSET,
  HEAR_RANGE,
  MEGA_CRY_RATE,
  MUSIC,
  POKEAPI_CRIES,
  REVEAL_SECONDS,
  SOUNDS,
  cryUrl,
  loopPoints,
  matchSounds,
  moveSound,
  musicUrl,
  placement,
  soundsFor,
  trackFor,
} from '../../src/audio/soundMap.js';
import { MOVE_INFO, partnerFor } from '../../src/gameplay/moves.js';

const at = { playerId: 0, px: 10, py: 10 };

describe('the sounds', () => {
  it('give every move and special a sound', () => {
    for (const id of Object.keys(MOVE_INFO)) expect(moveSound(id), id).toBe(`move:${id}`);
    expect(moveSound('nothing')).toBeNull();
  });

  it('load from pinned commits only', () => {
    for (const [name, def] of Object.entries(SOUNDS)) {
      if (def.synth) continue;
      expect(def.url, name).toMatch(/^https:\/\/raw\.githubusercontent\.com\//);
      expect(def.url.includes(ARENA.commit) || def.url.includes(DUMP_ASSET.commit), name).toBe(true);
      expect(def.gain).toBeGreaterThan(0);
    }
    for (const name of Object.keys(MUSIC)) expect(musicUrl(name)).toContain(`${ARENA.commit}/assets/music/${name}.mp3`);
    expect(musicUrl('nope')).toBeNull();
  });

  it('give each Pokémon its cry, by National Dex number', () => {
    expect(cryUrl(25)).toBe(`https://raw.githubusercontent.com/PokeAPI/cries/${POKEAPI_CRIES.commit}/cries/pokemon/latest/25.ogg`);
    for (const dex of [0, -1, 1026, 2.5, null, undefined]) expect(cryUrl(dex)).toBeNull();
  });
});

describe('the music', () => {
  it('loops at the composer\'s loop points, past the encoder\'s silence if the browser kept it', () => {
    const { ls, ll } = MUSIC.battle1;
    // Each file runs a tenth of a second past its loop end, so the loop end never meets the encoder's end of file.
    const decoded = loopPoints('battle1', (ls + ll + 4410) / 44100);
    expect(decoded).toMatchObject({ offset: 0, loop: true, gain: 1 });
    expect(decoded.loopStart).toBeCloseTo(ls / 44100, 6);
    expect(decoded.loopEnd).toBeCloseTo((ls + ll) / 44100, 6);
    // A browser that ignores the gapless header decodes the encoder's 1105 samples of silence first: skipped.
    const padded = loopPoints('battle1', (ls + ll + 4410 + 1105) / 44100);
    expect(padded.offset).toBeCloseTo(1105 / 44100, 6);
    expect(padded.loopStart).toBeCloseTo((ls + 1105) / 44100, 6);
    expect(padded.loopEnd).toBeCloseTo((ls + ll + 1105) / 44100, 6);
    // Never more than that, and a few samples either way is no silence at all.
    expect(loopPoints('battle1', (ls + ll + 4410) / 44100 + 1).offset).toBeCloseTo(1105 / 44100, 6);
    expect(loopPoints('battle1', (ls + ll + 4410 + 40) / 44100).offset).toBe(0);
    expect(loopPoints('defeat', MUSIC.defeat.n / 44100)).toMatchObject({ offset: 0, loop: false, gain: 1.4 });
    expect(loopPoints('nope', 10)).toBeNull();
  });

  it('follows the match: the town on the menus, battle themes that grow as trainers fall, a jingle at the end', () => {
    expect(trackFor({ screen: 'menu' })).toBe('town');
    expect(trackFor({ screen: 'select' })).toBe('town');
    expect(trackFor({ screen: 'boot' })).toBeNull();
    expect(trackFor({ screen: 'match', alive: 24, seed: 1 })).toBe('battle2');
    expect(trackFor({ screen: 'match', alive: 24, seed: 2 })).toBe('battle1');
    expect(trackFor({ screen: 'pause', alive: 24, seed: 2 })).toBe('battle1');
    expect(trackFor({ screen: 'match', alive: 6, seed: 1 })).toBe('decisive2');
    expect(trackFor({ screen: 'match', alive: 2, seed: 1 })).toBe('final');
    expect(trackFor({ screen: 'over', won: true })).toBe('victory');
    expect(trackFor({ screen: 'over', won: false })).toBe('defeat');
    for (const screen of ['menu', 'match', 'over']) for (const alive of [1, 3, 24]) {
      const track = trackFor({ screen, alive, seed: 7 });
      expect(MUSIC[track], track).toBeTruthy();
    }
  });
});

describe('where a sound is heard', () => {
  it('fades with distance and pans to the side it is on', () => {
    expect(placement(0, 0)).toEqual({ gain: 1, pan: 0 });
    const right = placement(6, 0);
    expect(right.gain).toBeCloseTo(0.5, 6);
    expect(right.pan).toBeGreaterThan(0);
    expect(placement(-6, 0).pan).toBeCloseTo(-right.pan, 6);
    expect(placement(0, 12).pan).toBe(0);
    expect(placement(100, 0)).toBeNull();
    expect(placement(HEAR_RANGE + 0.1, 0)).toBeNull();
    expect(placement(-30, 0)).toBeNull();
    expect(Math.abs(placement(-HEAR_RANGE, 0).pan)).toBeLessThanOrEqual(1);
  });
});

describe('what each event sounds like', () => {
  it('plays your own at full volume, a rival\'s nearby quieter, and none far away', () => {
    expect(soundsFor({ type: 'attack', id: 0, move: 'fire', x: 10, y: 10 }, at)).toEqual([{ sound: 'move:fire', gain: 1, pan: 0, delay: 0, rate: 1 }]);
    const near = soundsFor({ type: 'attack', id: 3, move: 'water', x: 16, y: 10 }, at);
    expect(near).toHaveLength(1);
    expect(near[0].gain).toBeLessThan(1);
    expect(near[0].pan).toBeGreaterThan(0);
    expect(soundsFor({ type: 'attack', id: 3, move: 'water', x: 60, y: 10 }, at)).toEqual([]);
    // A hit on you, or by you, is yours wherever it is.
    expect(soundsFor({ type: 'hit', id: 5, by: 0, effect: 'super', x: 30, y: 10 }, at)[0]).toMatchObject({ sound: 'hitSuper', gain: 1 });
    expect(soundsFor({ type: 'hit', id: 0, by: 5, effect: 'weak', x: 10, y: 10 }, at)[0].sound).toBe('hitWeak');
    expect(soundsFor({ type: 'hit', id: 2, by: 5, effect: 'normal', x: 12, y: 10 }, at)[0].sound).toBe('hit');
    // Wild Pokémon: your hits at full volume, their faint with a lower cry.
    expect(soundsFor({ type: 'wildHit', wild: 3, by: 0, effect: 'super', x: 30, y: 10 }, at)[0]).toMatchObject({ sound: 'hitSuper', gain: 1 });
    const faint = soundsFor({ type: 'wildFaint', wild: 3, dex: 16, by: 0, x: 11, y: 10 }, at);
    expect(faint.map((c) => c.sound ?? c.cry)).toEqual(['ko', 16]);
    expect(faint[1].rate).toBeLessThan(1);
    expect(soundsFor({ type: 'ballMiss', id: 0, x: 11, y: 10 }, at)[0].sound).toBe('wobble');
    // A wild Pokémon fighting back: its move, and a cry as it turns on someone, full volume when that's you.
    expect(soundsFor({ type: 'wildAttack', wild: 3, dex: 16, move: 'normal', at: 4, x: 14, y: 10 }, at)[0].sound).toBe('move:normal');
    expect(soundsFor({ type: 'wildAngry', wild: 3, dex: 16, at: 0, x: 30, y: 10 }, at)).toEqual([{ cry: 16, gain: 1, pan: 0, delay: 0, rate: expect.any(Number) }]);
  });

  it('marks your big moments: a cut-in and quieter music for your special, a fanfare for your catch', () => {
    const yours = soundsFor({ type: 'special', id: 0, move: 'special:fire', x: 10, y: 10 }, at);
    expect(yours.map((c) => c.sound ?? 'duck')).toEqual(['move:special:fire', 'cutIn', 'duck']);
    const theirs = soundsFor({ type: 'special', id: 4, move: 'special:fire', x: 12, y: 10 }, at);
    expect(theirs.map((c) => c.sound)).toEqual(['move:special:fire']);
    expect(soundsFor({ type: 'caught', id: 0, x: 10, y: 10 }, at).map((c) => c.sound ?? 'duck')).toEqual(['caught', 'joinTeam', 'duck']);
    expect(soundsFor({ type: 'caught', id: 4, x: 12, y: 10 }, at).map((c) => c.sound)).toEqual(['caught']);
    // Only you hear your meters fill and your pickups.
    expect(soundsFor({ type: 'specialReady', id: 4, x: 10, y: 10 }, at)).toEqual([]);
    expect(soundsFor({ type: 'specialReady', id: 0, x: 10, y: 10 }, at)[0].sound).toBe('specialReady');
    expect(soundsFor({ type: 'megaReady', id: 0, x: 10, y: 10 }, at)[0].sound).toBe('megaReady');
    expect(soundsFor({ type: 'pickup', id: 4, x: 10, y: 10 }, at)).toEqual([]);
    expect(soundsFor({ type: 'heal', id: 0, x: 10, y: 10 }, at)[0].sound).toBe('heal');
  });

  it('has a Pokémon cry as it comes out, evolves, Mega Evolves or breaks free', () => {
    const out = soundsFor({ type: 'sendOut', id: 0, dex: 4, x: 10, y: 10, delay: 1 }, at);
    expect(out.map((c) => c.sound ?? `cry ${c.cry}`)).toEqual(['throw', 'sendOut', 'cry 4']);
    expect(out[1].delay).toBe(1);
    expect(out[2].delay).toBeGreaterThan(1);
    const evolved = soundsFor({ type: 'evolve', id: 0, to: 5, x: 10, y: 10 }, at);
    expect(evolved.map((c) => c.sound ?? c.cry ?? 'duck')).toEqual(['levelUp', 'duck', 5]);
    expect(evolved[2].delay).toBe(REVEAL_SECONDS);
    // A power-up has no new species, and no cry.
    expect(soundsFor({ type: 'evolve', id: 3, to: 0, x: 11, y: 10 }, at).map((c) => c.sound)).toEqual(['evolve']);
    const mega = soundsFor({ type: 'mega', id: 3, dex: 6, x: 11, y: 10 }, at);
    expect(mega.find((c) => c.cry)).toMatchObject({ cry: 6, rate: MEGA_CRY_RATE });
    expect(soundsFor({ type: 'breakOut', id: 0, dex: 79, x: 10, y: 10 }, at).map((c) => c.sound ?? c.cry)).toEqual(['breakOut', 79]);
  });

  it('sounds the storm\'s alarm as it starts to close, wherever you are', () => {
    expect(soundsFor({ type: 'storm', stage: 'shrink', phase: 1 }, at)).toEqual([{ sound: 'storm', gain: 1, pan: 0, delay: 0, rate: 1 }]);
    expect(soundsFor({ type: 'storm', stage: 'wait', phase: 1 }, at)).toEqual([]);
  });

  it('names only sounds that exist', () => {
    const events = [
      ...Object.keys(MOVE_INFO).map((move) => ({ type: move.startsWith('special:') ? 'special' : 'attack', move })),
      { type: 'strike' },
      ...['super', 'weak', 'normal'].map((effect) => ({ type: 'hit', effect })),
      { type: 'dodge' },
      { type: 'shotEnd', reason: 'cut' },
      { type: 'shotEnd', reason: 'clash' },
      { type: 'roll' },
      { type: 'pickup' },
      { type: 'heal' },
      { type: 'evolve', to: 2 },
      { type: 'specialReady' },
      { type: 'megaReady' },
      { type: 'mega', dex: 6 },
      { type: 'ballThrow' },
      { type: 'ballLand' },
      { type: 'ballWobble' },
      { type: 'caught' },
      { type: 'breakOut', dex: 16 },
      { type: 'sendOut', dex: 1, delay: 1 },
      { type: 'recall' },
      { type: 'eliminated' },
      { type: 'storm', stage: 'shrink' },
    ];
    let cues = 0;
    for (const e of events) {
      const list = soundsFor({ id: 0, x: 10, y: 10, ...e }, at);
      expect(list.length, e.type).toBeGreaterThan(0);
      for (const cue of list) {
        cues++;
        if (cue.sound) expect(SOUNDS[cue.sound], cue.sound).toBeTruthy();
        else if (cue.cry !== undefined) expect(cryUrl(cue.cry)).toBeTruthy();
        else expect(cue.duck).toBeGreaterThan(0);
      }
    }
    expect(cues).toBeGreaterThan(events.length);
    expect(soundsFor({ type: 'shotEnd', reason: 'wall', id: 0, x: 10, y: 10 }, at)).toEqual([]);
    expect(soundsFor({ type: 'winner', id: 0, x: 10, y: 10 }, at)).toEqual([]);
  });

  it('downloads a match\'s move sounds ahead of need', () => {
    const actors = [partnerFor(6), partnerFor(25)];
    const names = matchSounds(actors);
    for (const name of ['move:fire', 'move:special:fire', 'move:electric', 'move:special:electric', 'hit', 'throw']) expect(names).toContain(name);
    for (const name of names) expect(SOUNDS[name], name).toBeTruthy();
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('the volumes', () => {
  const store = (value) => {
    const data = new Map(value === undefined ? [] : [['royale-saph.audio', value]]);
    return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), data };
  };

  it('are kept between visits, within 0 to 1, with defaults for anything missing or broken', () => {
    expect(readVolumes(null)).toEqual(DEFAULT_VOLUMES);
    expect(readVolumes(store('not json'))).toEqual(DEFAULT_VOLUMES);
    expect(readVolumes(store(JSON.stringify({ music: 0.25 })))).toEqual({ ...DEFAULT_VOLUMES, music: 0.25 });
    expect(readVolumes(store(JSON.stringify({ master: 4, effects: -1, music: 'loud' })))).toEqual({ ...DEFAULT_VOLUMES, master: 1, effects: 0 });
  });

  it('save as they change', () => {
    const storage = store();
    const audio = createAudio({ storage, gestures: null, fetch: null });
    audio.setVolume('music', 0.4);
    audio.setVolume('effects', 7);
    audio.setVolume('bogus', 1);
    expect(audio.volumes).toEqual({ ...DEFAULT_VOLUMES, music: 0.4, effects: 1 });
    expect(JSON.parse(storage.data.get('royale-saph.audio'))).toEqual({ ...DEFAULT_VOLUMES, music: 0.4, effects: 1 });
    expect(readVolumes(storage)).toEqual(audio.volumes);
  });
});

/** Just enough of Web Audio to see what would play. */
function fakeContext() {
  const param = (value) => ({
    value,
    setValueAtTime(v) {
      this.value = v;
    },
    setTargetAtTime(v) {
      this.value = v;
    },
    linearRampToValueAtTime(v) {
      this.value = v;
    },
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  const node = (extra = {}) => ({ connect: (next) => next, disconnect() {}, ...extra });
  const ctx = {
    state: 'suspended',
    currentTime: 0,
    sampleRate: 8000,
    destination: node(),
    sources: [],
    resume() {
      ctx.state = 'running';
      return Promise.resolve();
    },
    suspend() {
      ctx.state = 'suspended';
      return Promise.resolve();
    },
    close() {},
    createGain: () => node({ gain: param(1) }),
    createStereoPanner: () => node({ pan: param(0) }),
    createBufferSource() {
      const source = node({
        playbackRate: param(1),
        start(when, offset) {
          source.started = { when, offset };
        },
        stop() {},
      });
      ctx.sources.push(source);
      return source;
    },
    createOscillator: () => node({ frequency: param(440), start() {}, stop() {} }),
    createBiquadFilter: () => node({ frequency: param(350), Q: param(1) }),
    createBuffer: (channels, length) => ({ getChannelData: () => new Float32Array(length) }),
    decodeAudioData(data, ok) {
      ok({ duration: data.duration });
    },
  };
  return ctx;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the mixer', () => {
  function setup() {
    const gestures = new EventTarget();
    const fetched = [];
    let ctx = null;
    const audio = createAudio({
      storage: null,
      gestures,
      createContext: () => (ctx = fakeContext()),
      fetch: (url) => {
        fetched.push(url);
        const name = url.split('/').pop().replace('.mp3', '');
        const duration = MUSIC[name] ? (MUSIC[name].n ?? MUSIC[name].ls + MUSIC[name].ll + 4410) / 44100 : 0.5;
        return Promise.resolve({ ok: !url.includes('missing'), status: 404, arrayBuffer: () => Promise.resolve({ duration }) });
      },
    });
    return { audio, gestures, fetched, ctx: () => ctx };
  }

  it('waits for a tap or a key before it makes or downloads anything', async () => {
    const { audio, gestures, fetched, ctx } = setup();
    audio.music('town');
    audio.handle([{ type: 'attack', id: 0, move: 'fire', x: 0, y: 0 }]);
    await flush();
    expect(ctx()).toBeNull();
    expect(fetched).toEqual([]);
    expect(audio.report.state).toBe('locked');
    gestures.dispatchEvent(new Event('keydown'));
    await flush();
    expect(audio.report.state).toBe('running');
    expect(fetched).toEqual([musicUrl('town')]);
    const [music] = ctx().sources;
    expect(music.loop).toBe(true);
    expect(music.started.offset).toBe(0);
    expect(music.loopStart).toBeCloseTo(MUSIC.town.ls / 44100, 6);
    expect(audio.report.music).toBe('town');
  });

  it('plays a match\'s events and cries, and stays silent for what fails to load', async () => {
    const { audio, gestures, fetched, ctx } = setup();
    gestures.dispatchEvent(new Event('pointerdown'));
    await flush();
    audio.listen(0, 10, 10);
    audio.handle([
      { type: 'attack', id: 0, move: 'fire', x: 10, y: 10 },
      { type: 'attack', id: 3, move: 'fire', x: 90, y: 10 },
      { type: 'breakOut', id: 0, dex: 79, x: 10, y: 10 },
    ]);
    await flush();
    await flush();
    expect(fetched).toEqual([SOUNDS['move:fire'].url, SOUNDS.breakOut.url, cryUrl(79)]);
    expect(ctx().sources).toHaveLength(3);
    expect(audio.report.played).toBe(3);
    audio.play({ sound: 'missing' });
    audio.cry(0);
    expect(fetched).toHaveLength(3);
  });

  it('turns the music down under the pause menu and switches tracks with a fade', async () => {
    const { audio, gestures, ctx } = setup();
    gestures.dispatchEvent(new Event('pointerdown'));
    audio.music('battle1');
    await flush();
    audio.setPaused(true);
    audio.music('final');
    await flush();
    expect(audio.report.music).toBe('final');
    const [first, second] = ctx().sources;
    expect(first.buffer.duration).toBeCloseTo((MUSIC.battle1.ls + MUSIC.battle1.ll + 4410) / 44100, 6);
    expect(second.buffer.duration).toBeCloseTo((MUSIC.final.ls + MUSIC.final.ll + 4410) / 44100, 6);
    // The same track asked for again is left playing.
    audio.music('final');
    await flush();
    expect(ctx().sources).toHaveLength(2);
    audio.music(null);
    expect(audio.report.music).toBeNull();
  });
});
