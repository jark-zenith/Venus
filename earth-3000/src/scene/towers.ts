// New York style skyscrapers: stepped stone towers, glass slabs, pencil towers, slanted crowns and brick blocks. All original.
import * as THREE from 'three'
import type { Building } from '../city/types'
import { type Mesher, rng, seedOf } from './geometry'

const C = (s: string) => new THREE.Color(s)
const STONE = ['#d9cdb4', '#cfc3ab', '#c4b8a4', '#e0d8c6', '#b8aea0'].map(C), BRICK = ['#8c4b38', '#9d6046', '#7a4436', '#a97a5a', '#6e4a40'].map(C), GLASS = ['#5f8296', '#486b82', '#7497a4', '#3f5d70', '#8aa4a8'].map(C)
const dark = C('#33383d'), metal = C('#c9d0d4'), roofing = C('#77736c'), wood = C('#6b4a33'), gold = C('#c9a45a')
/** The wall shader picks window shapes from the seed: 'full' is curtain wall, 'punched' single windows, 'bands' long strips. */
const seed = (s: number, look: 'full' | 'punched' | 'bands') => (Math.floor(s * 6) + { full: 0.02 + s * 0.16, punched: 0.24 + s * 0.34, bands: 0.66 + s * 0.3 }[look]) / 7.31

