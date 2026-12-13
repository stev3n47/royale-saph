// Which of Cobblemon's files make up each Pokémon, and what the game needs to know about it: its height,
// whether it walks or flies, and which animations it has. scripts/fetch-cobblemon.mjs decides this once,
// when it builds the bundle, and writes it to cobblemon/index.json. THREE-free.

export const POKEMON_ROOT = 'blockbench/pokemon/';
/** Texture files that are never a species' base texture. */
const NOT_BASE = /shiny|_alpha|emissive|glow|_eyes|_layer|_mask|_overlay|_flame\d|_fire\d|_frame\d/;
/** Animated layers drawn over the base, such as Charmander's tail flame: name_flame1.png ... name_flameN.png. */
const LAYER = /^(.+)_(flame|fire)(\d+)\.png$/;

const shortest = (list) => [...list].sort((a, b) => a.length - b.length || a.localeCompare(b))[0];

/**
 * Picks one species' files from the names in its folder ('gen1/0004_charmander/', relative to POKEMON_ROOT).
 * Prefers the plain species name, then its male form, then the shortest name, which is the base form
 * rather than a regional one. Returns null when the folder lacks geometry, animations or a texture.
 */
export function pickSpeciesFiles(folder, files) {
  const match = /(?:^|\/)(\d+)_([^/]+)\/?$/.exec(folder);
  if (!match) return null;
  const [, dex, id] = match;
  const top = files.filter((f) => !f.includes('/'));
  const pick = (suffix, names, usable = () => true) => {
    const list = top.filter((f) => f.endsWith(suffix));
    return names.map((name) => list.find((f) => f === name)).find(Boolean) ?? shortest(list.filter(usable));
  };
  const geo = pick('.geo.json', [`${id}.geo.json`, `${id}_male.geo.json`]);
  const animation = pick('.animation.json', [`${id}.animation.json`]);
  const texture = pick('.png', [`${id}.png`, `${id}_male.png`], (f) => !NOT_BASE.test(f));
  if (!geo || !animation || !texture) return null;
  const base = texture.slice(0, -'.png'.length);
  const frames = top
    .map((f) => LAYER.exec(f))
    .filter((m) => m && m[1] === base)
    .sort((a, b) => Number(a[3]) - Number(b[3]))
    .map((m) => m[0]);
  const entry = { id, dex: Number(dex), dir: `${POKEMON_ROOT}${folder.replace(/\/?$/, '/')}`, geo, animation, texture };
  if (frames.length > 1) entry.layers = [{ frames, fps: 8, emissive: true }];
  return entry;
}

/** Width and height of a PNG, from its header. */
export function pngSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 24 || view.getUint32(0) !== 0x89504e47 || view.getUint32(12) !== 0x49484452) throw new Error('not a PNG');
  return [view.getUint32(16), view.getUint32(20)];
}

/** Lowest and highest y over the cubes of a geometry, in pixels, ignoring rotations. */
export function geometryExtent(geo) {
  let low = Infinity;
  let high = -Infinity;
  for (const bone of geo.bones ?? []) {
    for (const cube of bone.cubes ?? []) {
      const y = cube.origin?.[1] ?? 0;
      low = Math.min(low, y - (cube.inflate ?? 0));
      high = Math.max(high, y + (cube.size?.[1] ?? 0) + (cube.inflate ?? 0));
    }
  }
  return Number.isFinite(low) ? [low, high] : [0, 0];
}

const first = (animations, names) => names.find((name) => animations.has(name)) ?? null;

/**
 * What the game needs to know about a species, or throws if it can't be shown.
 * @param {object} geo - its geometry (geometryOf())
 * @param {Map<string, object>} animations - from parseAnimations()
 * @param {[number, number]} textureSize - pixels, from pngSize()
 * Returns { height, mode: 'ground'|'air', idle, walk, run, blink, cry, faint }. Any animation may be null:
 * Cobblemon animates some species in code, so the game then holds the rest pose and swings the legs itself.
 */
export function describeSpecies(geo, animations, textureSize) {
  const [texW, texH] = textureSize;
  const width = geo.description?.texture_width ?? 64;
  const height = geo.description?.texture_height ?? 64;
  // Higher-resolution textures are fine; another layout is not.
  if (Math.abs(texW / texH - width / height) > 1e-6) throw new Error(`texture is ${texW}x${texH}, geometry expects ${width}x${height}`);
  const [, top] = geometryExtent(geo);
  if (!(top > 0)) throw new Error('empty geometry');
  const ground = first(animations, ['ground_idle', 'idle']);
  const air = first(animations, ['air_idle', 'hover']);
  const mode = ground || !air ? 'ground' : 'air';
  return {
    height: Math.round(top * 100) / 100,
    mode,
    idle: mode === 'ground' ? ground : air,
    walk: mode === 'ground' ? first(animations, ['ground_walk', 'walk', 'ground_run', 'run']) : first(animations, ['air_fly', 'air_idle']),
    run: mode === 'ground' ? first(animations, ['ground_run', 'run']) : null,
    blink: first(animations, ['blink']),
    cry: first(animations, ['cry']),
    faint: first(animations, ['faint']),
  };
}
