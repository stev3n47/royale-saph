// Motes drifting in the light around the player: specks of dust and pollen in a box that follows the camera's
// focus and wraps round as it moves, so some are always in view. They glow faintly (bloom picks them up),
// fade in and out, and sway on the breeze: crisp squares in the HD-2D look, soft round specks in the
// game-style look. One draw call.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Vector3 } from 'three';
import { createRng } from '../core/rng.js';

/** The box the motes fill around the focus: width, height, depth in world units. */
export const MOTE_BOX = Object.freeze([30, 3.2, 24]);

const vertexShader = /* glsl */ `
attribute float phase;
uniform float time;
uniform vec3 focus;
uniform vec3 box;
uniform float size;
varying float vAlpha;
void main() {
  vec3 drift = vec3(time * 0.22 + sin(time * 0.31 + phase) * 0.7, 0.0, time * 0.07 + cos(time * 0.26 + phase * 1.7) * 0.5);
  vec2 across = mod(position.xz + drift.xz - focus.xz + box.xz * 0.5, box.xz) - box.xz * 0.5;
  vec3 p = vec3(focus.x + across.x, 0.25 + position.y + sin(time * 0.45 + phase * 2.3) * 0.25, focus.z + across.y);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = size / -mv.z;
  // Fade at the box's sides, so motes never pop in, and twinkle slowly.
  vec2 edge = 1.0 - smoothstep(0.38, 0.5, abs(across / box.xz));
  vAlpha = edge.x * edge.y * (0.35 + 0.65 * (0.5 + 0.5 * sin(time * 0.9 + phase * 3.1)));
}`;

const fragmentShader = /* glsl */ `
uniform vec3 colour;
uniform float strength;
varying float vAlpha;
void main() {
#ifdef PIXEL_MOTES
  float a = 1.0;
#else
  float a = 1.0 - smoothstep(0.15, 0.5, length(gl_PointCoord - 0.5));
#endif
  gl_FragColor = vec4(colour * strength * a * vAlpha, 1.0);
}`;

/** Adds the motes to `scene`. Returns { points, update(elapsed, x, z, pixelRatio), dispose() }. */
export function createMotes(scene, { pixel = false, count = 150, seed = 7 } = {}) {
  const rng = createRng(seed).fork('motes');
  const position = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    position[i * 3] = rng.range(0, MOTE_BOX[0]);
    position[i * 3 + 1] = rng.range(0, MOTE_BOX[1]);
    position[i * 3 + 2] = rng.range(0, MOTE_BOX[2]);
    phase[i] = rng.range(0, Math.PI * 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('phase', new BufferAttribute(phase, 1));
  const uniforms = {
    time: { value: 0 },
    focus: { value: new Vector3() },
    box: { value: new Vector3(...MOTE_BOX) },
    size: { value: 1 },
    colour: { value: new Color(pixel ? '#fff1c8' : '#fff6dc') },
    strength: { value: pixel ? 1.2 : 0.9 },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    defines: pixel ? { PIXEL_MOTES: '' } : {},
    blending: AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  const points = new Points(geometry, material);
  points.name = 'motes';
  points.frustumCulled = false; // they are placed in the shader
  points.renderOrder = 2;
  scene.add(points);
  return {
    points,
    /** `x`, `z`: the camera's focus. */
    update(elapsed, x, z, pixelRatio = 1) {
      uniforms.time.value = elapsed % 3600;
      uniforms.focus.value.set(x, 0, z);
      // A speck a few pixels across at the player's distance (about 14 units): crisp 3 x 3 texels in HD-2D.
      uniforms.size.value = (pixel ? 60 : 70) * pixelRatio;
    },
    dispose() {
      scene.remove(points);
      geometry.dispose();
      material.dispose();
    },
  };
}
