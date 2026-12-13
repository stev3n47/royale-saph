// Post-processing: RenderPass -> scene passes (Effekseer) -> tilt-shift (sharp band on the player) ->
// UnrealBloom -> OutputPass -> colour grade. The game-style look has no tilt-shift, which is the HD-2D
// diorama's, and smooths edges with SMAA instead. The grade is each look's: cool shadows and warm highlights,
// a little more colour and contrast, and a vignette, stronger in the HD-2D diorama, whose bloom is stronger
// too. The low tier skips all of it.
import { Vector2, Vector3 } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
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

// Grades the tone-mapped, display-referred image: split toning by luminance, saturation, an S-curve and a
// vignette.
const GradeShader = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null },
    shadowTint: { value: new Vector3(1, 1, 1) },
    highlightTint: { value: new Vector3(1, 1, 1) },
    saturation: { value: 1 },
    contrast: { value: 1 },
    vignette: { value: 0 },
    aspect: { value: 16 / 9 },
  },
  vertexShader: TiltShiftShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 shadowTint;
    uniform vec3 highlightTint;
    uniform float saturation;
    uniform float contrast;
    uniform float vignette;
    uniform float aspect;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 colour = texel.rgb;
      const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
      float l = dot(colour, luma);
      colour *= mix(shadowTint, highlightTint, smoothstep(0.05, 0.85, l));
      l = dot(colour, luma);
      colour = mix(vec3(l), colour, saturation);
      colour = clamp(colour, 0.0, 1.0);
      colour = mix(colour, colour * colour * (3.0 - 2.0 * colour), contrast);
      vec2 d = (vUv - 0.5) * vec2(aspect, 1.0);
      colour *= 1.0 - smoothstep(0.45, 1.15, length(d)) * vignette;
      gl_FragColor = vec4(colour, texel.a);
    }`,
};

/** Each look's bloom (strength, radius, threshold) and grade. */
export const LOOKS = Object.freeze({
  game: {
    bloom: [0.24, 0.4, 0.88],
    grade: { shadowTint: [0.97, 0.99, 1.05], highlightTint: [1.03, 1.01, 0.96], saturation: 1.05, contrast: 0.22, vignette: 0.2 },
  },
  hd2d: {
    bloom: [0.4, 0.55, 0.8],
    grade: { shadowTint: [0.94, 0.98, 1.07], highlightTint: [1.05, 1.02, 0.93], saturation: 1.02, contrast: 0.26, vignette: 0.36 },
  },
});

/**
 * `scenePasses` draw over the rendered scene, with its depth, before any blur or bloom.
 * `style` is 'hd2d' (tilt-shift) or 'game' (SMAA, no tilt-shift).
 */
export function createPost(renderer, scene, camera, { width, height, pixelRatio }, { scenePasses = [], style = 'hd2d' } = {}) {
  const composer = new EffectComposer(renderer);
  const horizontal = new ShaderPass(TiltShiftShader);
  const vertical = new ShaderPass(TiltShiftShader);
  vertical.uniforms.direction.value.set(0, 1);
  const look = LOOKS[style] ?? LOOKS.hd2d;
  const bloom = new UnrealBloomPass(new Vector2(width, height), ...look.bloom);
  const grade = new ShaderPass(GradeShader);
  for (const [key, value] of Object.entries(look.grade)) {
    if (Array.isArray(value)) grade.uniforms[key].value.set(...value);
    else grade.uniforms[key].value = value;
  }
  composer.addPass(new RenderPass(scene, camera));
  for (const pass of scenePasses) composer.addPass(pass);
  const tiltShift = style !== 'game';
  if (tiltShift) {
    composer.addPass(horizontal);
    composer.addPass(vertical);
  }
  composer.addPass(bloom);
  const smaa = tiltShift ? null : new SMAAPass();
  if (smaa) composer.addPass(smaa);
  composer.addPass(new OutputPass());
  composer.addPass(grade);

  function setSize(w, h, ratio) {
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    for (const pass of [horizontal, vertical]) pass.uniforms.texelSize.value.set(1 / (w * ratio), 1 / (h * ratio));
    smaa?.setSize(w * ratio, h * ratio);
    grade.uniforms.aspect.value = w / Math.max(1, h);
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
      grade.dispose();
      smaa?.dispose();
    },
  };
}
