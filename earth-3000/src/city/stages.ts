// Deon Cub stages: lay-bys on the main roads where Cubs pull in, wait and swap passengers. No drawing here, so it can be tested.
import { streetName, streetNumber } from '../scene/streets'
import type { SolidGrid } from './collision'
import { MAIN_ROAD, roadCells } from './traffic'
import type { City, Pt } from './types'

export const BAYS = 3, BAY = 6.6, DEEP = 3
export interface Stage { id: string; name: string; /** Middle of the lay-by. */ x: number; z: number; /** Direction of the traffic beside it, and its heading. */ dx: number; dz: number; a: number; /** Road width, and how far the bays are from the middle of the road. */ w: number; side: number
  /** Where Cubs reach the front bay: the piece of road, and metres along it. */ key: string; along: number; /** Where passengers wait. */ wait: Pt }
export const edgeKey = (a: { x: number; z: number }, b: { x: number; z: number }) => `${a.x},${a.z}>${b.x},${b.z}`

/** Finds straight, open kerbs for the stages, well apart. The same city always gives the same stages. */
export function findStages(city: City, solids: SolidGrid, apart = 240, most = 14): Stage[] {
  const all: Stage[] = [], others = roadCells(city, 0), half = (BAYS * BAY) / 2 + 5
  const open = (x: number, z: number, pad: number) => !solids.inside(x, z) && !solids.nearest(x, z, pad) && !city.landmarks.some((l) => Math.hypot(x - l.x, z - l.z) < l.r + 3)
  for (const r of city.roads) {
    if (r.w < MAIN_ROAD) continue; const at = [0]; for (let i = 1; i < r.pts.length; i++) at.push(at[i - 1] + Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]))
    const point = (s: number): { p: Pt; i: number } => { let i = 1; while (i < r.pts.length - 1 && at[i] < s) i++; const k = (s - at[i - 1]) / (at[i] - at[i - 1] || 1), a = r.pts[i - 1], b = r.pts[i]; return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], i } }
    for (let s = half + 18; s < at[at.length - 1] - half - 18; s += 9) {
      const [mx, mz] = point(s).p; if (Math.hypot(mx - city.centre[0], mz - city.centre[1]) > city.radius - 20) continue
      const a = point(s - half).p, b = point(s + half).p, l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < half * 2 - 0.05) continue // the kerb must be straight
      for (const way of [1, -1]) {
        const dx = (way * (b[0] - a[0])) / l, dz = (way * (b[1] - a[1])) / l, side = r.w / 2 + DEEP / 2, put = (u: number, o: number): Pt => [mx + dx * u - dz * o, mz + dz * u + dx * o]
        let fits = true; for (let u = -half; u <= half && fits; u += 2) for (const o of [r.w / 2 + 0.5, side, r.w / 2 + DEEP + 1, r.w / 2 + DEEP + 2.6]) { const [x, z] = put(u, o); if (others.inside(x, z) || !open(x, z, 0.5)) { fits = false; break } }
        if (!fits) continue
        const f = point(s + way * BAY), p0 = r.pts[f.i - 1], p1 = r.pts[f.i], [from, to] = way > 0 ? [p0, p1] : [p1, p0], [x, z] = put(0, side), own = streetNumber(mx, mz, dx, dz, city.centre), cross = streetNumber(mx, mz, -dz, dx, city.centre), id = `stage-${own}-${cross}`
        all.push({ id, name: `${streetName(own)} and ${streetName(cross)}`, x, z, dx, dz, a: Math.atan2(dx, dz), w: r.w, side, key: `${from[0]},${from[1]}>${to[0]},${to[1]}`, along: Math.hypot(f.p[0] - from[0], f.p[1] - from[1]), wait: put(0, r.w / 2 + DEEP + 1.6) }); break
      }
    }
  }
  // Start beside Venus Tower, where players arrive, then keep adding the kerb farthest from every stage so far.
  const home = city.landmarks.find((l) => l.id === 'venus-tower') ?? { x: city.centre[0], z: city.centre[1] }, far = all.map((q) => Math.hypot(q.x - home.x, q.z - home.z)), out: Stage[] = []
  for (let k = far.indexOf(Math.min(...far)), d = far.map(() => Infinity); k >= 0 && out.length < most;) {
    const s = all[k]; out.push(s); all.forEach((q, i) => { d[i] = Math.min(d[i], q.id === s.id ? 0 : Math.hypot(q.x - s.x, q.z - s.z)) }); const top = Math.max(...d); k = top >= apart ? d.indexOf(top) : -1
  }
  return out
}
/** True on a lay-by or its waiting area, so nothing else is placed there. */
export const onStage = (stages: Stage[], x: number, z: number, pad = 0) => stages.some((s) => { const X = x - s.x, Z = z - s.z, u = X * s.dx + Z * s.dz, o = -X * s.dz + Z * s.dx; return Math.abs(u) < (BAYS * BAY) / 2 + 6 + pad && o > -DEEP / 2 - 0.3 - pad && o < DEEP / 2 + 3.4 + pad })
