// One small tiling noise picture, made in code. Red and green hold a normal map, blue the height, alpha the roughness.
import * as THREE from 'three'
import { rng } from './geometry'

export const GRAIN = 256
/** Fractal noise that repeats without a seam, 0 to 1. */
export function tilingNoise(size: number, seed: number, octaves = 5, first = 4): Float32Array {
  const out = new Float32Array(size * size), r = rng(seed); let total = 0
  for (let o = 0, cells = first, amp = 1; o < octaves; o++, cells *= 2, amp *= 0.55) {
    const g = Float32Array.from({ length: cells * cells }, () => r()), s = (v: number) => v * v * (3 - 2 * v); total += amp
    for (let y = 0; y < size; y++) { const v = (y * cells) / size, j = Math.floor(v), b = s(v - j), j0 = j * cells, j1 = ((j + 1) % cells) * cells
      for (let x = 0; x < size; x++) { const u = (x * cells) / size, i = Math.floor(u), a = s(u - i), i1 = (i + 1) % cells; out[y * size + x] += amp * ((g[j0 + i] * (1 - a) + g[j0 + i1] * a) * (1 - b) + (g[j1 + i] * (1 - a) + g[j1 + i1] * a) * b) } }
  }
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < out.length; i++) { out[i] /= total; lo = Math.min(lo, out[i]); hi = Math.max(hi, out[i]) }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo); return out
}
export function grainPixels(): Uint8Array {
  const n = GRAIN, h = tilingNoise(n, 4), rough = tilingNoise(n, 19, 4, 8), px = new Uint8Array(n * n * 4), at = (x: number, y: number) => h[((y + n) % n) * n + ((x + n) % n)]
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * 9, dy = (at(x, y - 1) - at(x, y + 1)) * 9, l = Math.hypot(dx, dy, 1), i = (y * n + x) * 4
    px[i] = 127.5 + (dx / l) * 127.5; px[i + 1] = 127.5 + (dy / l) * 127.5; px[i + 2] = h[y * n + x] * 255; px[i + 3] = rough[y * n + x] * 255
  }
  return px
}
const t = new THREE.DataTexture(grainPixels(), GRAIN, GRAIN, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true
export const grain = { value: t }
