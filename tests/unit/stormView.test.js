import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { BOT_NAMES, botNames } from '../../src/assets/library.js';
import { createRng } from '../../src/core/rng.js';
import { createStorm } from '../../src/gameplay/storm.js';
import { clockText, feedLine, healthLevel, noticeText, stormText } from '../../src/ui/hud.js';
import { generateMap } from '../../src/world/mapGen.js';
import { createStormView } from '../../src/world/stormView.js';

const map = generateMap(1234);

describe('storm view', () => {
  it('stands a wall on the circle and follows it', () => {
    const scene = new Scene();
    const storm = createStorm(map, createRng(1));
    const view = createStormView(scene, storm, { centre: [map.size / 2, map.size / 2] });
    expect(view.meshes.map((m) => m.name)).toEqual(['storm-tint', 'storm-wall', 'storm-wall-outer']);
    expect(view.meshes.every((m) => m.parent === scene)).toBe(true);
    Object.assign(storm, { x: 70, y: 90, radius: 24 });
    view.update(3);
    const [tint, inner, outer] = view.meshes;
    for (const wall of [inner, outer]) {
      expect(wall.visible).toBe(true);
      expect([wall.position.x, wall.position.z]).toEqual([70, 90]);
      expect([wall.scale.x, wall.scale.z]).toEqual([24, 24]);
    }
    expect(tint.visible).toBe(true);
    expect(tint.material.uniforms.radius.value).toBe(24);
    expect(tint.material.uniforms.time.value).toBe(3);
    // Inside and outside share one set of uniforms.
    expect(inner.material.uniforms).toBe(tint.material.uniforms);
  });

  it('has no wall once the circle is gone, and nothing with the storm off', () => {
    const scene = new Scene();
    const storm = createStorm(map, createRng(1));
    const view = createStormView(scene, storm);
    storm.radius = 0;
    view.update(1);
    expect(view.meshes.map((m) => m.visible)).toEqual([true, false, false]);
    storm.enabled = false;
    view.update(2);
    expect(view.meshes.some((m) => m.visible)).toBe(false);
  });

  it('draws in whole texels in the HD-2D look, and cleans up', () => {
    const scene = new Scene();
    const storm = createStorm(map, createRng(1));
    const pixel = createStormView(scene, storm, { pixel: true });
    const smooth = createStormView(scene, storm);
    expect(pixel.meshes.every((m) => 'PIXEL' in m.material.defines)).toBe(true);
    expect(smooth.meshes.some((m) => 'PIXEL' in m.material.defines)).toBe(false);
    for (const m of pixel.meshes) expect(m.material.fragmentShader).toContain('#include <colorspace_fragment>');
    pixel.dispose();
    smooth.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

describe('storm HUD text', () => {
  it('counts down in minutes and seconds, rounding up', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(0.2)).toBe('0:01');
    expect(clockText(59.5)).toBe('1:00');
    expect(clockText(125)).toBe('2:05');
    expect(clockText(-3)).toBe('0:00');
  });

  it('says what the storm is doing', () => {
    const storm = createStorm(map, createRng(1));
    expect(stormText(storm)).toEqual({ label: 'Storm closes in', time: '1:00' });
    Object.assign(storm, { stage: 'shrink', timeLeft: 18.2 });
    expect(stormText(storm)).toEqual({ label: 'Storm closing', time: '0:19' });
    storm.stage = 'closed';
    expect(stormText(storm).time).toBe('');
    storm.enabled = false;
    expect(stormText(storm)).toBeNull();
  });

  it('toasts heals and storm stages, and feeds eliminations with names escaped', () => {
    expect(noticeText({ kind: 'pickup', item: 'potion' })).toBe('Got a Potion!');
    expect(noticeText({ kind: 'heal', item: 'superPotion', amount: 59.6 })).toBe('Super Potion! +60 HP');
    expect(noticeText({ kind: 'storm', stage: 'shrink', phase: 0 })).toBe('The storm is closing in!');
    expect(noticeText({ kind: 'eliminated', id: 3, name: 'Ari', place: 20, you: false })).toBe('');
    expect(feedLine({ kind: 'eliminated', id: 3, name: '<Ari>', place: 20, you: false })).toBe('<span class="place">#20</span> <b>&#60;Ari&#62;</b> was caught by the storm');
    expect(feedLine({ kind: 'eliminated', id: 0, name: 'Kai', place: 7, you: true })).toContain('<b>You</b> were caught');
    expect(feedLine({ kind: 'winner', id: 5, name: 'Bea', you: false })).toBe('<b>Bea</b> is the last one standing!');
    expect(feedLine({ kind: 'pickup', item: 'potion' })).toBe('');
  });

  it('colours health as the games do', () => {
    expect([100, 51, 50, 21, 20, 0].map((hp) => healthLevel(hp))).toEqual(['high', 'high', 'mid', 'mid', 'low', 'low']);
  });
});

describe('bot names', () => {
  it('gives each bot its own name, the same for the same seed', () => {
    const names = botNames(23, 1234, 'Kai');
    expect(new Set(names).size).toBe(23);
    expect(names.every((n) => BOT_NAMES.includes(n))).toBe(true);
    expect(botNames(23, 1234, 'Kai')).toEqual(names);
    expect(botNames(23, 99, 'Kai')).not.toEqual(names);
    expect(botNames(5, 1234, 'Ari')).not.toContain('Ari');
  });
});
