// Pokémon models from the Pokémon 3D API's asset repository (https://github.com/Pokemon-3D-api/assets), for
// comparison with Cobblemon's. They are glTF files (Draco-compressed, WebP textures) of the official games'
// models, which that project downloads from Sketchfab uploads by third parties. They load at run time from
// GitHub at a pinned commit and are never copied into this repository or the site. THREE-free.

export const POKEMON_3D = {
  repository: 'https://github.com/Pokemon-3D-api/assets',
  commit: '429de1288cea0d43f5b4f56305d2276e94239d65',
  dir: 'models/opt/regular/',
};

/**
 * National Dex numbers with a model at the pinned commit, leaving out the 39 files over 2 MB (up to 15 MB,
 * too heavy to pull in at random).
 */
const DEX_RANGES = '1-148,151-159,161-182,184-248,250-329,331-340,342-644,646-657,659-725,727-810,812-813,815-838,840-843,845-847,849,855-858,862,865,867,869-872,874,876-877,880-881,884-908,912-917,920-930,932-933,937,942-943,945,947-949,957-960,962,965-967,973-975,978,980,982,985,990,994,996-998,1005-1010,1016-1017,1019,1021,1025';
/** Species whose models come only as male and female files. */
const SUFFIX = { 521: '-M', 668: '-M', 916: '-M' };
/** Model height, in Cobblemon model pixels, for species Cobblemon does not describe. */
export const DEFAULT_HEIGHT = 28;

/** "1-3,7" -> [1, 2, 3, 7] */
export function parseRanges(text) {
  return text.split(',').flatMap((part) => {
    const [a, b = a] = part.split('-').map(Number);
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  });
}

export const POKEMON_3D_DEX = parseRanges(DEX_RANGES);

/** The model for National Dex number `dex`, from GitHub at the pinned commit. */
export function pokemon3dUrl(dex) {
  return `https://raw.githubusercontent.com/Pokemon-3D-api/assets/${POKEMON_3D.commit}/${POKEMON_3D.dir}${dex}${SUFFIX[dex] ?? ''}.glb`;
}

/**
 * The roster: one entry per model, named and sized after Cobblemon's species of the same number
 * (openCobblemon().roster()), so both sets draw the same Pokémon at the same size.
 */
export function pokemon3dRoster(cobblemonRoster = []) {
  const byDex = new Map(cobblemonRoster.map((entry) => [entry.dex, entry]));
  return POKEMON_3D_DEX.map((dex) => {
    const known = byDex.get(dex);
    return { id: known?.id ?? `dex-${dex}`, dex, height: known?.height ?? DEFAULT_HEIGHT, mode: known?.mode ?? 'ground' };
  });
}
