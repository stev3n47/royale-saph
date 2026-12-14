import { describe, expect, it } from 'vitest';
import { animTicks, firstAnim, onceColumn, parseAnimData, resolveAnim } from '../../src/assets/animData.js';
import { ARENA, GEN4_TRAINERS, SPRITE_CAST, arenaUrl, trainerDir } from '../../src/assets/arenaAssets.js';
import { STARTERS } from '../../src/assets/library.js';
import { POKEMON_ROLES, SPRITE_COLLAB, creditLine, openSpriteCollab, portraitUrl, spriteDir } from '../../src/assets/spriteCollab.js';
import { ARTISTS, SPRITE_COLLAB_COMMIT, SPRITE_COLLAB_SPECIES } from '../../src/assets/spriteCollabIndex.js';
import { bodyOf, bodyRows, createSheetLoader } from '../../src/assets/spriteSheets.js';
import { LAST_DEX } from '../../src/gameplay/speciesTypes.js';

// Bulbasaur's AnimData.xml, cut down: a sheet of its own, one copying another, and one with a hit frame.
const XML = `<?xml version="1.0" ?>
<AnimData>
  <ShadowSize>1</ShadowSize>
  <Anims>
    <Anim>
      <Name>Walk</Name>
      <Index>0</Index>
      <FrameWidth>40</FrameWidth>
      <FrameHeight>40</FrameHeight>
      <Durations><Duration>6</Duration><Duration>6</Duration><Duration>6</Duration><Duration>6</Duration></Durations>
    </Anim>
    <Anim>
      <Name>Attack</Name>
      <Index>1</Index>
      <FrameWidth>64</FrameWidth>
      <FrameHeight>72</FrameHeight>
      <RushFrame>3</RushFrame>
      <HitFrame>5</HitFrame>
      <ReturnFrame>7</ReturnFrame>
      <Durations><Duration>2</Duration><Duration>4</Duration><Duration>8</Duration></Durations>
    </Anim>
    <Anim>
      <Name>Idle</Name>
      <Index>7</Index>
      <FrameWidth>32</FrameWidth>
      <FrameHeight>40</FrameHeight>
      <Durations><Duration>40</Duration><Duration>2</Duration><Duration>3</Duration></Durations>
    </Anim>
    <Anim>
      <Name>Hop</Name>
      <Index>11</Index>
      <CopyOf>Walk</CopyOf>
    </Anim>
    <Anim>
      <Name>Loop</Name>
      <CopyOf>Loop</CopyOf>
    </Anim>
  </Anims>
</AnimData>`;

describe('AnimData.xml', () => {
  const data = parseAnimData(XML);

  it('reads every animation: frame size, durations and the attack frames', () => {
    expect(data.shadowSize).toBe(1);
    expect(Object.keys(data.anims)).toEqual(['Walk', 'Attack', 'Idle', 'Hop', 'Loop']);
    expect(data.anims.Walk).toMatchObject({ index: 0, frameWidth: 40, frameHeight: 40, durations: [6, 6, 6, 6], copyOf: null });
    expect(data.anims.Attack).toMatchObject({ rushFrame: 3, hitFrame: 5, returnFrame: 7, durations: [2, 4, 8] });
    expect(data.anims.Hop.copyOf).toBe('Walk');
  });

  it('follows CopyOf to the sheet that holds the frames, and gives up on loops and gaps', () => {
    expect(resolveAnim(data, 'Hop')).toMatchObject({ name: 'Hop', file: 'Walk', frameWidth: 40, durations: [6, 6, 6, 6] });
    expect(resolveAnim(data, 'Attack')).toMatchObject({ file: 'Attack', hitFrame: 5 });
    expect(resolveAnim(data, 'Loop')).toBeNull();
    expect(resolveAnim(data, 'Faint')).toBeNull();
    expect(firstAnim(data, ['Faint', 'Shoot', 'Attack']).name).toBe('Attack');
    expect(firstAnim(data, ['Faint'])).toBeNull();
  });

  it('plays a sheet once and holds its last frame', () => {
    expect(animTicks([2, 4, 8])).toBe(14);
    expect([0, 1, 2, 5, 6, 13, 14, 100].map((t) => onceColumn([2, 4, 8], t))).toEqual([0, 0, 1, 1, 2, 2, 2, 2]);
  });
});

describe('measuring a sprite', () => {
  it('finds the first and last rows with a solid pixel', () => {
    const w = 4;
    const h = 6;
    const data = new Uint8ClampedArray(w * h * 4);
    data[(1 * w + 2) * 4 + 3] = 255; // row 1
    data[(4 * w + 0) * 4 + 3] = 200; // row 4
    data[(5 * w + 1) * 4 + 3] = 20; // too faint to count
    expect(bodyRows(data, w, h)).toEqual({ top: 1, bottom: 5 });
    expect(bodyRows(new Uint8ClampedArray(w * h * 4), w, h)).toBeNull();
  });

  it('stands a sprite on its feet: how far below the frame centre they are, and its height', () => {
    // Bulbasaur's first standing frame, 40 pixels tall: its body from row 6 to row 26.
    expect(bodyOf({ top: 6, bottom: 27 }, 40)).toEqual({ foot: 7, height: 21 });
    // Unmeasured: a guess from the frame.
    expect(bodyOf(null, 40)).toEqual({ foot: 8, height: 18 });
  });
});

