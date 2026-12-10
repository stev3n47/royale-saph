// Renders simulation actors as animated billboards: interpolated, snapped to
// the texel grid, with a yellow ring under the player and blob shadows on the
// low tier.
import { CircleGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import { ROLL_DURATION } from '../gameplay/player.js';
import { createBillboard } from './billboard.js';
import { snapToTexel, trainerColumn, trainerRow } from './spriteAnim.js';

const GROUND_Y = 0.02;

export function createActorViews(scene, actors, appearances, { blobShadows }) {
  const views = actors.map((actor, i) => {
    const appearance = appearances[i];
    const billboard = createBillboard(appearance);
    billboard.mesh.name = `actor-${actor.id}`;
    scene.add(billboard.mesh);
    return { actor, appearance, billboard, animTime: 0 };
  });

  const ringMaterial = new MeshBasicMaterial({ color: 0xffd21f, transparent: true, opacity: 0.95, depthWrite: false });
  const ring = new Mesh(new RingGeometry(0.4, 0.52, 40), ringMaterial);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 2;
  scene.add(ring);

  const blobMaterial = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
  const blobGeometry = new CircleGeometry(0.34, 18).rotateX(-Math.PI / 2);
  const blobs = new InstancedMesh(blobGeometry, blobMaterial, actors.length);
  blobs.renderOrder = 1;
  blobs.frustumCulled = false;
  blobs.visible = blobShadows;
  scene.add(blobs);
  const matrix = new Matrix4();

  return {
    views,
    setBlobShadows(on) {
      blobs.visible = on;
      for (const view of views) view.billboard.mesh.castShadow = !on;
    },
    /**
     * @param {number} alpha - interpolation between the previous and current sim step
     * @param {number} dt - frame time, for animation
     * @param {number} yaw - camera yaw, for cylindrical billboarding
     * @param {number} elapsed - seconds since the match started
     */
    update(alpha, dt, yaw, elapsed) {
      views.forEach((view, i) => {
        const { actor, billboard, appearance } = view;
        const x = snapToTexel(actor.px + (actor.x - actor.px) * alpha);
        const z = snapToTexel(actor.py + (actor.y - actor.py) * alpha);
        const moving = actor.state !== 'idle';
        const rolling = actor.state === 'roll';
        view.animTime = moving ? view.animTime + dt * (rolling ? 2.2 : 1) : 0;
        billboard.setFrame(trainerColumn(appearance, moving, view.animTime), trainerRow(actor.facing));
        const hop = rolling ? Math.sin((1 - actor.rollTime / ROLL_DURATION) * Math.PI) * 0.22 : 0;
        billboard.mesh.position.set(x, snapToTexel(hop), z);
        billboard.mesh.scale.set(rolling ? 1.12 : 1, rolling ? 0.88 : 1, 1);
        billboard.faceYaw(yaw);
        billboard.mesh.visible = actor.alive;
        if (blobs.visible) {
          matrix.makeTranslation(x, GROUND_Y, z);
          blobs.setMatrixAt(i, matrix);
        }
        if (actor.kind === 'player') {
          ring.position.set(x, GROUND_Y + 0.01, z);
          const pulse = 1 + Math.sin(elapsed * 4) * 0.05;
          ring.scale.set(pulse, pulse, pulse);
        }
      });
      if (blobs.visible) blobs.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      for (const view of views) {
        scene.remove(view.billboard.mesh);
        view.billboard.dispose();
      }
      scene.remove(ring, blobs);
      ring.geometry.dispose();
      ringMaterial.dispose();
      blobGeometry.dispose();
      blobMaterial.dispose();
    },
  };
}
