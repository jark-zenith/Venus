// Where billboards and posters stand. No drawing here, so it can be tested.
import type { SolidGrid } from './collision'
import { roadCells } from './traffic'
import type { City, Pt } from './types'

export interface Board { x: number; z: number; /** The way the front looks. */ a: number; big: boolean }
/** Large boards on wide roads and the expressway, small posters on the other main roads. They stand beside the road, clear of buildings and every other road. */
export function findBoards(city: City, solids: SolidGrid, busy: (x: number, z: number) => boolean): Board[] {
  const out: Board[] = [], roads = roadCells(city, 1.5), seen = (x: number, z: number, r: number) => out.some((b) => Math.hypot(b.x - x, b.z - z) < r)
  const place = (big: boolean, most: number, apart: number, fits: (w: number, kind: string) => boolean) => {
    let n = 0
    for (const r of [...city.roads].sort((p, q) => q.w - p.w)) {
      if (!fits(r.w, r.kind)) continue; let left = 30
      for (let i = 1; i < r.pts.length && n < most; i++) {
        const [a, b] = [r.pts[i - 1], r.pts[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!l) continue; const dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l
        for (let s = left; s < l; s += 20) for (const side of [1, -1]) {
          const half = big ? 5.5 : 1.8, off = r.w / 2 + half + 1.7, x = a[0] + dx * s - dz * side * off, z = a[1] + dz * s + dx * side * off; if (n >= most || seen(x, z, apart)) continue
          if (Math.hypot(x - city.centre[0], z - city.centre[1]) > city.radius - 30 || city.landmarks.some((m) => Math.hypot(x - m.x, z - m.z) < m.r + 8)) continue
          // The board stands across the road's direction, so drivers see it.
          const ends: Pt[] = [-1, -0.5, 0, 0.5, 1].map((k) => [x - dz * k * half, z + dx * k * half]); if (ends.some(([p, q]) => roads.inside(p, q) || solids.inside(p, q) || solids.nearest(p, q, 1)) || busy(x, z)) continue
          out.push({ x, z, a: Math.atan2(-dx * side, -dz * side), big }); n++
        }
        left = Math.max(0, left - l)
      }
    }
  }
  place(true, 22, 170, (w, k) => w >= 11 || /motorway|trunk/.test(k)); place(false, 28, 90, (w) => w >= 7); return out
}
