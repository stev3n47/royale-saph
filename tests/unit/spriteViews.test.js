import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { HGSS_RECTS, TALL_GRASS_SIZE, bladeTop } from '../../src/assets/hgssEnv.js';
import { assignAppearances } from '../../src/assets/library.js';
import { CARD_STRETCH, FLASH_SECONDS, cardFrame, createSpriteCard, flashLevel } from '../../src/engine/spriteCard.js';
import { MEGA_AURA, createSpritePokemonView, createSpriteSpecies, facingFor } from '../../src/engine/spritePokemon.js';
import { createSpriteTrainerKind } from '../../src/engine/spriteTrainers.js';
import { PPU } from '../../src/engine/spriteAnim.js';
import { buildHgssHouses, fitHgssHouse, placeHgssHouses, prepareHgssHouse } from '../../src/world/hgssHouses.js';
import { createRng } from '../../src/core/rng.js';

/** A sheet as the loader makes it, over a fake image: `cols` frames of `w` x `h`, eight facings. */
const sheet = (name, w, h, durations, rows = 8) => ({ name, file: name, frameWidth: w, frameHeight: h, durations, rows, hitFrame: null, image: { width: w * durations.length, height: h * rows } });

const SHEETS = {
  idle: sheet('Idle', 32, 40, [40, 2, 3]),
  walk: sheet('Walk', 40, 40, [6, 6, 6, 6]),
  melee: sheet('Attack', 64, 72, [2, 4, 8]),
  ranged: null,
  hurt: sheet('Hurt', 40, 56, [2, 8]),
  faint: null,
};
const MODEL = { id: 'bulbasaur', dex: 1, name: 'Bulbasaur', credit: { sprite: 'CHUNSOFT', portrait: 'CHUNSOFT' }, sheets: SHEETS, body: { foot: 7, height: 21 }, skipped: [] };

describe('sprite cards', () => {
  it('flashes in whole steps: on, off, on, off, then done', () => {
    const at = (k) => flashLevel((k / 8) * FLASH_SECONDS);
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(at)).toEqual([1, 1, 0, 0, 1, 1, 0, 0, 0]);
    expect(flashLevel(-0.01)).toBe(0);
    const card = createSpriteCard();
    card.flash();
    expect(card.flashing).toBe(true);
    card.tick(1); // a frame longer than the flash still shows it
    expect(card.flashing).toBe(true);
    card.tick(FLASH_SECONDS);
    expect(card.flashing).toBe(false);
    card.dispose();
  });

  it('lights a card faintly in an aura colour, under any white', () => {
    const card = createSpriteCard();
    card.aura(0xff5ad7, 0.4);
    expect(card.material.emissive.getHex()).toBe(0xff5ad7);
    expect(card.material.emissiveIntensity).toBeCloseTo(0.4);
    expect(card.flashing).toBe(false);
    card.flash();
    expect(card.material.emissive.getHex()).toBe(0xffffff);
    card.tick(1);
    card.tick(FLASH_SECONDS);
    expect(card.material.emissive.getHex()).toBe(0xff5ad7);
    card.glow(1);
    expect(card.material.emissive.getHex()).toBe(0xffffff);
    card.glow(0);
    card.aura(0xff5ad7, 0);
    expect(card.material.emissiveIntensity).toBe(0);
    card.dispose();
  });

  it('shimmers in Mega colours as a Mega Evolution, strongest drawn with its species\' sprite', () => {
    const levels = (model) => {
      const species = createSpriteSpecies(model);
      const view = createSpritePokemonView(species, { seed: 3 });
      const seen = new Set();
      let top = 0;
      for (let i = 0; i < 120; i++) {
        view.update(1 / 60);
        if (view.card.material.emissiveIntensity > 0) seen.add(view.card.material.emissive.getHex());
        top = Math.max(top, view.card.material.emissiveIntensity);
      }
      view.dispose();
      species.dispose();
      return { seen, top };
    };
    expect(levels(MODEL).top).toBe(0);
    const drawn = levels({ ...MODEL, id: 'venusaur-mega', mega: 'mega', standIn: false });
    const standIn = levels({ ...MODEL, id: 'venusaur-mega', mega: 'mega', standIn: true });
    expect([...standIn.seen].sort()).toEqual([...MEGA_AURA].sort());
    expect(standIn.top).toBeGreaterThan(drawn.top);
    expect(drawn.top).toBeGreaterThan(0);
  });

  it("places a frame's foot line on the ground, stretched for the camera", () => {
    const s = sheet('Walk', 40, 40, [6, 6, 6, 6]);
    const frame = cardFrame(s, 0, 0, { foot: 7 });
    const [x0, y0] = frame.positions;
    expect(x0).toBeCloseTo(-20 / PPU);
    // The frame's bottom edge is 20 - 7 = 13 pixels below the feet.
    expect(y0).toBeCloseTo((-13 / PPU) * CARD_STRETCH);
    expect(frame.top - y0).toBeCloseTo((40 / PPU) * CARD_STRETCH);
    expect(CARD_STRETCH).toBeCloseTo(Math.SQRT2);
  });

  it('picks frames by column, and rows from the top of the sheet', () => {
    const s = sheet('Walk', 40, 40, [6, 6, 6, 6]);
    const [u0, v0, u1, , , v1] = cardFrame(s, 2, 1).uvs;
    expect(u0).toBeCloseTo(80 / 160, 3);
    expect(u1).toBeCloseTo(120 / 160, 3);
    // Row 1 of 8: v from 1 - 80/320 up to 1 - 40/320 (flipY).
    expect(v0).toBeCloseTo(1 - 80 / 320, 3);
    expect(v1).toBeCloseTo(1 - 40 / 320, 3);
  });

  it('shows a frame and keeps it until the frame changes', () => {
    const card = createSpriteCard();
    expect(card.mesh.visible).toBe(false);
    const texture = new Texture();
    card.show(texture, SHEETS.walk, 1, 2, { foot: 7 });
    expect(card.mesh.visible).toBe(true);
    expect(card.material.map).toBe(texture);
    expect(card.mesh.customDepthMaterial.map).toBe(texture);
    expect(card.mesh.castShadow).toBe(true);
    card.dispose();
  });
});

