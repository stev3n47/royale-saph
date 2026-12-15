// A sprite-stacked card, for the ?look=stack preview: one trainer, Pokémon or ball drawn as a stack of horizontal
// slices, one per row of its sprite frame, puffed out into a volume (engine/puff.js) so it has depth, takes the
// sun on its rounded sides and casts a solid shadow. It plays the same sheets and frames as a flat card
// (spriteCard.js) and has the same API, so the views use either.
//
// Each slice is a quad as wide as its row and as deep as the row is thick at its deepest; the fragment shader
// keeps the voxels within each pixel's thickness and drops the rest. A voxel inside the volume shows the colour
// just inside the outline, so outlines wrap the edges and do not smear across the top.
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshDepthMaterial, MeshLambertMaterial, RGBADepthPacking, Vector2 } from 'three';
import { dataPixelTexture, imagePixels } from '../assets/pixelTexture.js';
import { patchMaterial } from '../world/materialPatch.js';
import { frameSpans, puffSheet } from './puff.js';
import { CARD_STRETCH, cardFlash, cardFrame } from './spriteCard.js';

/** How much a slice's light follows the volume's own surface, 0 (lit as a flat card) to 1. */
const SHAPE = 0.5;
/** A hair inside each frame, as the flat card keeps. */
const INSET = 0.02;

/** Puffs of sheet images, made once: image -> (frame size -> { texture, data, width, height, spans }). */
const puffs = new WeakMap();

/** The puff of `texture`'s image cut into frames of `sheet`'s size, made the first time it is drawn. */
function puffOf(texture, sheet) {
  const image = texture.image;
  let bySize = puffs.get(image);
  if (!bySize) puffs.set(image, (bySize = new Map()));
  const key = `${sheet.frameWidth}x${sheet.frameHeight}`;
  let entry = bySize.get(key);
  if (entry) return entry;
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const rgba = imagePixels(image);
  let data;
  if (rgba) data = puffSheet(rgba, width, height, sheet.frameWidth, sheet.frameHeight).data;
  else data = new Uint8Array(width * height * 4).fill(4); // unreadable: a slab one pixel deep each way
  entry = { texture: dataPixelTexture(data, width, height), data, width, height, spans: new Map() };
  bySize.set(key, entry);
  return entry;
}

/** The rows of frame (`column`, `row`) that hold something, from the top: [first column, end, deepest] or null. */
function spansOf(puff, sheet, column, row) {
  const key = `${column},${row}`;
  let spans = puff.spans.get(key);
  if (!spans) {
    const { frameWidth: fw, frameHeight: fh } = sheet;
    spans = frameSpans(puff.data, puff.width, puff.height, column * fw, row * fh, fw, fh);
    puff.spans.set(key, spans);
  }
  return spans;
}

const VERTEX_PARS = /* glsl */ `
attribute float stackDepth;
varying float vStackDepth;`;

const LIT_VERTEX_PARS = /* glsl */ `
varying vec3 vStackX;
varying vec3 vStackY;
varying vec3 vStackZ;`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D puffMap;
varying float vStackDepth;
float stackThickness(vec4 puff) {
  return mod(floor(puff.a * 255.0 + 0.5), 64.0) / 4.0;
}`;

/** The voxel this fragment falls in, in pixels out from the middle; dropped if the pixel is not that thick. */
const KEEP = /* glsl */ `
#ifdef USE_MAP
vec4 stackPuff = texture2D(puffMap, vMapUv);
float stackT = stackThickness(stackPuff);
float stackZ = floor(vStackDepth) + 0.5;
if (abs(stackZ) > stackT) discard;
#endif`;

