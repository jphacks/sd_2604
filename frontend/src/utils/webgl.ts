/**
 * この端末で WebGL2 が使えるか。地図ライブラリ（maplibre-gl 6）は、WebGL2 がないと地図を作れない（#66）。
 * 確かめるために作った描画の文脈はすぐに手放す（ブラウザが同時に持てる数には上限がある）。
 */
export function supportsWebGL2(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const context = document.createElement('canvas').getContext('webgl2')
    context?.getExtension('WEBGL_lose_context')?.loseContext()
    return context !== null
  } catch {
    return false
  }
}