/** Fake loaders: AnimData from XML, images with a size, every frame measured alike. */
function fakeLoad(requests) {
  return {
    text: async (url) => {
      requests.push(url);
      return XML;
    },
    image: async (url) => {
      requests.push(url);
      if (/Attack/.test(url)) return { width: 64 * 3, height: 72 * 8 };
      return { width: 40 * 4, height: 40 * 8 };
    },
    measure: () => ({ top: 6, bottom: 27 }),
  };
}

describe('the sheet loader', () => {
  it('loads standing and walking first, the rest after, each sheet once', async () => {
    const requests = [];
    const loader = createSheetLoader({ load: fakeLoad(requests) });
    const { sheets, body, rest } = await loader.open('dir/', POKEMON_ROLES, { first: ['idle', 'walk'] });
    expect(sheets.idle).toMatchObject({ name: 'Idle', file: 'Idle', rows: 8 });
    expect(sheets.walk).toMatchObject({ name: 'Walk', durations: [6, 6, 6, 6], rows: 8 });
    expect(body).toEqual({ foot: 7, height: 21 });
    await rest;
    // Melee and ranged both fall back to Attack; hurt and faint have no sheet here.
    expect(sheets.melee).toMatchObject({ name: 'Attack', hitFrame: 5, rows: 8 });
    expect(sheets.ranged.file).toBe('Attack');
    expect(sheets.hurt).toBeNull();
    expect(sheets.faint).toBeNull();
    expect(requests.filter((u) => u.endsWith('Attack-Anim.png'))).toHaveLength(1);
  });

  it('rejects a folder with no standing or walking sheet', async () => {
    const loader = createSheetLoader({ load: { ...fakeLoad([]), image: async () => Promise.reject(new Error('404')) } });
    await expect(loader.open('dir/', POKEMON_ROLES, { first: ['idle', 'walk'] })).rejects.toThrow(/no sheets/);
  });
});

describe('SpriteCollab', () => {
  it('has every starter, under the ids and numbers the rest of the game uses', () => {
    const byId = new Map(SPRITE_COLLAB_SPECIES.map((s) => [s.id, s]));
    for (const starter of STARTERS) expect(byId.get(starter.id)?.dex).toBe(starter.dex);
    expect(byId.get('mrmime')).toMatchObject({ dex: 122, name: 'Mr. Mime' });
    expect(byId.get('nidoranf').name).toBe('Nidoran♀');
  });

  it('lists each species once, with types and credited artists', () => {
    expect(SPRITE_COLLAB_SPECIES.length).toBeGreaterThan(900);
    expect(new Set(SPRITE_COLLAB_SPECIES.map((s) => s.id)).size).toBe(SPRITE_COLLAB_SPECIES.length);
    for (const s of SPRITE_COLLAB_SPECIES) {
      expect(s.dex).toBeGreaterThan(0);
      expect(s.dex).toBeLessThanOrEqual(LAST_DEX);
      expect(ARTISTS).toContain(s.spriteBy);
      expect(ARTISTS).toContain(s.portraitBy);
    }
  });

  it('loads from the pinned commit, never a branch', () => {
    expect(SPRITE_COLLAB.commit).toBe(SPRITE_COLLAB_COMMIT);
    expect(SPRITE_COLLAB_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    expect(spriteDir(1)).toBe(`https://raw.githubusercontent.com/PMDCollab/SpriteCollab/${SPRITE_COLLAB_COMMIT}/sprite/0001/`);
    expect(portraitUrl(25)).toMatch(/\/portrait\/0025\/Normal\.png$/);
    expect(ARENA.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(trainerDir('30001')).toBe(arenaUrl('trainers/sprite/30001/'));
  });

  it('credits the artists, naming the official sprites', () => {
    expect(creditLine({ spriteBy: 'CHUNSOFT', portraitBy: 'CHUNSOFT' })).toBe(
      "Sprite and portrait by Spike Chunsoft (Pokémon Mystery Dungeon), via PMDCollab's SpriteCollab",
    );
    expect(creditLine({ spriteBy: 'Audino', portraitBy: 'CHUNSOFT' })).toMatch(/^Sprite by Audino, portrait by Spike Chunsoft/);
  });

  it('is a Pokémon source: a roster, species that load once, portraits and credits', async () => {
    const requests = [];
    const source = openSpriteCollab({ load: fakeLoad(requests) });
    await source.ready;
    expect(source.roster()).toBe(SPRITE_COLLAB_SPECIES);
    const [a, b] = await Promise.all([source.species('bulbasaur'), source.species('bulbasaur')]);
    expect(a).toBe(b);
    expect(a).toMatchObject({ id: 'bulbasaur', dex: 1, name: 'Bulbasaur', skipped: [], body: { foot: 7, height: 21 } });
    expect(requests.filter((u) => u.endsWith('AnimData.xml'))).toEqual([spriteDir(1) + 'AnimData.xml']);
    await expect(source.species('missingno')).rejects.toThrow(/no SpriteCollab sprite/);
    expect(source.portraitUrl('pikachu')).toBe(portraitUrl(25));
    expect(source.credit('pikachu')).toMatch(/SpriteCollab$/);
    expect(source.entry('squirtle').dex).toBe(7);
  });
});

describe('Gen 4 trainers', () => {
  it('has a distinct class for every selectable trainer, all of them known', () => {
    const ids = new Set(GEN4_TRAINERS.map((t) => t.id));
    expect(ids.size).toBe(26);
    expect(new Set(SPRITE_CAST.map(([, id]) => id)).size).toBe(SPRITE_CAST.length);
    for (const [, id] of SPRITE_CAST) expect(ids.has(id)).toBe(true);
  });
});