/** Makes the materials of a stack card: the lit one and its shadow's. */
function stackMaterials(puffMap, puffTexel) {
  const material = new MeshLambertMaterial({ alphaTest: 0.5, side: DoubleSide });
  patchMaterial(material, 'stack-card', (shader) => {
    shader.uniforms.puffMap = puffMap;
    shader.uniforms.puffTexel = puffTexel;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}\n${LIT_VERTEX_PARS}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vStackDepth = stackDepth;
vStackX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));
vStackY = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));
vStackZ = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}\n${LIT_VERTEX_PARS}\nuniform vec2 puffTexel;`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
${KEEP}
#ifdef USE_MAP
{
  // Inside the volume, the body's own colour; on its skin, the sprite's, outline and all. An outline open only
  // above or below wraps the top or the bottom of the body, not its front.
  float flags = floor(floor(stackPuff.a * 255.0 + 0.5) / 64.0);
  bool skin = abs(stackZ) > stackT - 1.0;
  if (flags > 0.5) {
    bool openUp = mod(flags, 2.0) > 0.5;
    bool openDown = flags > 1.5;
    skin = skin && ((openUp && stackZ < 0.0) || (openDown && stackZ > 0.0));
  }
  if (!skin) diffuseColor.rgb = diffuse * stackPuff.rgb;
}
#endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
#ifdef USE_MAP
{
  // The volume's surface leans where its thickness changes: rounded sides take the sun or turn from it.
  float tL = stackThickness(texture2D(puffMap, vMapUv - vec2(puffTexel.x, 0.0)));
  float tR = stackThickness(texture2D(puffMap, vMapUv + vec2(puffTexel.x, 0.0)));
  float tD = stackThickness(texture2D(puffMap, vMapUv - vec2(0.0, puffTexel.y)));
  float tU = stackThickness(texture2D(puffMap, vMapUv + vec2(0.0, puffTexel.y)));
  vec3 stackN = normalize(vec3(-(tR - tL) * 0.5, -(tU - tD) * 0.5 / ${CARD_STRETCH.toFixed(4)}, sign(stackZ)));
  stackN = normalize(mix(vec3(0.0, 0.7071, 0.7071), stackN, ${SHAPE.toFixed(2)}));
  normal = normalize(stackN.x * vStackX + stackN.y * vStackY + stackN.z * vStackZ);
}
#endif`,
      );
  });
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, alphaTest: 0.5, side: DoubleSide });
  patchMaterial(depth, 'stack-card-depth', (shader) => {
    shader.uniforms.puffMap = puffMap;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStackDepth = stackDepth;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${KEEP}`);
  });
  return { material, depth };
}

/** Geometry for up to `capacity` slices: corners, UVs, depths in pixels, and normals tipped up as the cards'. */
function sliceGeometry(capacity) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(capacity * 12), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(capacity * 8), 2));
  geometry.setAttribute('stackDepth', new BufferAttribute(new Float32Array(capacity * 4), 1));
  const normals = new Float32Array(capacity * 12);
  for (let i = 0; i < normals.length; i += 3) {
    normals[i + 1] = Math.SQRT1_2;
    normals[i + 2] = Math.SQRT1_2;
  }
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  const index = [];
  for (let q = 0; q < capacity; q++) index.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
  geometry.setIndex(index);
  return geometry;
}

/**
 * The slices of frame (`column`, `row`) of `sheet`, from `spans` (spansOf()): per slice its corners, UVs and
 * depths, the card `scale` times its texel size with its foot line on the ground, as cardFrame() places a flat
 * card. Returns { positions, uvs, depths, count, top }.
 */
export function stackSlices(sheet, spans, column, row, { scale = 1, foot = 0, width, height } = {}) {
  const { frameWidth: fw, frameHeight: fh } = sheet;
  const frame = cardFrame(sheet, column, row, { scale, foot });
  const bottom = frame.positions[1];
  const w = frame.width;
  const texel = w / fw; // world units a pixel, across and deep
  const step = (frame.top - bottom) / fh; // world units a row, up
  const positions = [];
  const uvs = [];
  const depths = [];
  let count = 0;
  for (let i = 0; i < fh; i++) {
    const span = spans[i];
    if (!span) continue;
    const [first, end, deepest] = span;
    const y = bottom + (fh - i - 0.5) * step;
    const xa = -w / 2 + first * texel;
    const xb = -w / 2 + end * texel;
    const z = Math.ceil(deepest - 1e-6);
    const zw = z * texel;
    const ua = (column * fw + first + INSET) / width;
    const ub = (column * fw + end - INSET) / width;
    const v = 1 - (row * fh + i + 0.5) / height;
    // Back left, front left, front right, back right: facing up.
    positions.push(xa, y, -zw, xa, y, zw, xb, y, zw, xb, y, -zw);
    uvs.push(ua, v, ua, v, ub, v, ub, v);
    depths.push(-z, z, z, -z);
    count++;
  }
  return { positions, uvs, depths, count, top: frame.top };
}

/** One stacked card, with createSpriteCard()'s API. */
export function createStackCard({ tint = null } = {}) {
  let capacity = 64;
  let geometry = sliceGeometry(capacity);
  const puffMap = { value: null };
  const puffTexel = { value: new Vector2(1, 1) };
  const { material, depth } = stackMaterials(puffMap, puffTexel);
  if (tint) material.color = new Color(tint);
  const flash = cardFlash(material);
  const mesh = new Mesh(geometry, material);
  mesh.customDepthMaterial = depth;
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false; // the bounds change with every frame
  mesh.visible = false; // until it has a frame
  let shown = null;
  let shownKey = '';

  return {
    mesh,
    material,
    /** World height of the frame shown, from the ground up. */
    top: 0,
    show(texture, sheet, column, row, { scale = 1, foot = 0 } = {}) {
      const key = `${column},${row},${scale},${foot}`;
      if (sheet === shown && key === shownKey && material.map === texture) return;
      const puff = puffOf(texture, sheet);
      if (material.map !== texture) {
        const first = !material.map;
        material.map = texture;
        depth.map = texture;
        if (first) {
          material.needsUpdate = true;
          depth.needsUpdate = true;
        }
      }
      puffMap.value = puff.texture;
      puffTexel.value.set(1 / puff.width, 1 / puff.height);
      const slices = stackSlices(sheet, spansOf(puff, sheet, column, row), column, row, { scale, foot, width: puff.width, height: puff.height });
      if (slices.count > capacity) {
        capacity = Math.max(slices.count, capacity * 2);
        geometry.dispose();
        geometry = sliceGeometry(capacity);
        mesh.geometry = geometry;
      }
      geometry.attributes.position.array.set(slices.positions);
      geometry.attributes.uv.array.set(slices.uvs);
      geometry.attributes.stackDepth.array.set(slices.depths);
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.uv.needsUpdate = true;
      geometry.attributes.stackDepth.needsUpdate = true;
      geometry.setDrawRange(0, slices.count * 6);
      this.top = slices.top;
      shown = sheet;
      shownKey = key;
      mesh.visible = slices.count > 0;
    },
    flash: () => flash.flash(),
    get flashing() {
      return flash.flashing;
    },
    glow: (level) => flash.glow(level),
    aura: (colour, level) => flash.aura(colour, level),
    tick: (dt) => flash.tick(dt),
    dispose() {
      geometry.dispose();
      material.dispose();
      depth.dispose();
    },
  };
}
