import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { createSpeciesCache } from '../../src/engine/species.js';
import { createWildPokemon } from '../../src/engine/wildPokemon.js';

/** A loaded model as openSpriteCollab().species() gives it, over fake images. */
const sheet = (name, w, h, durations) => ({ name, file: name, frameWidth: w, frameHeight: h, durations, rows: 8, hitFrame: null, image: { width: w * durations.length, height: h * 8 } });
const model = (id) => ({
  id,
  dex: 43,
  name: id,
  credit: { sprite: 'CHUNSOFT', portrait: 'CHUNSOFT' },
  sheets: { idle: sheet('Idle', 24, 32, [40, 2]), walk: sheet('Walk', 24, 32, [6, 6, 6, 6]), melee: null, ranged: null, hurt: null, faint: null },
  body: { foot: 4, height: 20 },
  skipped: [],
});

const record = (id, x, y) => ({ id, x, y, px: x, py: y, state: 'free', fleeing: false });

describe('wild Pokémon views', () => {
  it('appear when their species arrives, follow the simulation, hide in a ball and change with their species', () => {
    const scene = new Scene();
    const wild = [record(0, 5, 5), record(1, 12, 5), record(2, 20, 9)];
    const species = ['oddish', 'oddish', 'zubat'];
    const views = createWildPokemon(scene, { wild, speciesOf: (i) => species[i], seed: 9, species: createSpeciesCache() });
    expect(views.report).toEqual({ active: 0, species: 2 });
    views.update(1, 1 / 60);
    expect(views.report.active).toBe(0); // nothing loaded yet
    views.add(model('oddish'));
    views.update(1, 1 / 60);
    expect(views.report.active).toBe(2);
    const root = scene.getObjectByName('wild-oddish-0');
    expect(root.position.x).toBe(5);

    // It walks: drawn between steps.
    Object.assign(wild[0], { px: 5, x: 5.1 });
    views.update(0.5, 1 / 60);
    expect(root.position.x).toBeCloseTo(5.05);
    expect(views.positionOf(0)[0]).toBeCloseTo(5.05);

    // Caught in a ball: hidden.
    wild[0].state = 'held';
    views.update(1, 1 / 60);
    expect(root.visible).toBe(false);
    expect(views.positionOf(0)).toBe(null);
    expect(views.report.active).toBe(1);

    // A trainer let their Zubat go in its place: drawn anew as a Zubat once that has loaded, where it was let go.
    Object.assign(wild[0], { state: 'free', x: 8, y: 8, px: 8, py: 8 });
    species[0] = 'zubat';
    views.update(1, 1 / 60);
    expect(scene.getObjectByName('wild-oddish-0')).toBeUndefined();
    views.add(model('zubat'));
    views.update(1, 1 / 60);
    const zubat = scene.getObjectByName('wild-zubat-0');
    expect(zubat.visible).toBe(true);
    expect([zubat.position.x, zubat.position.z]).toEqual([8, 8]);
    expect(views.report.active).toBe(3);

    views.dispose();
    expect(scene.getObjectByName('wild-pokemon')).toBeUndefined();
  });

  it('flinch when hit, faint and go in a puff, and stand again when they come back', () => {
    const scene = new Scene();
    const wild = [record(0, 5, 5)];
    const vanished = [];
    const views = createWildPokemon(scene, { wild, speciesOf: () => 'oddish', seed: 2, onVanish: (x, y) => vanished.push([x, y]) });
    views.add(model('oddish'));
    views.update(1, 1 / 60);
    const root = scene.getObjectByName('wild-oddish-0');
    expect(views.heightOf(0)).toBeGreaterThan(0);
    views.hurt(0);
    views.update(1, 1 / 60);
    expect(root.visible).toBe(true);
    // Fighting back: it turns to face where it used its move.
    views.attack(0, 1, 0, true);
    views.update(1, 1 / 60);
    expect(root.visible).toBe(true);

    // Fainted: down a moment, then gone in a puff, once.
    wild[0].state = 'fainted';
    views.update(1, 0.5);
    expect(root.visible).toBe(true);
    expect(views.report.active).toBe(0);
    for (let i = 0; i < 4; i++) views.update(1, 0.5);
    expect(root.visible).toBe(false);
    expect(views.positionOf(0)).toBe(null);
    expect(vanished).toEqual([[5, 5]]);

    // Back somewhere else: drawn anew, there at once.
    Object.assign(wild[0], { state: 'free', x: 14, y: 9, px: 14, py: 9 });
    views.update(1, 1 / 60);
    const again = scene.getObjectByName('wild-oddish-0');
    expect(again).not.toBe(root);
    expect(again.visible).toBe(true);
    expect([again.position.x, again.position.z]).toEqual([14, 9]);
    expect(views.report.active).toBe(1);
    views.dispose();
  });
});
