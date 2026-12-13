import { MeshLambertMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { SEE_THROUGH, addSeeThrough, seeThroughAmount, seeThroughFocus } from '../../src/world/seeThrough.js';
import { addWind, windDepthMaterial } from '../../src/world/wind.js';

const compile = (material) => {
  const shader = { uniforms: {}, vertexShader: 'void main() {\n#include <common>\n#include <begin_vertex>\n#include <project_vertex>\n}' };
  material.onBeforeCompile(shader);
  return shader;
};

describe('wind', () => {
  it('bends vertices by the square of their height, downwind, at the clock the world keeps', () => {
    const time = { value: 3 };
    const shader = compile(addWind(new MeshLambertMaterial(), time, { strength: 0.35, key: 'grass' }));
    expect(shader.uniforms.windTime).toBe(time);
    expect(shader.vertexShader).toContain('float windGust(vec2 at, float time)');
    expect(shader.vertexShader).toContain('transformed.y * transformed.y * 0.3500');
    expect(shader.vertexShader).toContain('instanceMatrix[3].xz');
    expect(shader.vertexShader).not.toContain('floor(windMove');
    // The sway comes after the vertex is read and before it is projected.
    const code = shader.vertexShader;
    expect(code.indexOf('transformed.xz += windMove')).toBeGreaterThan(code.indexOf('#include <begin_vertex>'));
    expect(code.indexOf('transformed.xz += windMove')).toBeLessThan(code.indexOf('#include <project_vertex>'));
  });

  it('steps in whole texels for pixel art, shadows included', () => {
    const options = { strength: 0.09, step: 1 / 32, key: 'pixel-grass' };
    const material = addWind(new MeshLambertMaterial(), { value: 0 }, options);
    const depth = windDepthMaterial({ value: 0 }, options, { alphaTest: 0.5 });
    expect(compile(material).vertexShader).toContain('floor(windMove / 0.03125 + 0.5) * 0.03125');
    expect(compile(depth).vertexShader).toContain('floor(windMove / 0.03125 + 0.5) * 0.03125');
    expect(depth.alphaTest).toBe(0.5);
    // Distinct programs for each kind of sway, and for the depth pass.
    expect(material.customProgramCacheKey()).not.toBe(depth.customProgramCacheKey());
    expect(material.customProgramCacheKey()).not.toBe(addWind(new MeshLambertMaterial(), { value: 0 }, { ...options, step: 0 }).customProgramCacheKey());
  });
});

describe('see-through trees', () => {
  it('cuts away trees just south of the player, where the camera looks past them', () => {
    expect(seeThroughAmount(0, 1)).toBeCloseTo(SEE_THROUGH);
    expect(seeThroughAmount(0.8, 2.2)).toBeCloseTo(SEE_THROUGH);
    // A canopy just behind them still covers them a little; further behind, aside or south, not at all.
    expect(seeThroughAmount(0, -0.6)).toBeGreaterThan(0);
    expect(seeThroughAmount(0, -0.6)).toBeLessThan(SEE_THROUGH);
    expect(seeThroughAmount(0, -1)).toBe(0);
    expect(seeThroughAmount(1.7, 1)).toBe(0);
    expect(seeThroughAmount(0, 3.5)).toBe(0);
  });

  it('stacks with the wind on one material and leaves the shadow pass alone', () => {
    const material = addSeeThrough(addWind(new MeshLambertMaterial(), { value: 0 }, { strength: 0.016, key: 'props' }), seeThroughFocus());
    const shader = {
      uniforms: {},
      vertexShader: 'void main() {\n#include <common>\n#include <begin_vertex>\n}',
      fragmentShader: 'void main() {\n#include <common>\n#include <clipping_planes_fragment>\n}',
    };
    material.onBeforeCompile(shader);
    expect(Object.keys(shader.uniforms).sort()).toEqual(['seeFocus', 'windTime']);
    expect(shader.vertexShader).toContain('transformed.xz += windMove');
    expect(shader.vertexShader).toContain('vSeeThrough =');
    expect(shader.fragmentShader).toContain('discard');
    expect(material.customProgramCacheKey()).toBe('wind-props-0.016-0|see-through');
  });
});