describe('sprite Pokémon', () => {
  it('turns a heading into one of eight facings, holding it near an edge', () => {
    // Headings are yaws with fronts facing -z: 0 is north (up), PI south (down).
    expect(facingFor(Math.PI)).toBe(0);
    expect(facingFor(0)).toBe(4);
    expect(facingFor(-Math.PI / 2)).toBe(2); // east
    expect(facingFor(Math.PI / 2)).toBe(6); // west
    const nearEdge = -Math.PI / 2 - Math.PI / 8 - 0.05; // just past east's octant, toward south-east
    expect(facingFor(nearEdge, 2)).toBe(2);
    expect(facingFor(nearEdge - 0.2, 2)).toBe(1);
  });

  it('stands, walks, attacks, flinches and faints on the right sheets', () => {
    const species = createSpriteSpecies(MODEL);
    expect(species.height).toBe(21);
    const view = species.view({ scale: 1 / PPU, seed: 3, yaw: Math.PI });
    const card = view.root.children[0];
    const shows = [];
    const show = view.card.show.bind(view.card);
    view.card.show = (texture, s, column, row, options) => {
      shows.push([s.name, column, row]);
      show(texture, s, column, row, options);
    };
    view.update(1 / 60, { speed: 0, heading: Math.PI });
    expect(shows.at(-1)[0]).toBe('Idle');
    expect(shows.at(-1)[2]).toBe(0); // facing down
    for (let i = 0; i < 30; i++) view.update(1 / 60, { speed: 3, heading: -Math.PI / 2 });
    expect(shows.at(-1)[0]).toBe('Walk');
    expect(shows.at(-1)[2]).toBe(2); // facing right
    view.attack(true);
    view.update(1 / 60, { speed: 0, heading: -Math.PI / 2 });
    expect(shows.at(-1)[0]).toBe('Attack');
    for (let i = 0; i < 20; i++) view.update(1 / 60, { speed: 0 });
    expect(shows.at(-1)[0]).toBe('Idle');
    view.hurt();
    view.update(1 / 60, {});
    expect(shows.at(-1)[0]).toBe('Hurt');
    view.faint();
    for (let i = 0; i < 120; i++) view.update(1 / 60, {});
    expect(shows.at(-1)[0]).toBe('Hurt'); // no Faint sheet: its last Hurt frame, held
    expect(card.scale.x).toBeLessThan(0.1); // shrunk away, as into its ball
    view.dispose();
    species.dispose();
  });

  it('flashes white when hit, in two blinks, and not once it has fainted', () => {
    const species = createSpriteSpecies(MODEL);
    const view = species.view({ seed: 2 });
    const material = view.card.material;
    expect(material.emissive.getHex()).toBe(0xffffff);
    expect(view.flashing).toBe(false);
    view.hurt();
    const levels = [];
    for (const dt of [0.001, 0.06, 0.05, 0.05, 0.1]) {
      view.update(dt, {});
      levels.push(material.emissiveIntensity > 0 ? 1 : 0);
    }
    expect(levels).toEqual([1, 0, 1, 0, 0]);
    expect(material.color.getHex()).toBe(0xffffff); // its own colour back
    view.faint();
    view.hurt();
    view.update(0.01, {});
    expect(view.flashing).toBe(false);
    view.dispose();
    species.dispose();
  });

  it('hops for a move when the species has no attack sheet', () => {
    const species = createSpriteSpecies({ ...MODEL, sheets: { ...SHEETS, melee: null, ranged: null } });
    const view = createSpritePokemonView(species, { seed: 1 });
    view.attack(false);
    view.update(0.1, {});
    expect(view.card.mesh.position.y).toBeGreaterThan(0.05);
  });
});

