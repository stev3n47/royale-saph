// The storm in the scene, in both looks: a wall of violet energy where the circle is, with streaks rising up
// it, now and then a flash, and a bright seam where it meets the ground; and a swirling tint over land and
// sea outside it. It follows the simulation's storm (gameplay/storm.js) every frame. The HD-2D look's is
// drawn in whole texels, its shades banded and dithered.
import { BackSide, Color, CylinderGeometry, FrontSide, Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from 'three';
import { NOISE_GLSL } from './shaderNoise.js';
import { SEA_SIZE } from './water.js';

/** How tall the wall stands, and how far below the ground it starts (under the sea). */
export const WALL_HEIGHT = 30;
const WALL_BASE = -1.5;
/** Height of the ground tint: above the land and the sea, under everything standing on them. */
const TINT_Y = 0.05;

const VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const COMMON = /* glsl */ `
uniform float time;
uniform vec2 centre;
uniform float radius;
uniform vec3 deep;
uniform vec3 glow;
uniform vec3 seam;
varying vec3 vWorld;
${NOISE_GLSL}
#ifdef PIXEL
// In the HD-2D look: whole texels, and shades in steps with an ordered dither between them.
vec2 texel(vec2 p) { return (floor(p * 32.0) + 0.5) / 32.0; }
float stepped(float v, float steps) { return floor(v * steps + bayer4(gl_FragCoord.xy)) / steps; }
#endif
`;

const WALL_FRAGMENT = /* glsl */ `
${COMMON}
void main() {
  vec2 d = vWorld.xz - centre;
  // Along the wall and up it, in world units.
  vec2 p = vec2(atan(d.y, d.x) * max(radius, 1.0), vWorld.y);
#ifdef PIXEL
  p = (floor(p * 8.0) + 0.5) / 8.0;
#endif
  float rise = time * 0.9;
  float streak = worldNoise(vec2(p.x * 0.22, p.y * 0.16 - rise * 0.32)) * 0.6 + worldNoise(vec2(p.x * 0.7 + 17.0, p.y * 0.45 - rise)) * 0.4;
  float band = smoothstep(0.45, 0.85, streak);
  // Curtains: thin bright folds that drift along the wall.
  float fold = pow(abs(sin(p.x * 0.9 + worldNoise(vec2(p.x * 0.08, p.y * 0.04 + time * 0.12)) * 7.0)), 18.0) * 0.55;
  // Now and then a stretch of wall flashes, brightest low down.
  float flash = step(0.965, worldHash(vec2(floor(p.x * 0.08), floor(time * 5.0)))) * (1.0 - smoothstep(0.0, ${(WALL_HEIGHT * 0.7).toFixed(1)}, p.y));
  float lit = clamp(band + fold + flash * 0.8, 0.0, 1.0);
  float ground = 1.0 - smoothstep(0.0, 1.4, abs(p.y));
  vec3 colour = mix(deep, glow, lit);
  colour = mix(colour, seam, ground * 0.55 + flash * 0.3);
  float alpha = 0.36 + lit * 0.42 + ground * 0.4;
  alpha *= 1.0 - smoothstep(${(WALL_HEIGHT * 0.3).toFixed(1)}, ${(WALL_HEIGHT * 0.9).toFixed(1)}, p.y);
#ifdef PIXEL
  alpha = stepped(alpha, 4.0);
  colour = floor(colour * 6.0 + 0.5) / 6.0;
#endif
  gl_FragColor = vec4(colour, clamp(alpha, 0.0, 0.88));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const TINT_FRAGMENT = /* glsl */ `
${COMMON}
void main() {
  vec2 p = vWorld.xz;
#ifdef PIXEL
  p = texel(p);
#endif
  float d = length(p - centre);
  float outside = radius <= 0.0 ? 1.0 : smoothstep(radius - 0.15, radius + 0.9, d);
  float rim = radius <= 0.0 ? 0.0 : 1.0 - smoothstep(0.0, 0.5, abs(d - radius));
  float swirl = worldNoise(p * 0.12 + time * vec2(0.18, -0.13)) * 0.6 + worldNoise(p * 0.31 - time * vec2(0.1, 0.22)) * 0.4;
  vec3 colour = mix(deep, glow, swirl * 0.45 + rim * 0.8);
  colour = mix(colour, seam, rim * 0.5);
  float alpha = outside * (0.3 + swirl * 0.2) + rim * 0.5;
#ifdef PIXEL
  alpha = stepped(alpha, 5.0);
#endif
  gl_FragColor = vec4(colour, clamp(alpha, 0.0, 0.8));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * Adds the storm to `scene`. `storm` is the simulation's (sim.storm), read every update. With `pixel`, it is
 * drawn as the HD-2D look's. Returns { group meshes, update(elapsed), dispose() }.
 */
export function createStormView(scene, storm, { pixel = false, centre = [80, 80] } = {}) {
  const uniforms = {
    time: { value: 0 },
    centre: { value: new Vector2() },
    radius: { value: 1 },
    deep: { value: new Color('#4b2390') },
    glow: { value: new Color('#b47aff') },
    seam: { value: new Color('#f3dcff') },
  };
  const defines = pixel ? { PIXEL: '' } : {};
  const material = (fragmentShader, side) =>
    new ShaderMaterial({ uniforms, defines, vertexShader: VERTEX, fragmentShader, transparent: true, depthWrite: false, side });

  const wallGeometry = new CylinderGeometry(1, 1, WALL_HEIGHT, 160, 1, true).translate(0, WALL_HEIGHT / 2, 0);
  // The far side of the wall first, then the near: the inside faces the player in the circle, the outside
  // anyone beyond it.
  const inner = new Mesh(wallGeometry, material(WALL_FRAGMENT, BackSide));
  const outer = new Mesh(wallGeometry, material(WALL_FRAGMENT, FrontSide));
  inner.name = 'storm-wall';
  outer.name = 'storm-wall-outer';
  inner.renderOrder = 10;
  outer.renderOrder = 11;
  const tint = new Mesh(new PlaneGeometry(SEA_SIZE, SEA_SIZE).rotateX(-Math.PI / 2), material(TINT_FRAGMENT, FrontSide));
  tint.name = 'storm-tint';
  tint.position.set(centre[0], TINT_Y, centre[1]);
  tint.renderOrder = 9;
  const meshes = [tint, inner, outer];
  for (const mesh of meshes) {
    mesh.frustumCulled = mesh !== tint;
    scene.add(mesh);
  }

  return {
    meshes,
    update(elapsed) {
      const on = storm.enabled;
      tint.visible = on;
      // A circle that is gone has no wall, only the storm everywhere.
      inner.visible = outer.visible = on && storm.radius > 0.05;
      if (!on) return;
      uniforms.time.value = elapsed;
      uniforms.centre.value.set(storm.x, storm.y);
      uniforms.radius.value = storm.radius;
      for (const wall of [inner, outer]) {
        wall.position.set(storm.x, WALL_BASE, storm.y);
        wall.scale.set(storm.radius, 1, storm.radius);
      }
    },
    dispose() {
      for (const mesh of meshes) {
        scene.remove(mesh);
        mesh.material.dispose();
      }
      wallGeometry.dispose();
      tint.geometry.dispose();
    },
  };
}
