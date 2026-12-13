// Select-screen portraits of the partner Pokémon: each starter rendered once from the chosen look's model set,
// in a three-quarter view, standing on a soft shadow. Cobblemon's are drawn small, with no smoothing and a
// dark outline, so they read as sprites beside the HD-2D trainers; the Pokémon 3D API's are drawn smooth, at
// twice the size and scaled down. One small WebGL canvas draws them all, while the select screen shows.
import { Box3, DirectionalLight, HemisphereLight, NeutralToneMapping, PerspectiveCamera, SRGBColorSpace, Scene, Vector3, WebGLRenderer } from 'three';
import { createSpecies } from './pokemonModels.js';
import { MODEL_SCALE } from './trainerModels.js';

/** Canvas sizes, in pixels. Both render at SUPERSAMPLE times this and are scaled down: pixel portraits then snap
 * their edges back to whole pixels, with each pixel the average of the texels under it. */
export const SMOOTH_SIZE = 192;
export const PIXEL_SIZE = 60;
const SUPERSAMPLE = { smooth: 2, pixel: 4 };
/** How much of the frame the Pokémon spans, across its wider side. */
const FILL = 0.8;
/** Turned from facing the camera, as the game-style trainers' portraits are. */
const YAW = Math.PI - 0.55;
/** Seconds into its idle: a pose a little way into the loop rather than its first frame. */
const IDLE_TIME = 0.4;
const ELEVATION = (12 * Math.PI) / 180;
const OUTLINE = [22, 24, 42];
const SHADOW = [12, 14, 30];

let rig = null;

function portraitRig() {
  if (rig) return rig;
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  scene.add(new HemisphereLight(0xe4f1ff, 0x6f6450, 1.4));
  const key = new DirectionalLight(0xfff2dc, 2.4);
  key.position.set(-1.5, 2.5, 3);
  // A cool rim from behind picks the outline out of the dark card.
  const rim = new DirectionalLight(0xc6dcff, 1.5);
  rim.position.set(2, 1.5, -3);
  scene.add(key, rim);
  rig = { renderer, scene, camera: new PerspectiveCamera(24, 1, 0.01, 100) };
  return rig;
}

/** Frees the portrait renderer; the next portrait makes a new one. Call when the select screen closes. */
export function releasePortraitRenderer() {
  if (!rig) return;
  rig.renderer.dispose();
  rig.renderer.forceContextLoss();
  rig = null;
}

const corner = new Vector3();
const right = new Vector3();
const up = new Vector3();

/**
 * Points `camera` at `box` from the front and a little above, close enough that the box spans FILL of the
 * frame and centred on it. Two passes: the first from the bounding sphere, the second from what it projected.
 */
export function frameBox(camera, box) {
  const centre = box.getCenter(new Vector3());
  const direction = new Vector3(0, Math.sin(ELEVATION), Math.cos(ELEVATION));
  const halfFov = (camera.fov * Math.PI) / 360;
  let distance = box.getBoundingSphere({ center: new Vector3(), radius: 0 }).radius / Math.sin(halfFov);
  for (let pass = 0; pass < 3; pass++) {
    camera.position.copy(centre).addScaledVector(direction, distance);
    camera.lookAt(centre);
    camera.updateMatrixWorld();
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
      minX = Math.min(minX, corner.x);
      maxX = Math.max(maxX, corner.x);
      minY = Math.min(minY, corner.y);
      maxY = Math.max(maxY, corner.y);
    }
    // Recentre on the projected box, then move in or out until it spans FILL of the frame.
    const half = distance * Math.tan(halfFov);
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    centre.addScaledVector(right, ((minX + maxX) / 2) * half).addScaledVector(up, ((minY + maxY) / 2) * half);
    distance *= Math.max(maxX - minX, maxY - minY) / 2 / FILL;
  }
  camera.position.copy(centre).addScaledVector(direction, distance);
  camera.lookAt(centre);
  camera.updateMatrixWorld();
}