describe('sprite trainers', () => {
  const saved = globalThis.document;
  afterEach(() => {
    globalThis.document = saved;
  });

  it('walks in eight facings, rolls through them, throws a ball and goes down when beaten', () => {
    // The Poké Ball is drawn on a canvas: a stand-in will do here.
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, fillStyle: '' }) }) };
    const kind = createSpriteTrainerKind('30001', { idle: sheet('Idle', 32, 32, [40]), walk: sheet('Walk', 32, 32, [8, 8, 8, 8]) }, { foot: 10, height: 26 });
    expect(kind).toMatchObject({ id: '30001', name: 'Youngster', style: 'sprite' });
    const view = kind.createView(null, { seed: 5 });
    const rows = [];
    const show = view.root.children[0];
    expect(show).toBe(view.mesh);
    view.update(1, 2, 1 / 60, { speed: 4, facingYaw: Math.PI / 2 });
    expect(view.root.position.toArray()).toEqual([1, 0, 2]);
    expect(view.height).toBeGreaterThan(0.5);
    view.update(1, 2, 1 / 60, { speed: 0, rolling: 0.5, facingYaw: Math.PI / 2 });
    expect(view.mesh.position.y).toBeGreaterThan(0.2);
    view.sendOut();
    for (let i = 0; i < 20; i++) view.update(1, 2, 1 / 60, { speed: 0, facingYaw: Math.PI });
    const ball = view.root.children[1];
    expect(ball.visible).toBe(true);
    for (let i = 0; i < 40; i++) view.update(1, 2, 1 / 60, {});
    expect(ball.visible).toBe(false);
    expect(view.fallenFor).toBeNull();
    view.hurt();
    view.update(1, 2, 0.01, {});
    expect(view.flashing).toBe(true);
    view.update(1, 2, FLASH_SECONDS, {});
    expect(view.flashing).toBe(false);
    view.lose();
    view.hurt(); // too late
    view.update(1, 2, 0.01, {});
    expect(view.flashing).toBe(false);
    for (let i = 0; i < 90; i++) view.update(1, 2, 1 / 60, {});
    expect(view.fallenFor).toBeCloseTo(1.5, 1);
    expect(view.mesh.scale.y).toBeLessThan(0.7);
    rows.length = 0;
    view.dispose();
    kind.dispose();
  });

  it('gives every bot a trainer class of its own, the player last', () => {
    const kinds = Object.fromEntries(['30001', '30002', '30003', '30004'].map((id) => [id, { id }]));
    const library = { spriteTrainers: true, trainerKinds: kinds, trainers: [{ id: 'sprite-kai', name: 'Kai', model: { kind: '30001', look: null } }] };
    const appearances = assignAppearances(library, 6, 0, 42);
    expect(appearances[0].name).toBe('Kai');
    const classes = appearances.slice(1).map((a) => a.model.kind);
    expect(new Set(classes.slice(0, 3)).size).toBe(3);
    expect(classes.slice(0, 3)).not.toContain('30001');
    expect(classes[3]).toBe('30001');
    expect(assignAppearances(library, 6, 0, 42)).toEqual(appearances);
  });
});

