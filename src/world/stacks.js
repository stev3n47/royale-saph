// Sprite stacking for the world, in the ?look=stack preview: a voxel model (world/voxels.js) drawn as a stack of
// horizontal slices, one per layer, each a quad showing that layer's voxels from a texture of all the layers. Seen
// from above at 45 degrees, each layer's top shows and the layers' edges line up into solid sides, so a stack
// reads as a little voxel model in the scene's light and casts its true shadow. Trees and tall grass are drawn
// this way, many to a mesh, swaying in the wind and stepping out of the camera's way as the cards do.
import { DoubleSide, InstancedMesh, Matrix4, MeshDepthMaterial, MeshLambertMaterial, Quaternion, RGBADepthPacking, Vector3 } from 'three';
import { dataPixelTexture } from '../assets/pixelTexture.js';
import { PPU } from '../engine/spriteAnim.js';
import { GeometryBuilder } from './geometryBuilder.js';
import { addSeeThrough } from './seeThrough.js';
import { layerBounds } from './voxels.js';
import { addWind, windDepthMaterial } from './wind.js';

/** A hair inside each slice's edge, so nearest filtering never reads the next layer. */
const INSET = 0.01;
/** The normal every slice is lit with: tipped towards the camera, as the cards are, so both looks light alike. */
const NORMAL = new Vector3(0, 0.85, 0.53).normalize().toArray();

/** The texture of a grid's layers: each layer `depth` rows of `width` voxels, the ground layer first. */
export function stackTexture(grid) {
  return dataPixelTexture(grid.data, grid.width, grid.depth * grid.height);
}

/**
 * A grid's slices as one geometry: a quad on top of each layer that has voxels, cut to that layer's voxels,
 * one voxel (1 / PPU) apart so the 45-degree camera sees solid sides. The model stands centred on (0, 0, 0),
 * its back at -z. Top layer first: nearest the camera, so the depth test throws out more of what is below.
 */
export function stackGeometry(grid) {
  const { width: W, depth: D, height: H } = grid;
  const builder = new GeometryBuilder();
  const rows = D * H;
  for (const { y, x0, x1, z0, z1 } of layerBounds(grid)) {
    const top = (y + 1) / PPU;
    const xa = (x0 - W / 2) / PPU;
    const xb = (x1 - W / 2) / PPU;
    const za = (z0 - D / 2) / PPU;
    const zb = (z1 - D / 2) / PPU;
    const ua = (x0 + INSET) / W;
    const ub = (x1 - INSET) / W;
    const va = (y * D + z0 + INSET) / rows;
    const vb = (y * D + z1 - INSET) / rows;
    builder.quad([[xa, top, za], [xa, top, zb], [xb, top, zb], [xb, top, za]], [[ua, va], [ua, vb], [ub, vb], [ub, va]], NORMAL);
  }
  return builder.build();
}

/**
 * Stacks of `models` (voxel grids) at `positions` ([x, z] each), each a model picked at random, turned a little
 * and scaled by `scale(rng)`: one instanced mesh per model. `wind` ({ time, strength, key }) sways them, a whole
 * voxel at a time; `focus` (seeThrough.js) dissolves those in the camera's way. Returns a mesh per model; their
 * textures go in `owned`, for the world to dispose.
 */
export function stackMeshes(models, positions, rng, { scale, castShadow, jitter = 0.08, turn = 0.35, wind = null, focus = null, owned }) {
  const picks = models.map(() => []);
  for (const position of positions) picks[Math.floor(rng.next() * models.length) % models.length].push(position);
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const up = new Vector3(0, 1, 0);
  return models.flatMap((grid, k) => {
    const list = picks[k];
    if (!list.length) return [];
    const texture = stackTexture(grid);
    owned.push(texture);
    const material = new MeshLambertMaterial({ map: texture, alphaTest: 0.5 });
    material.shadowSide = DoubleSide;
    const mesh = new InstancedMesh(stackGeometry(grid), material, list.length);
    const depth = { map: texture, alphaTest: 0.5, side: DoubleSide };
    if (wind) {
      const options = { strength: wind.strength, step: 1 / PPU, key: wind.key };
      addWind(material, wind.time, options);
      mesh.customDepthMaterial = windDepthMaterial(wind.time, options, depth);
    } else {
      mesh.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, ...depth });
    }
    if (focus) addSeeThrough(material, focus);
    // Nearest the camera first, for the same reason as the slices.
    list.sort((a, b) => b[1] - a[1]);
    list.forEach(([x, z], i) => {
      const k2 = scale(rng);
      p.set(x + rng.range(-jitter, jitter), 0, z + rng.range(-jitter, jitter));
      q.setFromAxisAngle(up, rng.range(-turn, turn));
      s.set(k2, k2, k2);
      mesh.setMatrixAt(i, m.compose(p, q, s));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return [mesh];
  });
}
