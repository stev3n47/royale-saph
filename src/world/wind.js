// The breeze every plant sways in, in both looks: a slow swell with a quicker flutter that rolls across the
// island, blowing one way everywhere. Done in the vertex shader, so swaying costs nothing on the CPU.
import { FrontSide, MeshDepthMaterial, RGBADepthPacking } from 'three';
import { patchMaterial } from './materialPatch.js';

/** The gust at a place and time: about -0.75 to 0.75. */
export const WIND_GLSL = /* glsl */ `
float windGust(vec2 at, float time) {
  return sin(time * 1.6 + at.x * 0.45 + at.y * 0.3) * 0.5 + sin(time * 2.7 + at.x * 1.3) * 0.25;
}`;

/** Which way the wind blows, in world x and z. */
const DIRECTION = '1.0, 0.0, 0.4';

/**
 * Makes `material` sway: each vertex moves downwind by `strength` times the square of its height in the
 * model (0 at the root) times the gust where its instance stands, so roots stay put and tops move most.
 * `step` snaps the movement to whole texels, for pixel art. `time` is a { value } uniform in seconds. Works
 * on instanced and plain meshes, and on depth materials, so shadows sway too. Returns `material`.
 */
export function addWind(material, time, { strength, step = 0, key }) {
  return patchMaterial(material, `wind-${key}-${strength}-${step}`, (shader) => {
    shader.uniforms.windTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float windTime;\n${WIND_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
#ifdef USE_INSTANCING
  vec2 windAt = instanceMatrix[3].xz;
  // Downwind in the instance's own frame, whichever way it was turned.
  vec3 windDir = normalize(transpose(mat3(instanceMatrix)) * vec3(${DIRECTION}));
#else
  vec2 windAt = modelMatrix[3].xz;
  vec3 windDir = normalize(vec3(${DIRECTION}));
#endif
  vec2 windMove = windDir.xz * windGust(windAt, windTime) * transformed.y * transformed.y * ${strength.toFixed(4)};
${step ? `  windMove = floor(windMove / ${step.toFixed(5)} + 0.5) * ${step.toFixed(5)};` : ''}
  transformed.xz += windMove;
}`,
      );
  });
}

/** A shadow-casting depth material that sways as addWind() makes the mesh's own material sway. */
export function windDepthMaterial(time, options, { map = null, alphaTest = 0, side = FrontSide } = {}) {
  const material = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map, alphaTest, side });
  return addWind(material, time, { ...options, key: `${options.key}-depth` });
}