/**
 * Finishes a pixel portrait in place (`data` is RGBA, `width` x `height`): alpha becomes all or nothing, empty
 * pixels beside the Pokémon become a dark outline, and empty pixels inside `shadow` ({ x, y, rx, ry }) a
 * two-tone shadow, darker in the middle.
 */
export function finishPixelSprite(data, width, height, shadow) {
  const solid = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    solid[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
    data[i * 4 + 3] = solid[i] * 255;
  }
  const at = (x, y) => x >= 0 && y >= 0 && x < width && y < height && solid[y * width + x] === 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (solid[i]) continue;
      let colour = null;
      let alpha = 255;
      if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) colour = OUTLINE;
      else if (shadow) {
        const d = ((x + 0.5 - shadow.x) / shadow.rx) ** 2 + ((y + 0.5 - shadow.y) / shadow.ry) ** 2;
        if (d < 1) {
          colour = SHADOW;
          alpha = d < 0.45 ? 110 : 60;
        }
      }
      if (!colour) continue;
      data.set([...colour, alpha], i * 4);
    }
  }
  return data;
}

/**
 * A portrait canvas for `model` (a loaded species, from a model set's species()); `build` turns it into a
 * species as that set's own does. Throws if it cannot be drawn.
 */
export function renderPokemonPortrait(model, { build = createSpecies, pixel = false } = {}) {
  const { renderer, scene, camera } = portraitRig();
  const species = build(model);
  const view = species.view({ scale: MODEL_SCALE, seed: 3, yaw: YAW });
  view.update(IDLE_TIME, { speed: 0, heading: YAW });
  species.update?.(0);
  scene.add(view.root);
  try {
    view.root.updateMatrixWorld(true);
    view.root.traverse((node) => node.isSkinnedMesh && node.skeleton.update());
    // The posed body, and the ground beneath it for the shadow.
    const box = new Box3().setFromObject(view.root, true);
    const ground = new Vector3((box.min.x + box.max.x) / 2, 0, (box.min.z + box.max.z) / 2);
    box.expandByPoint(ground);
    frameBox(camera, box);
    const size = pixel ? PIXEL_SIZE * SUPERSAMPLE.pixel : SMOOTH_SIZE * SUPERSAMPLE.smooth;
    renderer.setSize(size, size, false);
    renderer.render(scene, camera);

    // The shadow: an ellipse about the ground point, most of the body's width across.
    const out = document.createElement('canvas');
    out.width = out.height = pixel ? PIXEL_SIZE : SMOOTH_SIZE;
    const across = ((new Vector3(box.max.x, 0, ground.z).project(camera).x - new Vector3(box.min.x, 0, ground.z).project(camera).x) / 2) * out.width;
    const foot = ground.project(camera);
    const shadow = { x: ((foot.x + 1) / 2) * out.width, y: ((1 - foot.y) / 2) * out.height, rx: across * 0.42, ry: across * 0.12 };
    const ctx = out.getContext('2d', { willReadFrequently: pixel });
    ctx.imageSmoothingQuality = 'high';
    if (pixel) {
      ctx.drawImage(renderer.domElement, 0, 0, out.width, out.height);
      const image = ctx.getImageData(0, 0, out.width, out.height);
      finishPixelSprite(image.data, out.width, out.height, shadow);
      ctx.putImageData(image, 0, 0);
    } else {
      ctx.save();
      ctx.translate(shadow.x, shadow.y);
      ctx.scale(1, shadow.ry / shadow.rx);
      const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, shadow.rx);
      gradient.addColorStop(0, 'rgba(8, 10, 24, 0.5)');
      gradient.addColorStop(1, 'rgba(8, 10, 24, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(-shadow.rx, -shadow.rx, shadow.rx * 2, shadow.rx * 2);
      ctx.restore();
      ctx.drawImage(renderer.domElement, 0, 0, out.width, out.height);
    }
    out.className = pixel ? 'starter-sprite model' : 'starter-sprite model smooth';
    return out;
  } finally {
    scene.remove(view.root);
    // The species' meshes and textures are left to the renderer's release: the Pokémon 3D API's share
    // theirs with the loaded model, which the match builds from again.
    view.dispose();
  }
}
