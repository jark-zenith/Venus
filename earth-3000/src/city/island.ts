// The island: coastline, zones and ground height. Metres; x = east, z = south. City centre is the origin.
import type { Pt } from './types'

export const CITY_RADIUS = 2950
export type Zone = 'city' | 'hills' | 'farmland' | 'harbour' | 'reserve' | 'airport' | 'track'
const SECTORS: [number, Zone][] = [[67, 'hills'], [192, 'farmland'], [231, 'harbour'], [294, 'reserve'], [330, 'airport'], [345, 'track']]

export function zoneAt(x: number, z: number): Zone {
  if (Math.hypot(x, z) < CITY_RADIUS) return 'city'
  let a = (Math.atan2(-z, x) * 180) / Math.PI
  if (a < -15) a += 360
  return SECTORS.find(([end]) => a < end)?.[1] ?? 'hills'
}

export function inPolygon(x: number, z: number, p: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[i], [bx, bz] = p[j]
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside
  }
  return inside
}

export function distToSegment(x: number, z: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz
  const t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz)
}

/** Metres inland from the coast; negative at sea. */
export function inland(x: number, z: number, coast: Pt[]): number {
  let d = Infinity
  for (let i = 0; i < coast.length; i++) d = Math.min(d, distToSegment(x, z, coast[i], coast[(i + 1) % coast.length]))
  return inPolygon(x, z, coast) ? d : -d
}

const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

/** Ground height in metres. The city is level; the Ngong Hills ridge rises to the north and north-east. */
export function groundHeight(x: number, z: number, coast: Pt[]): number {
  const land = inland(x, z, coast)
  if (land < 0) return Math.max(-30, land * 0.12)
  const beach = smooth(0, 90, land)
  const r = Math.hypot(x, z), a = (Math.atan2(-z, x) * 180) / Math.PI
  const mask = smooth(3000, 3900, r) * smooth(-9, 10, a) * (1 - smooth(58, 82, a)) * smooth(40, 700, land)
  if (mask <= 0) return -2 + 2 * beach
  const knuckles = 0.55 + 0.25 * Math.sin(a * 0.19 + r * 0.0011) + 0.2 * Math.sin(x * 0.0043 + z * 0.0027) + 0.08 * Math.sin(x * 0.013) * Math.cos(z * 0.011)
  return -2 + 2 * beach + mask * 480 * Math.max(0.1, knuckles)
}
