// SpriteCollab's AnimData.xml: which animations a sprite folder has, their frame sizes and timings. Every
// animation is a sheet, <Name>-Anim.png, of FrameWidth x FrameHeight frames: one column per frame, and one row per
// facing in the pmd8 order (down, down-right, right, up-right, up, up-left, left, down-left), or a single row for
// animations that face no way. An animation can borrow another's sheet with <CopyOf>. Durations are in 1/60 s
// ticks. THREE-free: no DOMParser either, so it runs in Node for the tests.

/** The text of the first <tag> in `xml`, or null. */
function tagText(xml, tag) {
  const match = new RegExp(`<${tag}>\\s*([^<]*?)\\s*</${tag}>`).exec(xml);
  return match ? match[1] : null;
}

const number = (text) => (text === null || text === '' ? null : Number(text));

/**
 * Parses AnimData.xml into { shadowSize, anims: { [name]: { name, index, copyOf, frameWidth, frameHeight,
 * durations, rushFrame, hitFrame, returnFrame } } }. Animations that only copy another keep copyOf and no frames.
 */
export function parseAnimData(xml) {
  const anims = {};
  for (const [, body] of xml.matchAll(/<Anim>([\s\S]*?)<\/Anim>/g)) {
    const name = tagText(body, 'Name');
    if (!name) continue;
    const durations = [...body.matchAll(/<Duration>\s*(\d+)\s*<\/Duration>/g)].map(([, d]) => Math.max(1, Number(d)));
    anims[name] = {
      name,
      index: number(tagText(body, 'Index')),
      copyOf: tagText(body, 'CopyOf'),
      frameWidth: number(tagText(body, 'FrameWidth')),
      frameHeight: number(tagText(body, 'FrameHeight')),
      durations,
      rushFrame: number(tagText(body, 'RushFrame')),
      hitFrame: number(tagText(body, 'HitFrame')),
      returnFrame: number(tagText(body, 'ReturnFrame')),
    };
  }
  return { shadowSize: number(tagText(xml, 'ShadowSize')) ?? 1, anims };
}

/**
 * An animation with its CopyOf links followed: { name, file, frameWidth, frameHeight, durations, hitFrame }, where
 * `file` names the sheet (<file>-Anim.png); null if it is missing, loops or has no frames.
 */
export function resolveAnim(data, name) {
  let anim = data.anims[name];
  for (let hops = 0; anim?.copyOf && hops < 8; hops++) anim = data.anims[anim.copyOf];
  if (!anim || anim.copyOf || !anim.frameWidth || !anim.frameHeight || !anim.durations.length) return null;
  return { name, file: anim.name, frameWidth: anim.frameWidth, frameHeight: anim.frameHeight, durations: anim.durations, hitFrame: anim.hitFrame };
}

/** The first of `names` that `data` has, resolved, or null. */
export function firstAnim(data, names) {
  for (const name of names) {
    const anim = resolveAnim(data, name);
    if (anim) return anim;
  }
  return null;
}

/** Total length of an animation in ticks. */
export const animTicks = (durations) => durations.reduce((sum, d) => sum + d, 0);

/** The column shown `ticks` into an animation played once: its last frame once it is over. */
export function onceColumn(durations, ticks) {
  let t = Math.max(0, Math.floor(ticks));
  for (let i = 0; i < durations.length; i++) {
    if (t < durations[i]) return i;
    t -= durations[i];
  }
  return durations.length - 1;
}
