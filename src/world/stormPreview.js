// Visual-only storm wall: a translucent open cylinder. It deals no damage in
// Phase 1. Toggle with F2 or start with ?storm=preview.
import { AdditiveBlending, CylinderGeometry, DoubleSide, Mesh, MeshBasicMaterial } from 'three';

const HEIGHT = 26;

export function createStormPreview(scene, { x, y, radius }) {
  const material = new MeshBasicMaterial({
    color: 0x9b6bff,
    transparent: true,
    opacity: 0.2,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  const mesh = new Mesh(new CylinderGeometry(radius, radius, HEIGHT, 128, 1, true), material);
  mesh.position.set(x, HEIGHT / 2 - 1, y);
  mesh.renderOrder = 10;
  mesh.visible = false;
  scene.add(mesh);
  return {
    circle: { x, y, radius },
    get visible() {
      return mesh.visible;
    },
    setVisible(on) {
      mesh.visible = on;
    },
    toggle() {
      mesh.visible = !mesh.visible;
      return mesh.visible;
    },
    update(elapsed) {
      material.opacity = 0.16 + Math.sin(elapsed * 2.2) * 0.04;
    },
    dispose() {
      scene.remove(mesh);
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
