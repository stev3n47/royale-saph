// Fixed-yaw follow camera: 35 degree FOV, pitched 40-50 degrees down, never rotates.
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

export const CAMERA_FOV = 35;
export const DEFAULT_PITCH = 45;
const DISTANCE = 14; // units from the focus point
const FOLLOW_RATE = 8; // higher is snappier

export function createFollowCamera({ aspect = 16 / 9, pitchDeg = DEFAULT_PITCH } = {}) {
  const camera = new PerspectiveCamera(CAMERA_FOV, aspect, 0.5, 220);
  const pitch = MathUtils.degToRad(MathUtils.clamp(pitchDeg, 40, 50));
  const offset = new Vector3(0, Math.sin(pitch) * DISTANCE, Math.cos(pitch) * DISTANCE);
  const target = new Vector3();
  const yaw = Math.atan2(offset.x, offset.z); // 0: the camera looks north

  const apply = () => {
    camera.position.copy(target).add(offset);
    camera.lookAt(target);
  };

  return {
    camera,
    target,
    yaw,
    /** Jumps straight to a point (x, z). */
    snapTo(x, z) {
      target.set(x, 0, z);
      apply();
    },
    /** Eases towards a point (x, z), independent of frame rate. */
    follow(x, z, dt) {
      const k = 1 - Math.exp(-FOLLOW_RATE * dt);
      target.x += (x - target.x) * k;
      target.z += (z - target.z) * k;
      apply();
    },
    setAspect(value) {
      camera.aspect = value;
      camera.updateProjectionMatrix();
    },
  };
}
