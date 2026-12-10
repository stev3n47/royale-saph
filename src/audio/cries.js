// Audio stub for Phase 1: plays a starter's cry when one is picked. Ogg where
// the browser supports it (not iOS Safari), else m4a; any failure is silent.

let oggSupport = null;

function canPlayOgg() {
  if (oggSupport === null) {
    try {
      oggSupport = new Audio().canPlayType('audio/ogg; codecs=vorbis') !== '';
    } catch {
      oggSupport = false;
    }
  }
  return oggSupport;
}

/** @param {{ ogg: string|null, m4a: string|null }|null} cry - resolved URLs */
export function playCry(cry) {
  if (!cry) return;
  const url = (canPlayOgg() && cry.ogg) || cry.m4a;
  if (!url) return;
  try {
    const audio = new Audio();
    if (/^https:\/\//.test(url)) audio.crossOrigin = 'anonymous';
    audio.volume = 0.5;
    audio.addEventListener('error', () => {}, { once: true });
    audio.src = url;
    audio.play().catch(() => {});
  } catch {
    // Silent on any failure.
  }
}
