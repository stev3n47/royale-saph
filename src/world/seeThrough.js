// Trees step out of the camera's way: those standing between the camera and the player (south of them, as
// the camera looks north) dissolve in a dither, as house shells do, so the player is never lost in a forest.
// Their shadows stay. Per instance, in the shader, from one uniform the world moves with the player.
import { Vector2 } from 'three';
import { patchMaterial } from './materialPatch.js';

/** How much of a tree in the way is cut away, at most. */
export const SEE_THROUGH = 0.72;

/** The player's ground position (x, z), for every see-through material of a world. */
export function seeThroughFocus() {
  return { value: new Vector2(1e5, 1e5) };
}

/**
 * The share of a tree standing at `dx` (east) and `dz` (south) of the player to cut away, 0 to SEE_THROUGH:
 * the shader's sum, for tests. A tree just behind the player still hides them with its canopy; one more than
 * about three tiles south, or a tile and a half aside, does not.
 */
export function seeThroughAmount(dx, dz) {
  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return (1 - smooth(1.0, 1.6, Math.abs(dx))) * smooth(-0.9, -0.3, dz) * (1 - smooth(2.6, 3.4, dz)) * SEE_THROUGH;
}

/** Makes `material` dissolve where it stands in the way of `focus` (from seeThroughFocus()). Returns it. */
export function addSeeThrough(material, focus) {
  return patchMaterial(material, 'see-through', (shader) => {
    shader.uniforms.seeFocus = focus;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 seeFocus;\nvarying float vSeeThrough;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
#ifdef USE_INSTANCING
  vec2 seeD = instanceMatrix[3].xz - seeFocus;
#else
  vec2 seeD = modelMatrix[3].xz - seeFocus;
#endif
  vSeeThrough = (1.0 - smoothstep(1.0, 1.6, abs(seeD.x))) * smoothstep(-0.9, -0.3, seeD.y) * (1.0 - smoothstep(2.6, 3.4, seeD.y)) * ${SEE_THROUGH.toFixed(2)};
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSeeThrough;')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
{
  // A 4x4 Bayer dither, a 2x2 one of 2x2 ones: the cut pixels spread evenly at every amount.
  vec2 seeFine = mod(floor(gl_FragCoord.xy), 2.0);
  vec2 seeCoarse = mod(floor(gl_FragCoord.xy * 0.5), 2.0);
  float seeBayer = 4.0 * mod(2.0 * seeFine.x + 3.0 * seeFine.y, 4.0) + mod(2.0 * seeCoarse.x + 3.0 * seeCoarse.y, 4.0);
  if (vSeeThrough > 0.0 && (seeBayer + 0.5) / 16.0 < vSeeThrough) discard;
}`,
      );
  });
}
