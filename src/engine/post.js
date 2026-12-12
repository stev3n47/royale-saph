// Post-processing: RenderPass -> scene passes (Effekseer) -> tilt-shift (sharp band on the player) ->
// subtle UnrealBloom -> OutputPass. The low tier skips all of it.
import { Vector2 } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

// Separable 9-tap blur whose radius grows with screen-space distance from a focus band.
const TiltShiftShader = {
  name: 'TiltShiftShader',
  uniforms: {
    tDiffuse: { value: null },
    direction: { value: new Vector2(1, 0) },
    texelSize: { value: new Vector2(1 / 1280, 1 / 720) },
    focus: { value: 0.5 },
    band: { value: 0.14 },
    maxRadius: { value: 2.2 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 direction;
    uniform vec2 texelSize;
    uniform float focus;
    uniform float band;
    uniform float maxRadius;
    varying vec2 vUv;
    void main() {
      float away = max(0.0, abs(vUv.y - focus) - band);
      float radius = smoothstep(0.0, 0.4, away) * maxRadius;
      vec2 stepUv = direction * texelSize * radius;
      vec4 sum = texture2D(tDiffuse, vUv) * 0.1633;
      sum += texture2D(tDiffuse, vUv + stepUv * 1.0) * 0.1531;
      sum += texture2D(tDiffuse, vUv - stepUv * 1.0) * 0.1531;
      sum += texture2D(tDiffuse, vUv + stepUv * 2.0) * 0.12245;
      sum += texture2D(tDiffuse, vUv - stepUv * 2.0) * 0.12245;
      sum += texture2D(tDiffuse, vUv + stepUv * 3.0) * 0.0918;
      sum += texture2D(tDiffuse, vUv - stepUv * 3.0) * 0.0918;
      sum += texture2D(tDiffuse, vUv + stepUv * 4.0) * 0.051;
      sum += texture2D(tDiffuse, vUv - stepUv * 4.0) * 0.051;
      gl_FragColor = sum;
    }`,
};

/** `scenePasses` draw over the rendered scene, with its depth, before any blur or bloom. */
export function createPost(renderer, scene, camera, { width, height, pixelRatio }, { scenePasses = [] } = {}) {
  const composer = new EffectComposer(renderer);
  const horizontal = new ShaderPass(TiltShiftShader);
  const vertical = new ShaderPass(TiltShiftShader);
  vertical.uniforms.direction.value.set(0, 1);
  const bloom = new UnrealBloomPass(new Vector2(width, height), 0.22, 0.35, 0.9);
  composer.addPass(new RenderPass(scene, camera));
  for (const pass of scenePasses) composer.addPass(pass);
  composer.addPass(horizontal);
  composer.addPass(vertical);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  function setSize(w, h, ratio) {
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    for (const pass of [horizontal, vertical]) pass.uniforms.texelSize.value.set(1 / (w * ratio), 1 / (h * ratio));
  }
  setSize(width, height, pixelRatio);

  return {
    setSize,
    /** Screen-space height of the sharp band, 0 = bottom, 1 = top. */
    setFocus(y) {
      horizontal.uniforms.focus.value = y;
      vertical.uniforms.focus.value = y;
    },
    render(dt) {
      composer.render(dt);
    },
    dispose() {
      composer.dispose();
      bloom.dispose();
    },
  };
}