describe('HGSS island art', () => {
  it('cuts every piece from inside the atlas', () => {
    for (const [x, y, w, h] of Object.values(HGSS_RECTS)) {
      expect(x + w).toBeLessThanOrEqual(512);
      expect(y + h).toBeLessThanOrEqual(314);
    }
  });

  it('cuts tall grass into pointed blades along its top', () => {
    const tops = Array.from({ length: TALL_GRASS_SIZE[0] }, (_, x) => bladeTop(x));
    expect(Math.min(...tops)).toBe(0);
    expect(Math.max(...tops)).toBeLessThan(TALL_GRASS_SIZE[1] / 3);
    expect(tops.slice(0, 4)).toEqual([3, 1, 0, 2]);
  });
});

describe('HGSS buildings', () => {
  /** A model as GLTFLoader gives it: a mesh in DS pixels, textured. */
  function model(w, h, d) {
    const root = new Group();
    const mesh = new Mesh(new BoxGeometry(w, h, d).translate(0, h / 2 + 2, 0), new MeshStandardMaterial({ map: new Texture() }));
    root.add(mesh);
    return root;
  }

  it('turns a model into pixel-sharp parts at world size, stood on the ground', () => {
    const house = prepareHgssHouse(model(80, 64, 48));
    expect(house.size.map((v) => +v.toFixed(3))).toEqual([2.5, 2, 1.5]);
    expect(house.parts).toHaveLength(1);
    const { geometry, material } = house.parts[0];
    expect(geometry.boundingBox.min.y).toBeCloseTo(0);
    expect(geometry.attributes.uv).toBeDefined();
    expect(geometry.attributes.normal).toBeDefined();
    expect(material.map.magFilter).toBe(1003); // NearestFilter
    expect(material.map.generateMipmaps).toBe(false);
  });

  it('stretches a model over its plot, keeping its front as square as it can', () => {
    const fit = fitHgssHouse([2.5, 2, 1.5], 5, 3);
    expect(fit.scale).toEqual([2, 2, 2]);
    const deep = fitHgssHouse([2.5, 2, 1.5], 3, 4);
    expect(deep.scale[0]).toBeCloseTo(1.2);
    expect(deep.scale[1]).toBeCloseTo(1.2);
    expect(deep.scale[2]).toBeCloseTo(4 / 1.5);
    expect(deep.score).toBeGreaterThan(fit.score - 1); // a worse shape costs
  });

  it('places one of a kind at most once, and covers every plot', () => {
    const houses = { center: { size: [2.6, 1.8, 2.2] }, house: { size: [2.5, 2.5, 1.5] } };
    const buildings = Array.from({ length: 6 }, (_, i) => ({ x: i * 10, y: 0, w: 4, d: 3.5, zone: 'A', room: -1 }));
    const placed = placeHgssHouses(buildings, houses, createRng(1), { center: { most: 1 }, house: {} });
    expect(placed).toHaveLength(6);
    expect(placed.filter((p) => p.name === 'center')).toHaveLength(1);
  });

  it('merges the closed buildings and gives each room a shell of its own', () => {
    const houses = { house: prepareHgssHouse(model(80, 64, 48)) };
    const map = {
      seed: 3,
      buildings: [
        { x: 0, y: 0, w: 4, d: 3, zone: 'A', room: -1 },
        { x: 10, y: 0, w: 4, d: 3, zone: 'A', room: -1 },
        { x: 20, y: 0, w: 3, d: 4, zone: 'B', room: 0 },
      ],
    };
    const built = buildHgssHouses(map, houses);
    expect(built.town.children).toHaveLength(1);
    expect(built.town.children[0].userData.sharedMaterial).toBe(true);
    expect(built.shells[0].children).toHaveLength(1);
    const shellMaterial = built.shells[0].children[0].material;
    expect(shellMaterial).not.toBe(houses.house.parts[0].material);
    built.shells[0].children[0].geometry.computeBoundingBox();
    const box = built.shells[0].children[0].geometry.boundingBox;
    expect(box.min.x).toBeCloseTo(20);
    expect(box.max.z).toBeCloseTo(4);
    expect(buildHgssHouses(map, {})).toBeNull();
  });
});
