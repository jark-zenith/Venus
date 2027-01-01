// The subway: where the stations are, when trains come and how a ride goes. No drawing here, so it can be tested.
import { type Solid, SolidGrid } from './collision'

/** One loop under the city, in the order the train runs. The database keeps the same list. */
export interface Station { id: string; name: string; x: number; z: number }
export const STATIONS: Station[] = [
  { id: 'tech-house', name: 'Tech House', x: -276, z: 17 }, { id: 'pruden-industries', name: 'Pruden Industries', x: -476, z: -533 }, { id: 'artir-networks', name: 'ATIR Network', x: 264, z: -207 }, { id: 'deon-industries', name: 'Deon Industries', x: 191, z: 1068.8 },
  { id: 'teravex-labs', name: 'Teravex Labs', x: -36, z: 649 }, { id: 'venus-tower', name: 'Venus Tower', x: -621.5, z: 659 }, { id: 'kito-exchange', name: 'Kito Exchange', x: -476, z: 507 }, { id: 'venus-cinema', name: 'Venus Cinema', x: -714.6, z: 398.4 },
]
export const stationOf = (id: string) => STATIONS.find((s) => s.id === id)
export const stationAt = (x: number, z: number, reach = 4.5) => STATIONS.find((s) => Math.hypot(s.x - x, s.z - z) < reach)?.id ?? null
/** Stops from one station to another, the way the train runs. */
export const stopsBetween = (from: string, to: string) => { const a = STATIONS.findIndex((s) => s.id === from), b = STATIONS.findIndex((s) => s.id === to); return (b - a + STATIONS.length) % STATIONS.length }

// Platform plan: x runs along the track, the track is on the +z side, and the train stands at x = 0.
export const HALL = { x: 30, z: 5 }, GATE = -14, TRAIN = { half: 21, near: 5.3, far: 8.3 }, DOORS = [-12, 0, 12], DOOR = 1.8
export const MACHINE = { x: -21, z: -3.4 }, STAIRS = { x: -28, z: 0 }, START = { x: -25, z: 0 }
const AWAY = 7, IN = 5, STAY = 14, OUT = 5, FAR = 150, SLIDE = 0.8
export type Phase = 'away' | 'in' | 'open' | 'out' | 'ride'
export interface Line { phase: Phase; t: number; /** Ride only: seconds in all. */ time: number }
export const newLine = (): Line => ({ phase: 'away', t: 0, time: 0 })
const LENGTH: Record<Phase, number> = { away: AWAY, in: IN, open: STAY, out: OUT, ride: 0 }, NEXT: Record<Phase, Phase> = { away: 'in', in: 'open', open: 'out', out: 'away', ride: 'open' }
/** Moves the line on. With someone aboard the train leaves only on a valid ticket, and waits for them otherwise. Nobody is shut in a doorway. */
export function stepLine(l: Line, dt: number, aboard: boolean, ticket: boolean, inDoor: boolean, stops: number): Line {
  const t = l.t + dt, end = l.phase === 'ride' ? l.time : LENGTH[l.phase]; if (t < end) return { ...l, t }
  if (l.phase === 'open') { if (inDoor || (aboard && !ticket)) return { ...l, t: end }; if (aboard) return { phase: 'ride', t: 0, time: 12 + stops * 3 } }
  return { phase: NEXT[l.phase], t: 0, time: 0 }
}
/** How far the doors are open, 0 to 1. */
export const doorsOpen = (l: Line) => (l.phase !== 'open' ? 0 : Math.min(1, l.t / SLIDE, Math.max(0, (STAY - l.t) / SLIDE)))
/** Where the train is along the platform. */
export function trainX(l: Line): number | null { if (l.phase === 'away') return null; if (l.phase === 'in') { const k = 1 - l.t / IN; return -FAR * k * k } if (l.phase === 'out') { const k = l.t / OUT; return FAR * k * k } return 0 }
const SPEED = 24, SPIN = 5
/** Metres covered on a ride: pulls away, runs, and brakes into the next station. */
export function travelled(l: Line): { done: number; left: number } {
  const T = l.time, t = Math.min(l.t, T), whole = SPEED * (T - SPIN), done = t < SPIN ? (SPEED * t * t) / (2 * SPIN) : t > T - SPIN ? whole - (SPEED * (T - t) ** 2) / (2 * SPIN) : SPEED * (t - SPIN / 2)
  return { done, left: whole - done }
}
/** Seconds until the next train's doors open. */
export const wait = (l: Line) => (l.phase === 'open' ? 0 : l.phase === 'in' ? IN - l.t : l.phase === 'away' ? AWAY - l.t + IN : l.phase === 'out' ? OUT - l.t + AWAY + IN : Math.max(0, l.time - l.t))

const box = (x0: number, x1: number, z0: number, z1: number): Solid => ({ id: '', x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2, pts: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] })
const grids = new Map<string, SolidGrid>()
/** Everything you can bump into. The gates open with a ticket, and always from the platform side. */
export function hallSolids(doors: boolean, gates: boolean): SolidGrid {
  const k = `${doors}${gates}`, had = grids.get(k); if (had) return had
  const { x: X, z: Z } = HALL, out = [box(-X - 0.4, -X, -Z, Z), box(X, X + 0.4, -Z, Z), box(-X, X, -Z - 0.4, -Z), box(-TRAIN.half, TRAIN.half, 7.5, TRAIN.far + 0.3), box(-TRAIN.half - 0.3, -TRAIN.half, Z, TRAIN.far), box(TRAIN.half, TRAIN.half + 0.3, Z, TRAIN.far), box(GATE - 0.2, GATE + 0.2, -Z, -1), box(GATE - 0.2, GATE + 0.2, 1, Z), box(MACHINE.x - 1.2, MACHINE.x + 1.2, -Z, -Z + 0.8)]
  let from = -X; for (const d of DOORS) { out.push(box(from, d - DOOR / 2, Z, Z + 0.4)); from = d + DOOR / 2; if (!doors) out.push(box(d - DOOR / 2, d + DOOR / 2, Z, Z + 0.4)) } out.push(box(from, X, Z, Z + 0.4)); if (!gates) out.push(box(GATE - 0.2, GATE + 0.2, -1, 1))
  const g = new SolidGrid(out, 8); grids.set(k, g); return g
}
export const aboard = (x: number, z: number) => z > HALL.z + 0.45 && Math.abs(x) < TRAIN.half
export const inDoorway = (x: number, z: number) => Math.abs(z - HALL.z - 0.2) < 0.75 && DOORS.some((d) => Math.abs(x - d) < DOOR / 2 + 0.3)
