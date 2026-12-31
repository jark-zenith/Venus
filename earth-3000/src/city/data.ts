import type { City, Pt } from './types'

const pairs = (p: number[]): Pt[] => { const o: Pt[] = []; for (let i = 0; i < p.length; i += 2) o.push([p[i], p[i + 1]]); return o }

export function parseCity(d: any): City {
  const landmarks = d.landmarks.map((l: any) => ({ id: l.i, x: l.x, z: l.z, r: l.r }))
  // The district, plus the grounds of any landmark that reaches past its edge.
  const areas = [{ x: d.centre[0], z: d.centre[1], r: d.radius }, ...landmarks.filter((l: any) => Math.hypot(l.x - d.centre[0], l.z - d.centre[1]) + l.r > d.radius).map((l: any) => ({ x: l.x, z: l.z, r: l.r + 13 }))]
  return {
    areas, attribution: d.attribution, centre: d.centre, radius: d.radius, coast: d.coast,
    landmarks,
    parks: d.parks.map(pairs),
    roads: d.roads.map((r: any, i: number) => ({ id: `r${i}`, pts: pairs(r.p), w: r.w, kind: r.k })),
    buildings: d.buildings.map((b: any) => {
      const pts = pairs(b.p), x = pts.reduce((s, p) => s + p[0], 0) / pts.length, z = pts.reduce((s, p) => s + p[1], 0) / pts.length
      return { id: b.i, pts, h: b.h, x, z, r: Math.max(...pts.map((p) => Math.hypot(p[0] - x, p[1] - z))), central: !!b.c, style: b.s }
    }),
  }
}

let pending: Promise<City> | undefined
export function loadCity(): Promise<City> {
  pending ??= fetch('/city/district.json').then((r) => { if (!r.ok) throw new Error(`City data returned ${r.status}`); return r.json() }).then(parseCity)
  pending.catch(() => { pending = undefined })
  return pending
}
