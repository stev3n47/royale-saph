// GLSL helpers for the island's onBeforeCompile shaders: a hash that stays stable on large inputs, smooth
// value noise, and a 4x4 ordered-dither threshold for the HD-2D look's stepped blends.
export const NOISE_GLSL = /* glsl */ `
float worldHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float worldNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(worldHash(i), worldHash(i + vec2(1.0, 0.0)), f.x), mix(worldHash(i + vec2(0.0, 1.0)), worldHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float bayer2(vec2 a) {
  a = floor(a);
  return fract(dot(a, vec2(0.5, a.y * 0.75)));
}
// 0 to 15/16 over each 4x4 block of whole pixels.
float bayer4(vec2 a) {
  a = mod(floor(a), 4.0);
  return bayer2(0.5 * a) * 0.25 + bayer2(a);
}
`;
