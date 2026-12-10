// Sun with a tight shadow frustum that follows the player, hemisphere fill, light fog.
import { Color, DirectionalLight, Fog, HemisphereLight, Matrix4, Vector3 } from 'three';

const SKY = 0xbcd8f0;
const FRUSTUM = 22; // half-size of the shadow box, in units
const SUN_OFFSET = new Vector3(-26, 52, 34); // from the focus point towards the sun

export function createLighting(scene, { shadowMapSize }) {
  scene.background = new Color(SKY);
  scene.fog = new Fog(SKY, 42, 110);

  const hemi = new HemisphereLight(0xd8ecff, 0x5d6b40, 1.15);
  const sun = new DirectionalLight(0xfff0d8, 2.3);
  sun.shadow.camera.left = -FRUSTUM;
  sun.shadow.camera.right = FRUSTUM;
  sun.shadow.camera.top = FRUSTUM;
  sun.shadow.camera.bottom = -FRUSTUM;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 140;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(hemi, sun, sun.target);

  // Light-space basis, used to move the shadow box in whole texels (no shimmering).
  const basis = new Matrix4().lookAt(SUN_OFFSET.clone().normalize(), new Vector3(), new Vector3(0, 1, 0));
  const right = new Vector3().setFromMatrixColumn(basis, 0);
  const up = new Vector3().setFromMatrixColumn(basis, 1);
  const forward = new Vector3().setFromMatrixColumn(basis, 2);
  const focus = new Vector3();
  let texel = 1;

  function setShadowMapSize(size) {
    sun.castShadow = size > 0;
    if (size > 0) {
      sun.shadow.mapSize.set(size, size);
      texel = (FRUSTUM * 2) / size;
    }
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
  }
  setShadowMapSize(shadowMapSize);

  return {
    sun,
    hemi,
    setShadowMapSize,
    /** Centres the shadow box on (x, z), snapped to shadow-map texels. */
    follow(x, z) {
      focus.set(x, 0, z);
      const r = Math.round(focus.dot(right) / texel) * texel;
      const u = Math.round(focus.dot(up) / texel) * texel;
      const f = focus.dot(forward);
      focus.copy(right).multiplyScalar(r).addScaledVector(up, u).addScaledVector(forward, f);
      sun.target.position.copy(focus);
      sun.position.copy(focus).add(SUN_OFFSET);
    },
  };
}
