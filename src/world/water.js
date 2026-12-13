// The sea, in both looks: one plane whose colour comes from how far each point is from the coast
// (shoreField()): clear turquoise over the sand, deep blue further out, caustics in the shallows, surf that
// laps at the shore in waves, and glints of sun. The game-style look shades it smoothly; the HD-2D look in
// whole texels (PPU), in bands of colour with ordered dithering, and with single-pixel sparkles.
import { Color, Mesh, MeshLambertMaterial, PlaneGeometry } from 'three';
import { PPU } from '../engine/spriteAnim.js';
import { WATER_LEVEL } from './dimensions.js';
import { NOISE_GLSL } from './shaderNoise.js';
import { SHORE_MAX } from './terrain.js';

/** Width of the sea plane, centred on the island. */
export const SEA_SIZE = 260;

const PALETTES = {
  smooth: { lagoon: '#86e4d2', shallow: '#3fc3d0', mid: '#2a8fcf', deep: '#1b5ca8', crest: '#d8f6ff', sun: '#fff2d6' },
  pixel: { lagoon: '#8ce8d6', shallow: '#4cc4d8', mid: '#3a8ed6', deep: '#2a5fb4', crest: '#d2f4ff', sun: '#fff6e0' },
};

const FRAGMENT_COMMON = /* glsl */ `
uniform float waterTime;
uniform sampler2D shoreField;
uniform float mapSize;
uniform vec3 lagoonColour;
uniform vec3 shallowColour;
uniform vec3 midColour;
uniform vec3 deepColour;
uniform vec3 crestColour;
uniform vec3 sunColour;
varying vec3 vWaterWorld;
vec3 waterGlint;
${NOISE_GLSL}`;

const FRAGMENT_COLOUR = /* glsl */ `{
vec2 wp = vWaterWorld.xz;
#ifdef PIXEL_WATER
vec2 cell = floor(wp * ${PPU.toFixed(1)});
wp = (cell + 0.5) / ${PPU.toFixed(1)};
float dither = bayer4(cell) - 0.5;
#else
float dither = 0.0;
#endif
float t = waterTime;
float shore = texture2D(shoreField, wp / mapSize).r * ${SHORE_MAX.toFixed(1)};
float shallowness = 1.0 - smoothstep(0.4, 5.0, shore);

// Caustics: bright lines where two drifting noise fields cross.
vec2 cp = wp * 1.35;
float n1 = worldNoise(cp + vec2(t * 0.23, t * 0.11));
float n2 = worldNoise(cp * 1.37 + vec2(-t * 0.16, t * 0.21) + 7.3);
float ridge = 1.0 - min(1.0, abs(n1 - n2) * 5.0);
float caustic = ridge * ridge * ridge;

// Surf: waves run in towards the coast and break into froth along it.
float swell = sin(t * 1.35 - shore * 3.0 + worldNoise(wp * 0.55) * 5.0) * 0.5 + 0.5;
float reach = 0.5 + swell * 0.38;
float froth = worldNoise(wp * 5.0 + vec2(t * 0.45, -t * 0.3)) * 0.6 + worldNoise(wp * 11.0 - t * 0.2) * 0.4;
float surf = (1.0 - smoothstep(reach - 0.22, reach, shore)) * (0.25 + froth * 0.95) * (1.0 - smoothstep(0.05, 0.6, shore) * 0.35);
float wave = fract(t * 0.21 + worldNoise(wp * 0.35) * 0.5);
float line = (1.0 - smoothstep(0.0, 0.08, abs(shore - (1.7 - wave * 1.3)))) * smoothstep(0.38, 0.62, froth) * (1.0 - wave) * 0.8;

// Glints: points where two moving noise fields peak together.
float g = worldNoise(wp * 9.0 + vec2(t * 0.35, t * 0.12)) * worldNoise(wp * 7.3 + vec2(-t * 0.21, t * 0.3) + 3.1);
float openSea = 0.25 + 0.75 * (1.0 - shallowness);

#ifdef PIXEL_WATER
float band = shore + dither * 0.7;
vec3 water = band < 0.8 ? lagoonColour : band < 1.8 ? shallowColour : band < 3.9 ? midColour : deepColour;
water = mix(water, crestColour, step(0.62, caustic + dither * 0.1) * shallowness * 0.8);
float foam = step(0.62, surf + line + dither * 0.3);
water = mix(water, vec3(1.0), foam);
float sparkle = step(0.66, g) * step(0.6, worldHash(cell + floor(t * 5.0))) * step(0.5, openSea + dither);
waterGlint = sunColour * sparkle * (1.0 - foam) * 1.6;
#else
vec3 water = mix(lagoonColour, shallowColour, smoothstep(0.2, 1.3, shore));
water = mix(water, midColour, smoothstep(0.7, 2.6, shore));
water = mix(water, deepColour, smoothstep(2.2, 6.0, shore));
water += caustic * mix(0.03, 0.2, shallowness) * vec3(0.85, 1.0, 1.0);
float foam = smoothstep(0.3, 0.75, surf + line);
water = mix(water, vec3(1.0), foam * 0.92);
waterGlint = sunColour * smoothstep(0.7, 0.86, g) * (1.0 - foam) * openSea * 1.2;
#endif
diffuseColor.rgb *= water;
}`;

/**
 * The sea plane at WATER_LEVEL. `field` is shoreField(map); `pixel` shades it in whole texels for the HD-2D
 * look. Returns { mesh, update(elapsed) }.
 */
export function createWater(map, field, { pixel = false } = {}) {
  const palette = PALETTES[pixel ? 'pixel' : 'smooth'];
  const colour = (key) => ({ value: new Color(palette[key]) });
  const uniforms = {
    waterTime: { value: 0 },
    shoreField: { value: field },
    mapSize: { value: map.size },
    lagoonColour: colour('lagoon'),
    shallowColour: colour('shallow'),
    midColour: colour('mid'),
    deepColour: colour('deep'),
    crestColour: colour('crest'),
    sunColour: colour('sun'),
  };
  const material = new MeshLambertMaterial({ color: 0xffffff });
  if (pixel) material.defines = { PIXEL_WATER: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_COMMON}`)
      .replace('#include <map_fragment>', FRAGMENT_COLOUR)
      .replace('#include <opaque_fragment>', 'outgoingLight += waterGlint;\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => (pixel ? 'sea-pixel' : 'sea-smooth');
  const mesh = new Mesh(new PlaneGeometry(SEA_SIZE, SEA_SIZE), material);
  mesh.name = 'sea';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(map.size / 2, WATER_LEVEL, map.size / 2);
  mesh.receiveShadow = true;
  return {
    mesh,
    update(elapsed) {
      uniforms.waterTime.value = elapsed % 3600;
    },
  };
}
