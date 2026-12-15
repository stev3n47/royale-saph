// Battles in the scene: every move in flight, drawn by its look (gameplay/moves.js) in its type's colours,
// with a trail of sparks, mud or glitter behind it; a burst where it lands, and a mark left on the ground there
// (floorMarks.js); partners stepping out and
// lunging as their trainers use moves (engine/partners.js); trainers jolting when hit; and, under the rival
// your move would aim at, a ring in your move's colour. Specials are drawn bigger, with their effect at their
// trainer; a rain marks each spot it is about to hit with a ring that tightens until the strike lands. Moves are
// drawn in whole texels, their edges dithered and their glow in steps. View only: the simulation
// (gameplay/battle.js, gameplay/specials.js) decides everything.
import {
  BufferGeometry,
  CustomBlending,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RingGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { AIM_SLACK, autoAim } from '../gameplay/battle.js';
import { MOVE_INFO } from '../gameplay/moves.js';
import { NOISE_GLSL } from '../world/shaderNoise.js';
import { createFloorMarks } from './floorMarks.js';
import { snapToTexel } from './spriteAnim.js';

/** How high moves fly, in world units: about a partner's chest. */
export const SHOT_HEIGHT = 0.55;
/** Most moves and sparks drawn at once. */
export const MAX_SHOTS = 96;
export const MAX_SPARKS = 480;
/** Seconds a new move takes to come from its partner to where the simulation has it. */
const FROM_PARTNER = 0.12;
/** How much bigger a special's shots are drawn than a move's of the same reach. */
const SPECIAL_SIZE = 1.35;
/** Specials further than this from the player play their effect only if it is baked already (vfx.js). */
const FX_NEAR = 22;
/** Most rain strikes marked on the ground at once. */
const MAX_WARNINGS = 24;

/** Shapes the shader draws, by a move's `look`; sparks and rings are for trails and bursts. */
export const SHAPES = { orb: 0, bolt: 1, leaf: 2, shard: 3, rock: 4, mud: 5, sting: 6, gust: 7, slash: 8, bite: 9, spark: 10, ring: 11 };

/** Each look's size in world units (along its flight, across it), and how many trail sparks a second it leaves. */
const LOOKS = {
  orb: { size: [1.15, 0.52], trail: 46 },
  bolt: { size: [1.5, 0.5], trail: 30 },
  leaf: { size: [0.46, 0.46], trail: 8 },
  shard: { size: [0.85, 0.34], trail: 26 },
  rock: { size: [0.6, 0.6], trail: 10 },
  mud: { size: [0.85, 0.48], trail: 26 },
  sting: { size: [0.95, 0.2], trail: 18 },
  gust: { size: [0.85, 0.85], trail: 18 },
  slash: { size: [0.95, 1.15], trail: 0 },
  bite: { size: [0.85, 0.85], trail: 0 },
};

/**
 * Each type's two colours: a bright core and the glow around it. `glow` scales how much light it gives off:
 * fire and lightning blaze, mud and rock give off none. `fall` pulls its sparks down (mud drips).
 */
export const TYPE_LOOK = {
  normal: { core: '#ffffff', glow: '#d8d2b8', light: 0.5 },
  fighting: { core: '#fff0e0', glow: '#e0482c', light: 0.7 },
  flying: { core: '#ffffff', glow: '#b9a8f5', light: 0.5 },
  poison: { core: '#f4cfff', glow: '#a63ec4', light: 0.8 },
  ground: { core: '#e9c98a', glow: '#8b6a3a', light: 0, fall: 9 },
  rock: { core: '#d9cba8', glow: '#6d5f45', light: 0, fall: 7 },
  bug: { core: '#f5ffd0', glow: '#93a81a', light: 0.6 },
  ghost: { core: '#ead8ff', glow: '#6a3fb0', light: 0.9 },
  steel: { core: '#ffffff', glow: '#9fa8c8', light: 0.6 },
  fire: { core: '#fff3b0', glow: '#ff6a12', light: 1.3 },
  water: { core: '#e8f6ff', glow: '#3f8cff', light: 0.8, fall: 4 },
  grass: { core: '#e6ffc9', glow: '#47a82a', light: 0.5 },
  electric: { core: '#fffbe0', glow: '#ffcf1a', light: 1.4 },
  psychic: { core: '#ffe0ee', glow: '#ff4f9a', light: 1 },
  ice: { core: '#ffffff', glow: '#7fd6ff', light: 0.9 },
  dragon: { core: '#e6dcff', glow: '#6f35fc', light: 1.1 },
  dark: { core: '#f0e8f4', glow: '#3e2f48', light: 0.4 },
  fairy: { core: '#fff0f8', glow: '#f08ac8', light: 0.9 },
};

const VERTEX = /* glsl */ `
attribute vec3 aCentre;
attribute vec3 aCore;
attribute vec3 aGlow;
attribute vec4 aData; // shape, angle on screen, age, seed
attribute vec2 aSize;
varying vec2 vUv;
varying vec3 vCore;
varying vec3 vGlow;
varying vec4 vData;
varying vec2 vSize;
void main() {
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float c = cos(aData.y);
  float s = sin(aData.y);
  vec2 corner = position.xy * aSize;
  vec2 r = vec2(corner.x * c - corner.y * s, corner.x * s + corner.y * c);
  vec3 world = aCentre + right * r.x + up * r.y;
  vUv = position.xy;
  vCore = aCore;
  vGlow = aGlow;
  vData = aData;
  vSize = aSize;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform float time;
uniform float glowStrength;
varying vec2 vUv;
varying vec3 vCore;
varying vec3 vGlow;
varying vec4 vData;
varying vec2 vSize;
${NOISE_GLSL}

vec2 spin(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}
// Soft edge: 1 inside d < 0, 0 outside, over w.
float inside(float d, float w) { return 1.0 - smoothstep(-w, w, d); }

void main() {
  vec2 p = vUv;
  vec2 texels = max(vec2(3.0), floor(vSize * 32.0));
  p = (floor((p + 0.5) * texels) + 0.5) / texels - 0.5;
  vec2 q = p * vSize; // world units: x along the flight, y across it
  float L = vSize.x * 0.5;
  float H = vSize.y * 0.5;
  int shape = int(vData.x + 0.5);
  float age = vData.z;
  float seed = vData.w;
  float t = time + seed * 13.0;
  float body = 0.0; // how solid
  float heat = 0.0; // core colour against the glow colour
  float halo = 0.0; // light around it
  float edge = 0.02;

  if (shape == 0) {
    // A comet: a round head, a flickering tail that tapers behind it.
    float r = H * 0.6;
    vec2 head = vec2(L - r * 1.2, 0.0);
    float d = length(q - head);
    float back = clamp((head.x - q.x) / max(0.01, 2.0 * L - r * 1.2), 0.0, 1.0);
    float wob = (worldNoise(vec2(q.x * 9.0 - t * 16.0, seed * 7.0)) - 0.5) * r * 0.9 * back;
    float width = r * pow(1.0 - back, 1.15) * step(q.x, head.x);
    float tail = inside(abs(q.y + wob) - width, edge) * (1.0 - back * 0.35);
    body = max(inside(d - r, edge), tail);
    heat = (1.0 - smoothstep(0.0, r * 0.85, d)) + (1.0 - back) * 0.3 * tail;
    halo = (1.0 - smoothstep(r * 0.6, r * 2.4, d)) * 0.8;
  } else if (shape == 1) {
    // A jagged bolt that re-forms many times a second.
    float seg = q.x * 9.0 + seed * 13.0;
    float i = floor(seg);
    float flick = floor(time * 26.0);
    float y0 = mix(worldHash(vec2(i, flick)), worldHash(vec2(i + 1.0, flick)), fract(seg)) - 0.5;
    y0 *= H * 1.4 * (1.0 - smoothstep(L * 0.55, L, abs(q.x)));
    float d = abs(q.y - y0);
    float fade = smoothstep(-L, -L * 0.3, q.x) * (1.0 - smoothstep(L * 0.85, L, q.x));
    body = inside(d - 0.035, 0.012) * fade;
    heat = body;
    halo = (1.0 - smoothstep(0.0, H * 0.9, d)) * 0.9 * fade;
  } else if (shape == 2) {
    // A spinning leaf with a pale vein.
    vec2 l = spin(q, t * 15.0);
    float a = H * 0.95;
    float b = H * 0.42 * (1.0 - pow(clamp(abs(l.x) / a, 0.0, 1.0), 2.0) * 0.7);
    float d = length(vec2(l.x / a, l.y / max(0.01, b)));
    body = inside(d - 1.0, 0.08);
    heat = inside(abs(l.y) - 0.012, 0.006) * step(abs(l.x), a * 0.8) * 0.8 + 0.15;
    halo = (1.0 - smoothstep(0.6, 1.6, d)) * 0.25;
  } else if (shape == 3) {
    // An ice shard: a long diamond, its leading facets catching the light.
    float d = abs(q.x) / (L * 0.95) + abs(q.y) / (H * 0.6);
    body = inside(d - 1.0, 0.06);
    heat = step(0.0, q.x) * step(0.0, q.y) * 0.9 + (1.0 - d) * 0.5;
    halo = (1.0 - smoothstep(0.7, 1.7, d)) * 0.6;
  } else if (shape == 4 || shape == 5) {
    // A rock tumbling (4), or a ball of mud that wobbles (5): lit from above, no glow.
    vec2 l = shape == 4 ? spin(q, t * 9.0) : q * vec2(0.85, 1.0);
    float a = atan(l.y, l.x);
    float r = H * 0.78 * (0.82 + 0.18 * worldNoise(vec2(a * 2.2 + seed * 5.0, shape == 5 ? t * 3.0 : 0.0)));
    float d = length(l);
    body = inside(d - r, edge);
    vec2 n = normalize(q + 1e-4);
    heat = clamp(0.35 + dot(n, vec2(-0.45, 0.75)) * 0.55 * smoothstep(0.0, r, d), 0.0, 1.0);
    heat *= 0.55 + 0.45 * worldNoise(l * 18.0 + seed);
    halo = 0.0;
  } else if (shape == 6) {
    // A stinger: a needle, glowing at its point.
    float w = H * 0.9 * clamp((L - q.x) / (2.0 * L), 0.0, 1.0) * smoothstep(-L, -L * 0.6, q.x);
    body = inside(abs(q.y) - w, 0.01);
    heat = smoothstep(-L * 0.2, L, q.x);
    halo = (1.0 - smoothstep(0.0, H * 2.2, abs(q.y))) * smoothstep(-L, L, q.x) * 0.7;
  } else if (shape == 7) {
    // A gust: arcs of wind whirling round, with glitter in them.
    float d = length(q);
    float a = atan(q.y, q.x) + t * 9.0;
    float ringR = H * 0.62;
    float arcs = step(0.42, fract(a / 6.2832 * 3.0));
    body = inside(abs(d - ringR) - 0.035, 0.015) * arcs * 0.85;
    body = max(body, inside(abs(d - ringR * 0.55) - 0.025, 0.012) * step(0.5, fract(a / 6.2832 * 2.0 + 0.3)) * 0.7);
    float glint = step(0.985, worldHash(floor(q * 26.0) + floor(time * 12.0)));
    heat = 0.4 + glint;
    body = max(body, glint * step(d, ringR));
    halo = (1.0 - smoothstep(ringR * 0.5, ringR * 1.5, d)) * 0.3;
  } else if (shape == 8) {
    // A slash: a crescent sweeping across the rival, white at its middle.
    float R = H * 0.8;
    float d1 = length(q - vec2(-R * 0.15, 0.0)) - R;
    float d2 = length(q - vec2(-R * 0.55, 0.0)) - R * 0.95;
    body = inside(max(d1, -d2), edge) * smoothstep(0.0, 0.3, 1.0 - abs(q.y) / R);
    heat = 1.0 - smoothstep(0.0, R * 0.9, abs(q.y));
    halo = inside(d1 - R * 0.25, 0.1) * (1.0 - inside(d2, 0.1)) * 0.6;
  } else if (shape == 9) {
    // A bite: two rows of fangs snapping shut.
    float shut = clamp(age * 5.0, 0.0, 1.0);
    float gap = mix(H * 0.75, H * 0.08, shut);
    float y = abs(q.y);
    float tooth = abs(fract(q.x / (H * 0.32)) - 0.5) * 2.0; // 0 at a fang's tip, 1 between fangs
    float jaw = y - gap;
    body = inside(jaw - 0.1 * (1.0 - tooth), edge) * step(gap - 0.06 + 0.06 * tooth, y) * step(abs(q.x), L * 0.8);
    body = max(body, inside(abs(y - gap - 0.13) - 0.05, edge) * step(abs(q.x), L * 0.85));
    heat = 0.85;
    halo = (1.0 - smoothstep(0.0, H, length(q))) * 0.4;
  } else if (shape == 10) {
    // A spark of a trail or a burst, fading as it ages.
    float d = length(q) / H;
    body = inside(d - (1.0 - age * 0.6), 0.2) * (1.0 - age);
    heat = 1.0 - age;
    halo = (1.0 - smoothstep(0.0, 1.6, d)) * 0.5 * (1.0 - age);
  } else {
    // A ring bursting outward where a move landed.
    float d = length(q) / H;
    float r = mix(0.25, 1.0, sqrt(age));
    body = inside(abs(d - r) - mix(0.14, 0.03, age), 0.05) * (1.0 - age);
    heat = 1.0 - age;
    halo = (1.0 - smoothstep(0.0, 0.25, abs(d - r))) * 0.6 * (1.0 - age);
  }

  heat = clamp(heat, 0.0, 1.0);
  halo = clamp(halo * glowStrength, 0.0, 1.5);
  float dither = bayer4(gl_FragCoord.xy);
  body = step(0.5, body + (dither - 0.5) * 0.4);
  heat = floor(heat * 3.0 + dither) / 3.0;
  halo = floor(halo * 3.0 + dither) / 3.0;
  if (body <= 0.003 && halo <= 0.003) discard;
  vec3 colour = mix(vGlow, vCore, heat);
  // Premultiplied: the body covers what is behind it, its halo adds light.
  gl_FragColor = vec4(colour * body + vGlow * halo * (1.0 - body), body);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lookOf = (type) => TYPE_LOOK[type] ?? TYPE_LOOK.normal;

/**
 * @param {import('three').Scene} scene
 * @param {object} sim - from createSim()
 * @param {object} options
 * @param {import('three').Camera} options.camera
 * @param {{ positionOf(i: number): number[] | null, attack(i, dirX, dirY, melee): void, hurt(i): void }} [options.partners]
 * @param {{ hurt(i): void, aim(i, dirX, dirY): void }} [options.actors]
 * @param {{ hurt(i): void, attack(i, dirX, dirY, melee): void }} [options.wild] - the wild Pokémon (wildPokemon.js)
 * @param {{ play(name: string, x: number, y: number, options?: object): boolean }} [options.vfx]
 * @param {number} [options.seed]
 */
export function createBattleViews(scene, sim, { camera, partners, actors, wild, vfx, seed = 1 }) {
  const group = new Group();
  group.name = 'battle';
  scene.add(group);
  const capacity = MAX_SHOTS + MAX_SPARKS;

  const quad = new BufferGeometry();
  quad.setAttribute('position', new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const geometry = new InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  const attribute = (name, size) => {
    const a = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
    a.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const centres = attribute('aCentre', 3);
  const cores = attribute('aCore', 3);
  const glows = attribute('aGlow', 3);
  const data = attribute('aData', 4);
  const sizes = attribute('aSize', 2);
  geometry.instanceCount = 0;

  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { time: { value: 0 }, glowStrength: { value: 0.85 } },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  group.add(mesh);

  // Colours as linear floats, once per type.
  const colours = new Map();
  const tmp = new Vector3();
  function coloursOf(type) {
    if (!colours.has(type)) {
      const look = lookOf(type);
      const toLinear = (hex) => {
        const n = parseInt(hex.slice(1), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
          const v = c / 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
      };
      colours.set(type, { core: toLinear(look.core), glow: toLinear(look.glow), light: look.light, fall: look.fall ?? 0 });
    }
    return colours.get(type);
  }

  // The lock-on ring under the rival your move would aim at: four arcs that turn.
  const lockMaterial = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
  const lock = new Group();
  for (let i = 0; i < 4; i++) {
    const arc = new Mesh(new RingGeometry(0.5, 0.6, 10, 1, (i * Math.PI) / 2 + 0.25, Math.PI / 2 - 0.5), lockMaterial);
    arc.rotation.x = -Math.PI / 2;
    lock.add(arc);
  }
  lock.renderOrder = 2;
  lock.visible = false;
  group.add(lock);
  let lockColour = '';

  // Where a rain is about to come down: a ring on the ground per strike, tightening as it falls.
  const warningGeometry = new RingGeometry(0.82, 1, 24, 1);
  const warnings = [];
  for (let i = 0; i < MAX_WARNINGS; i++) {
    const ring = new Mesh(warningGeometry, new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 2;
    ring.visible = false;
    group.add(ring);
    warnings.push(ring);
  }

  // Scorches, cracks, splashes and the like where moves land.
  const marks = createFloorMarks(group, { map: sim.map, seed: seed + 1 });
  const views = new Map(); // shot id -> { born, fromX, fromY }
  const sparks = []; // { x, y, h, vx, vy, vh, life, age, size, type, shape }
  let time = 0;
  let random = (seed >>> 0) || 1;
  const rand = () => (random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 4294967296;
  const right = new Vector3();
  const up = new Vector3();

  /** The screen angle of a direction (dx, dy) on the ground. */
  function screenAngle(dx, dy) {
    tmp.set(dx, 0, dy);
    return Math.atan2(tmp.dot(up), tmp.dot(right));
  }

  function spark(x, y, h, vx, vy, vh, life, size, type, shape = SHAPES.spark) {
    if (sparks.length >= MAX_SPARKS) sparks.shift();
    sparks.push({ x, y, h, vx, vy, vh, life, age: 0, size, type, shape });
  }

  function burst(x, y, type, count, power = 1) {
    const look = coloursOf(type);
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const v = (1.2 + rand() * 2.6) * power;
      spark(x, y, SHOT_HEIGHT, Math.cos(a) * v, Math.sin(a) * v, (rand() * 2 - 0.4) * power * 1.6 - look.fall * 0.1, 0.25 + rand() * 0.3, 0.1 + rand() * 0.12 * power, type);
    }
    spark(x, y, SHOT_HEIGHT, 0, 0, 0, 0.3, 0.9 * power, type, SHAPES.ring);
  }

  /** Impacts: a burst of the move's colours, and the effect for its type where there is one. */
  function impact(e, strong) {
    const move = MOVE_INFO[e.move];
    burst(e.x, e.y, move.type, strong ? 18 : 11, strong ? 1.35 : 1);
    marks.add(e.x, e.y, move.type, strong ? 1.5 : 1);
    vfx?.play(`hit:${move.type}`, e.x, e.y, { flip: e.dirX < 0 });
    if (move.type === 'water') vfx?.play('splash', e.x, e.y);
    else if (move.type === 'electric') vfx?.play('zap', e.x, e.y);
    // A super-effective hit gets a small HD impact; knockouts get the full one (vfx.js).
    if (strong) vfx?.play('impact', e.x, e.y, { height: SHOT_HEIGHT, scale: 0.5 });
  }

  function write(i, x, h, y, core, glow, shape, angle, age, seedValue, w, hgt) {
    centres.setXYZ(i, x, h, y);
    cores.setXYZ(i, core[0], core[1], core[2]);
    glows.setXYZ(i, glow[0], glow[1], glow[2]);
    data.setXYZW(i, shape, angle, age, seedValue);
    sizes.setXY(i, w, hgt);
  }

  return {
    group,
    marks,
    /** How many moves and sparks are drawn, for tests and ?debug=1. */
    get count() {
      return geometry.instanceCount;
    },
    /** Reacts to simulation events: moves used, hits, rolls through a shot, shots that stop. */
    handle(events) {
      for (const e of events) {
        if (e.type === 'attack' || e.type === 'special') {
          const move = MOVE_INFO[e.move];
          partners?.attack(e.id, e.dirX, e.dirY, move.melee);
          actors?.aim(e.id, e.dirX, e.dirY);
          const from = partners?.positionOf(e.id);
          const ox = from ? from[0] : e.x;
          const oy = from ? from[1] : e.y;
          // A puff at the partner as it uses its move.
          for (let i = 0; i < 4; i++) spark(ox + e.dirX * 0.3, oy + e.dirY * 0.3, SHOT_HEIGHT, e.dirX * (1 + rand() * 2) + (rand() - 0.5), e.dirY * (1 + rand() * 2) + (rand() - 0.5), rand(), 0.2, 0.12, move.type);
          // Moves made this step start from the partner.
          for (const shot of sim.shots) if (shot.owner === e.id && !views.has(shot.id)) views.set(shot.id, { born: time, fromX: ox, fromY: oy });
          if (e.type === 'special') {
            // A special: a burst at the partner, and its effect there, or where a rain comes down.
            burst(ox, oy, move.type, 14, 1.2);
            const near = Math.hypot(e.x - sim.player.x, e.y - sim.player.y) < FX_NEAR;
            const at = move.kind === 'rain' ? [e.tx, e.ty] : [e.x, e.y];
            if (move.fx) vfx?.play(move.fx, at[0], at[1], { flip: e.dirX < 0, ifBaked: !near });
          }
        } else if (e.type === 'strike') {
          // A rain strike lands: everyone near it was hit or rolled clear (their own events).
          impact(e, true);
        } else if (e.type === 'hit') {
          // A rain strike's hit has its burst where it landed.
          if (!MOVE_INFO[e.move].strikes) impact(e, e.effect === 'super');
          actors?.hurt(e.id);
          partners?.hurt(e.id);
          if (!MOVE_INFO[e.move].pierce) views.delete(e.shot);
        } else if (e.type === 'wildAttack') {
          // A wild Pokémon fighting back: it lunges, with a puff of its move's colours.
          const move = MOVE_INFO[e.move];
          wild?.attack(e.wild, e.dirX, e.dirY, move.melee);
          for (let i = 0; i < 4; i++) spark(e.x + e.dirX * 0.3, e.y + e.dirY * 0.3, SHOT_HEIGHT, e.dirX * (1 + rand() * 2) + (rand() - 0.5), e.dirY * (1 + rand() * 2) + (rand() - 0.5), rand(), 0.2, 0.12, move.type);
        } else if (e.type === 'wildHit') {
          // A wild Pokémon hit: the same burst, and it flinches.
          if (!MOVE_INFO[e.move].strikes) impact(e, e.effect === 'super');
          wild?.hurt(e.wild);
          if (!MOVE_INFO[e.move].pierce) views.delete(e.shot);
        } else if (e.type === 'shotEnd' && (e.reason === 'cut' || e.reason === 'clash')) {
          // Cut down by a strike: the shot bursts apart in its colours and a slash of the strike's flashes across
          // it. Two strikes that meet throw sparks of both.
          const strike = MOVE_INFO[e.byMove ?? e.move];
          burst(e.x, e.y, MOVE_INFO[e.move].type, 9, 0.9);
          if (e.reason === 'clash') burst(e.x, e.y, strike.type, 9, 0.9);
          spark(e.x, e.y, SHOT_HEIGHT, 0, 0, 0, 0.22, 0.9, strike.type, SHAPES.slash);
          vfx?.play('cut', e.x, e.y);
          views.delete(e.shot);
        } else if (e.type === 'shotEnd') {
          burst(e.x, e.y, MOVE_INFO[e.move].type, e.reason === 'wall' ? 8 : 5, e.reason === 'wall' ? 0.8 : 0.5);
          // A move that runs out of reach comes down and leaves a smaller mark; one that hits a wall leaves none.
          if (e.reason === 'range') marks.add(e.x, e.y, MOVE_INFO[e.move].type, 0.6);
          views.delete(e.shot);
        }
      }
    },
    update(dt, alpha) {
      time += dt;
      material.uniforms.time.value = time;
      marks.update(dt);
      camera.updateMatrixWorld();
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      let n = 0;

      for (const shot of sim.shots) {
        if (n >= MAX_SHOTS) break;
        const move = MOVE_INFO[shot.move];
        const look = LOOKS[move.look];
        const c = coloursOf(move.type);
        let view = views.get(shot.id);
        if (!view) {
          view = { born: time, fromX: shot.px, fromY: shot.py };
          views.set(shot.id, view);
        }
        const age = time - view.born;
        let x = shot.px + (shot.x - shot.px) * alpha;
        let y = shot.py + (shot.y - shot.py) * alpha;
        const k = Math.min(1, age / FROM_PARTNER);
        x = view.fromX + (x - view.fromX) * k;
        y = view.fromY + (y - view.fromY) * k;
        x = snapToTexel(x);
        y = snapToTexel(y);
        const grow = Math.min(1, 0.4 + age * 8);
        const scale = ((move.radius / 0.32) * 0.5 + 0.5) * (move.special ? SPECIAL_SIZE : 1);
        write(n++, x, SHOT_HEIGHT, y, c.core, c.glow, SHAPES[move.look], screenAngle(shot.dx, shot.dy), age, (shot.id % 97) / 97, look.size[0] * scale * grow, look.size[1] * scale * grow);
        // A trail behind it.
        let due = look.trail * dt;
        while (due > 0 && (due >= 1 || rand() < due)) {
          due -= 1;
          const back = 0.15 + rand() * 0.25;
          spark(x - shot.dx * back, y - shot.dy * back, SHOT_HEIGHT + (rand() - 0.5) * 0.2, (rand() - 0.5) * 0.8, (rand() - 0.5) * 0.8, (rand() - 0.5) * 0.6 - c.fall * 0.15, 0.22 + rand() * 0.22, 0.06 + rand() * 0.08, move.type);
        }
      }
      // Forget moves that are gone without a hit or an end (a match won mid-flight).
      if (views.size > sim.shots.length + 16) for (const id of views.keys()) if (!sim.shots.some((s) => s.id === id)) views.delete(id);

      let keep = 0;
      for (const s of sparks) {
        s.age += dt;
        if (s.age >= s.life) continue;
        const look = coloursOf(s.type);
        s.vh -= look.fall * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.h = Math.max(0.05, s.h + s.vh * dt);
        s.vx *= 1 - Math.min(1, dt * 3);
        s.vy *= 1 - Math.min(1, dt * 3);
        sparks[keep++] = s;
        if (n >= capacity) continue;
        write(n++, snapToTexel(s.x), s.h, snapToTexel(s.y), look.core, look.glow, s.shape, 0, s.age / s.life, 0, s.size, s.size);
      }
      sparks.length = keep;
      geometry.instanceCount = n;
      for (const a of [centres, cores, glows, data, sizes]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }

      // Rain about to come down: a ring in its colour round each spot, tightening and brightening as it falls.
      let w = 0;
      for (const strike of sim.strikes) {
        if (w >= MAX_WARNINGS) break;
        const move = MOVE_INFO[strike.move];
        const ring = warnings[w++];
        const left = Math.max(0, strike.delay) / Math.max(1e-3, strike.total);
        const size = move.radius * (1 + left * 0.8);
        ring.visible = true;
        ring.position.set(snapToTexel(strike.x), 0.05, snapToTexel(strike.y));
        ring.scale.set(size, size, 1);
        ring.material.color.set(lookOf(move.type).glow);
        ring.material.opacity = 0.45 + 0.5 * (1 - left) * (0.75 + 0.25 * Math.sin(time * 24));
      }
      for (; w < MAX_WARNINGS; w++) warnings[w].visible = false;

      // Lock on to whoever the player's move would aim at: a rival, else a wild Pokémon.
      const player = sim.player;
      const move = MOVE_INFO[player.move];
      const aim = player.alive && sim.winner < 0 ? autoAim(sim, player, move.range * AIM_SLACK) : null;
      const target = aim ? (aim.target >= 0 ? sim.actors[aim.target] : sim.wild[aim.wild]) : null;
      lock.visible = !!target;
      if (target) {
        const look = lookOf(move.type);
        if (lockColour !== look.glow) {
          lockColour = look.glow;
          lockMaterial.color.set(look.glow);
        }
        lock.position.set(target.px + (target.x - target.px) * alpha, 0.04, target.py + (target.y - target.py) * alpha);
        lock.rotation.y = time * 1.6;
        const pulse = 1 + Math.sin(time * 7) * 0.06;
        lock.scale.set(pulse, 1, pulse);
      }
    },
    dispose() {
      marks.dispose();
      scene.remove(group);
      quad.dispose();
      geometry.dispose();
      material.dispose();
      for (const arc of lock.children) arc.geometry.dispose();
      lockMaterial.dispose();
      warningGeometry.dispose();
      for (const ring of warnings) ring.material.dispose();
    },
  };
}
