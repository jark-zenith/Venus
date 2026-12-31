import { inPolygon } from './island'
import type { Pt } from './types'

export interface Solid { id: string; pts: Pt[]; x: number; z: number; r: number; h?: number }
const CELL = 50

/** Grid lookup so each step only tests the few buildings nearby. */
export class SolidGrid {
  private cells = new Map<string, Solid[]>()
  constructor(solids: Solid[], private cell = CELL) {
    for (const s of solids)
      for (let i = Math.floor((s.x - s.r) / this.cell); i <= Math.floor((s.x + s.r) / this.cell); i++)
        for (let j = Math.floor((s.z - s.r) / this.cell); j <= Math.floor((s.z + s.r) / this.cell); j++) {
          const k = `${i},${j}`, c = this.cells.get(k)
          if (c) c.push(s); else this.cells.set(k, [s])
        }
  }
  near(x: number, z: number, range: number): Solid[] {
    const out = new Set<Solid>()
    for (let i = Math.floor((x - range) / this.cell); i <= Math.floor((x + range) / this.cell); i++)
      for (let j = Math.floor((z - range) / this.cell); j <= Math.floor((z + range) / this.cell); j++)
        for (const s of this.cells.get(`${i},${j}`) ?? []) out.add(s)
    return [...out]
  }
  /** True inside any building; give a height to ignore buildings lower than that. */
  inside(x: number, z: number, y = 0): boolean { return this.near(x, z, 0.1).some((s) => (s.h ?? Infinity) > y && inPolygon(x, z, s.pts)) }

  /** Pushes a circle out of any wall it touches, so the player slides along buildings. */
  resolve(x: number, z: number, radius: number): Pt {
    for (let pass = 0; pass < 4; pass++) {
      let moved = false
      for (const s of this.near(x, z, radius)) {
        const e = closestEdge(x, z, s.pts), within = inPolygon(x, z, s.pts)
        if (!within && e.d >= radius) continue
        let nx = x - e.x, nz = z - e.z
        if (e.d < 1e-6) { nx = e.nx; nz = e.nz } else { const k = (within ? -1 : 1) / e.d; nx *= k; nz *= k }
        x = e.x + nx * (radius + 1e-3); z = e.z + nz * (radius + 1e-3); moved = true
      }
      if (!moved) break
    }
    return [x, z]
  }
  /** Nearest building whose wall is within range. */
  nearest(x: number, z: number, range: number): { solid: Solid; d: number } | null {
    let best: { solid: Solid; d: number } | null = null
    for (const s of this.near(x, z, range)) { const d = closestEdge(x, z, s.pts).d; if (d <= range && (!best || d < best.d)) best = { solid: s, d } }
    return best
  }
}

function closestEdge(px: number, pz: number, pts: Pt[]) {
  let best = { d: Infinity, x: 0, z: 0, nx: 0, nz: 1 }
  const c = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length] as Pt, [0, 0] as Pt)
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz || 1
    const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l)), x = a[0] + t * dx, z = a[1] + t * dz, d = Math.hypot(px - x, pz - z)
    if (d < best.d) { let nx = -dz / Math.sqrt(l), nz = dx / Math.sqrt(l); if (nx * (x - c[0]) + nz * (z - c[1]) < 0) { nx = -nx; nz = -nz } best = { d, x, z, nx, nz } }
  }
  return best
}

export const circleSolid = (id: string, x: number, z: number, r: number, n = 20): Solid =>
  ({ id, x, z, r, pts: Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * Math.PI * 2), z + r * Math.sin((i / n) * Math.PI * 2)] as Pt) })
