// Renders simulation actors: as Gen 4 trainers (engine/spriteTrainers.js) when their sprites loaded, otherwise as
// animated billboards, interpolated and snapped to the texel grid. A yellow ring marks the player; blob shadows
// stand in for shadow maps on the low tier.
import { CircleGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import { hashString } from '../core/rng.js';
import { ROLL_DURATION, facingVector } from '../gameplay/player.js';
import { createBillboard } from './billboard.js';
import { snapToTexel, trainerColumn, trainerRow } from './spriteAnim.js';

const GROUND_Y = 0.02;
/** How long a beaten trainer stays on the island, spinning down. */
export const LOSE_SECONDS = 1.6;
/** Seconds a hit trainer jolts for, and a trainer standing still keeps facing where they used their move. */
const JOLT_SECONDS = 0.22;
const AIM_SECONDS = 0.7;

/**
 * @param {object} options
 * @param {boolean} options.blobShadows
 * @param {object} [options.trainerKinds] - from loadSpriteTrainers(); appearances with a `model` use them
 * @param {(x: number, y: number) => void} [options.onVanish] - where a beaten trainer leaves the island
 */
export function createActorViews(scene, actors, appearances, { blobShadows, trainerKinds = {}, onVanish }) {
  const views = actors.map((actor, i) => {
    const appearance = appearances[i];
    const kind = appearance.model && trainerKinds[appearance.model.kind];
    if (kind) {
      const trainer = kind.createView(appearance.model.look, { seed: hashString(actor.id) });
      trainer.root.name = `actor-${actor.id}`;
      scene.add(trainer.root);
      const [fx, fy] = facingVector(actor.facing);
      return { actor, appearance, trainer, heading: Math.atan2(-fx, -fy), vanished: false, jolt: 0, aimFor: 0, aimHeading: 0 };
    }
    const billboard = createBillboard(appearance);
    billboard.mesh.name = `actor-${actor.id}`;
    scene.add(billboard.mesh);
    return { actor, appearance, billboard, animTime: 0, jolt: 0, aimFor: 0, aimHeading: 0 };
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
  const hidden = new Matrix4().makeScale(0, 0, 0);

  function updateTrainer(view, alpha, dt, lastStanding) {
    const { actor, trainer } = view;
    const x = actor.px + (actor.x - actor.px) * alpha;
    const z = actor.py + (actor.y - actor.py) * alpha;
    const speed = Math.hypot(actor.vx ?? 0, actor.vy ?? 0);
    view.aimFor = Math.max(0, view.aimFor - dt);
    if (view.aimFor > 0 && speed <= 0.2) view.heading = view.aimHeading;
    else if (speed > 0.2) view.heading = Math.atan2(-actor.vx, -actor.vy);
    const rolling = actor.state === 'roll' ? 1 - actor.rollTime / ROLL_DURATION : null;
    if (!actor.alive) trainer.lose();
    else if (lastStanding) trainer.win();
    trainer.update(x, z, dt, { speed, rolling, facingYaw: view.heading });
    // A hit: squashed for a moment.
    view.jolt = Math.max(0, view.jolt - dt);
    const k = Math.sin((view.jolt / JOLT_SECONDS) * Math.PI) * 0.14;
    trainer.root.scale.set(1 + k, 1 - k, 1 + k);
    const shown = actor.alive || trainer.fallenFor < LOSE_SECONDS;
    if (!shown && !view.vanished) {
      view.vanished = true;
      onVanish?.(x, z);
    }
    trainer.root.visible = shown;
    return [x, z, shown];
  }

  function updateBillboard(view, alpha, dt, yaw) {
    const { actor, billboard, appearance } = view;
    const x = snapToTexel(actor.px + (actor.x - actor.px) * alpha);
    const z = snapToTexel(actor.py + (actor.y - actor.py) * alpha);
    const moving = actor.state !== 'idle';
    const rolling = actor.state === 'roll';
    view.animTime = moving ? view.animTime + dt * (rolling ? 2.2 : 1) : 0;
    billboard.setFrame(trainerColumn(appearance, moving, view.animTime), trainerRow(actor.facing));
    const hop = rolling ? Math.sin((1 - actor.rollTime / ROLL_DURATION) * Math.PI) * 0.22 : 0;
    billboard.mesh.position.set(x, snapToTexel(hop), z);
    view.jolt = Math.max(0, view.jolt - dt);
    const k = Math.sin((view.jolt / JOLT_SECONDS) * Math.PI) * 0.14;
    billboard.mesh.scale.set((rolling ? 1.12 : 1) + k, (rolling ? 0.88 : 1) - k, 1);
    billboard.faceYaw(yaw);
    billboard.mesh.visible = actor.alive;
    return [x, z, actor.alive];
  }

  return {
    views,
    setBlobShadows(on) {
      blobs.visible = on;
      for (const view of views) (view.trainer?.mesh ?? view.billboard.mesh).castShadow = !on;
    },
    /** Actor i throws its Poké Ball; false if it is a billboard, which cannot throw. */
    sendOut(i) {
      const trainer = views[i]?.trainer;
      if (!trainer || !views[i].actor.alive) return false;
      trainer.sendOut();
      return true;
    },
    /** Actor i throws a Poké Ball at a wild Pokémon toward (dirX, dirY): they turn that way and throw. */
    throwBall(i, dirX, dirY) {
      const view = views[i];
      if (!view || !view.actor.alive) return;
      view.aimFor = AIM_SECONDS;
      view.aimHeading = Math.atan2(-dirX, -dirY);
      view.trainer?.throwBall?.();
    },
    /** Actor i was hit: they jolt and flash white. */
    hurt(i) {
      if (!views[i]) return;
      views[i].jolt = JOLT_SECONDS;
      views[i].trainer?.hurt?.();
    },
    /** Actor i used their move toward (dirX, dirY): standing, they turn that way. */
    aim(i, dirX, dirY) {
      const view = views[i];
      if (!view) return;
      view.aimFor = AIM_SECONDS;
      view.aimHeading = Math.atan2(-dirX, -dirY);
    },
    /**
     * @param {number} alpha - interpolation between the previous and current sim step
     * @param {number} dt - frame time, for animation
     * @param {number} yaw - camera yaw, for cylindrical billboarding
     * @param {number} elapsed - seconds since the match started
     */
    update(alpha, dt, yaw, elapsed) {
      let standing = 0;
      for (const { actor } of views) standing += actor.alive ? 1 : 0;
      const lastStanding = views.length > 1 && standing === 1;
      views.forEach((view, i) => {
        const [x, z, shown] = view.trainer ? updateTrainer(view, alpha, dt, lastStanding) : updateBillboard(view, alpha, dt, yaw);
        if (blobs.visible) {
          blobs.setMatrixAt(i, shown ? matrix.makeTranslation(x, GROUND_Y, z) : hidden);
        }
        if (view.actor.kind === 'player') {
          ring.visible = view.actor.alive;
          ring.position.set(x, GROUND_Y + 0.01, z);
          const pulse = 1 + Math.sin(elapsed * 4) * 0.05;
          ring.scale.set(pulse, pulse, pulse);
        }
      });
      if (blobs.visible) blobs.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      for (const view of views) {
        if (view.trainer) {
          scene.remove(view.trainer.root);
          view.trainer.dispose();
        } else {
          scene.remove(view.billboard.mesh);
          view.billboard.dispose();
        }
      }
      scene.remove(ring, blobs);
      ring.geometry.dispose();
      ringMaterial.dispose();
      blobGeometry.dispose();
      blobMaterial.dispose();
    },
  };
}
