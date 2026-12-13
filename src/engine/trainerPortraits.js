// Select-screen portraits of the game-style trainers: each one rendered once from the knees up, in a
// three-quarter view, on a small WebGL canvas of its own, then copied to a 2D canvas the menu shows.
import { DirectionalLight, HemisphereLight, NeutralToneMapping, PerspectiveCamera, SRGBColorSpace, Scene, WebGLRenderer } from 'three';
import { createGameTrainerView } from './gameTrainers.js';

const WIDTH = 192;
const HEIGHT = 192;
/** The part of the body in frame, as fractions of its height. */
const FRAME = [0.3, 1.04];

/** Sets `portrait` on each trainer of a game-style library (buildGameLibrary()). Never throws. */
export function renderGamePortraits(trainers) {
  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch (err) {
    console.warn('[trainers] Portraits unavailable:', err.message);
    for (const trainer of trainers) trainer.portrait ??= blank();
    return;
  }
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  scene.add(new HemisphereLight(0xe4f1ff, 0x6f6450, 1.5));
  const key = new DirectionalLight(0xfff2dc, 2.4);
  key.position.set(-1.5, 2.5, 3);
  scene.add(key);
  const camera = new PerspectiveCamera(24, WIDTH / HEIGHT, 0.1, 20);
  try {
    for (const trainer of trainers) {
      const view = createGameTrainerView(trainer.model.look, { seed: 7 });
      // A three-quarter view, looking at the viewer.
      view.update(0, 0, 0, { facingYaw: Math.PI - 0.45 });
      view.bones.head.rotation.set(0.05, 0.3, 0);
      view.bones.eyes.scale.set(1, 1, 1);
      scene.add(view.root);
      const h = view.height;
      const middle = ((FRAME[0] + FRAME[1]) / 2) * h;
      const distance = (((FRAME[1] - FRAME[0]) / 2) * h) / Math.tan((camera.fov * Math.PI) / 360);
      camera.position.set(0, middle + h * 0.08, distance);
      camera.lookAt(0, middle, 0);
      renderer.render(scene, camera);
      const canvas = blank();
      canvas.getContext('2d').drawImage(renderer.domElement, 0, 0);
      trainer.portrait = canvas;
      scene.remove(view.root);
      view.dispose();
    }
  } catch (err) {
    console.warn('[trainers] Portraits failed:', err.message);
    for (const trainer of trainers) trainer.portrait ??= blank();
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

function blank() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  return canvas;
}