export function skyscraper(m: Mesher, b: Building) {
  const s = seedOf(b.id), r = rng(Math.floor(s * 1e9)), [p, q, o] = b.pts, w = Math.hypot(q[0] - p[0], q[1] - p[1]), d = Math.hypot(o[0] - q[0], o[1] - q[1]), rot = Math.atan2(q[1] - p[1], q[0] - p[0]), k = Math.cos(rot), n = Math.sin(rot), H = b.h
  const at = (a: number, c: number) => [b.x + a * k - c * n, b.z + a * n + c * k] as const
  const box = (a: number, y: number, c: number, bw: number, bh: number, bd: number, col: THREE.Color, sd = -1) => { const [x, z] = at(a, c); m.box(x, y, z, bw, bh, bd, col, rot, sd) }
  const pick = (l: THREE.Color[]) => l[Math.floor(r() * l.length)]
  /** Vertical ribs on all four faces, which give stone towers their upright lines. */
  const ribs = (y: number, h: number, bw: number, bd: number, step: number, col: THREE.Color, size = 0.7) => {
    for (const [len, off, turn] of [[bw, bd, 0], [bd, bw, 1]] as const) { const c = Math.max(2, Math.round(len / step)); for (let i = 0; i <= c; i++) for (const e of [-1, 1]) { const u = -len / 2 + (len * i) / c, v = (e * off) / 2; box(turn ? v : u, y, turn ? u : v, size, h, size, col) } }
  }
  const tank = (a: number, c: number, y: number) => { const [x, z] = at(a, c); for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(a + i * 1.2, y, c + j * 1.2, 0.25, 2.6, 0.25, dark); m.loft(x, z, [{ y: y + 2.6, r: 2 }, { y: y + 6.2, r: 2 }], 10, wood, wood); m.loft(x, z, [{ y: y + 6.2, r: 2.2 }, { y: y + 8, r: 0.05 }], 10, dark, dark) }
  const entrance = (col: THREE.Color) => { for (const e of [-1, 1]) { box(0, 4.4, (e * d) / 2, 8, 0.45, 3.4, col); box(0, 0, (e * d) / 2, 5, 4.4, 0.5, C('#f0d9a4')) } }

  if (b.style === 0) { // stepped stone tower with a crown and mast
    const wall = pick(STONE), rib = wall.clone().multiplyScalar(1.08), sd = seed(s, 'punched'), steps = [[1, 0, 0.16], [0.86, 0.16, 0.36], [0.7, 0.36, 0.74], [0.54, 0.74, 0.87], [0.38, 0.87, 0.94]]
    for (const [size, lo, hi] of steps) { const y = H * lo, h = H * (hi - lo); box(0, y, 0, w * size, h, d * size, wall, sd); ribs(y, h + 1.4, w * size, d * size, 5.2, rib); box(0, y + h, 0, w * size + 0.6, 1, d * size + 0.6, rib) }
    const [x, z] = at(0, 0), top = Math.min(w, d) * 0.2, cap = r() < 0.5 ? gold : metal
    m.loft(x, z, [{ y: H * 0.94, r: top, twist: rot + Math.PI / 4 }, { y: H * 0.97, r: top * 0.72, twist: rot + Math.PI / 4 }, { y: H, r: top * 0.3, twist: rot + Math.PI / 4 }], 4, cap, cap); m.loft(x, z, [{ y: H, r: 0.7 }, { y: H * 1.12, r: 0.08 }], 6, metal, metal); entrance(gold)
  } else if (b.style === 1) { // glass slab on a podium
    const wall = pick(GLASS), sd = seed(s, 'full'), a = r() < 0.5 ? 0.86 : 0.74
    box(0, 0, 0, w, 14, d, wall, seed(s, 'bands')); box(0, 14, 0, w + 0.5, 0.8, d + 0.5, metal); box(0, 14.8, 0, w * a, H - 22, d * 0.82, wall, sd); ribs(14.8, H - 20, w * a, d * 0.82, 6.4, metal, 0.35)
    for (let y = 60; y < H - 30; y += 62) box(0, y, 0, w * a + 0.3, 3.2, d * 0.82 + 0.3, dark)
    box(0, H - 7.2, 0, w * a * 0.8, 7.2, d * 0.62, dark); entrance(metal)
  } else if (b.style === 2) { // pencil tower with open wind floors
    const wall = pick([C('#e4e2dc'), C('#cfd3d4'), C('#8d8f8e')]), sd = seed(s, 'punched'), a = 0.72, part = (H - 10) / 5
    box(0, 0, 0, w, 10, d, wall, seed(s, 'bands')); for (let i = 0; i < 5; i++) { const y = 10 + i * part; box(0, y, 0, w * a, part - 5, d * a, wall, sd); box(0, y + part - 5, 0, w * a * 0.6, 5, d * a * 0.6, dark); for (const e of [-1, 1]) for (const f of [-1, 1]) box((e * w * a) / 2.15, y + part - 5, (f * d * a) / 2.15, 1.2, 5, 1.2, wall) }
    box(0, H, 0, w * a, 1.2, d * a, wall); entrance(dark)
  } else if (b.style === 3) { // glass tower that narrows, with a slanted crown
    const wall = pick(GLASS), sd = seed(s, 'full'), lean = r() < 0.5 ? 1 : -1, ring = (y: number, f: number, cut = 0) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const [x, z] = at((i * w * f) / 2, (j * d * f) / 2); return [x, y - (i * lean > 0 ? cut : 0), z] })
    box(0, 0, 0, w, 8, d, wall, seed(s, 'bands')); m.skin([ring(8, 0.9), ring(H * 0.55, 0.84), ring(H, 0.66, H * 0.13)], wall, metal, sd)
    const [x, z] = at((-lean * w) / 4, 0); m.loft(x, z, [{ y: H * 0.95, r: 0.5 }, { y: H * 1.08, r: 0.08 }], 6, metal, metal); entrance(metal)
  } else { // brick block with setbacks, cornices and water tanks
    const wall = pick(BRICK), trim = pick(STONE), sd = seed(s, 'punched')
    box(0, 0, 0, w, 7, d, trim, sd); for (const [size, lo, hi] of [[0.98, 7, H * 0.62], [0.8, H * 0.62, H * 0.84], [0.58, H * 0.84, H]]) { box(0, lo, 0, w * size, hi - lo, d * size, wall, sd); box(0, hi - 0.2, 0, w * size + 1.1, 0.9, d * size + 1.1, trim) }
    box(-w * 0.12, H, 0, 5, 3, 4, roofing); tank(w * 0.17, 0, H + 0.6); tank(-w * 0.33, d * 0.33, H * 0.84 + 0.6); entrance(C(['#1f5b47', '#7c2230', '#24406b'][Math.floor(r() * 3)]))
  }
}
