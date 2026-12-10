/**
 * three.js r163+ requires WebGL2, and the post-processing pipeline depends on it.
 * Probe once before mounting the 3D scene so low-end/blocked GPUs get the static map.
 */
export function supportsWebGL2(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(context);
  } catch {
    return false;
  }
}
