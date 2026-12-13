// Shader patches that stack: each adds its own onBeforeCompile step and a part of the program cache key, so a
// material can sway in the wind and fade out of the camera's way at once.

/**
 * Adds `patch(shader, renderer)` to what `material` does before it compiles, after any patch it already has,
 * and `key` to its program cache key. Returns `material`.
 */
export function patchMaterial(material, key, patch) {
  const previous = material.userData.programKey ? material.onBeforeCompile : null;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.(shader, renderer);
    patch(shader, renderer);
  };
  material.userData.programKey = material.userData.programKey ? `${material.userData.programKey}|${key}` : key;
  material.customProgramCacheKey = () => material.userData.programKey;
  return material;
}
