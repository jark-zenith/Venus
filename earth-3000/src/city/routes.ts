// Finds the way a Deon Cub drives between two stops, along the real streets.
import type { SolidGrid } from './collision'
import { LIMIT } from './traffic'
import type { Pt, Road } from './types'

export interface Network { pts: Pt[]; next: [number, number][][]; main: boolean[] }
/** Streets that share a point are joined there. "main" marks the largest connected part. A few mapped streets run under buildings; those count as much longer, so rides avoid them. */
export function buildNetwork(roads: Road[], solids: SolidGrid): Network {
  const ids = new Map<string, number>(), pts: Pt[] = [], next: [number, number][][] = []
  const id = (p: Pt) => { const k = `${p[0]},${p[1]}`; let i = ids.get(k); if (i === undefined) { i = pts.length; ids.set(k, i); pts.push(p); next.push([]) } return i }
  for (const r of roads) for (let i = 1; i < r.pts.length; i++) { const a = id(r.pts[i - 1]), b = id(r.pts[i]), d = Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]); if (a === b) continue; let cost = d; for (let k = 0, m = Math.ceil(d / 4); k <= m; k++) if (solids.inside(pts[a][0] + ((pts[b][0] - pts[a][0]) * k) / m, pts[a][1] + ((pts[b][1] - pts[a][1]) * k) / m)) { cost = d * 5 + 400; break } next[a].push([b, cost]); next[b].push([a, cost]) }
  const seen = new Array(pts.length).fill(false); let best: number[] = []
  for (let s = 0; s < pts.length; s++) if (!seen[s]) { const part = [s]; seen[s] = true; for (let k = 0; k < part.length; k++) for (const [n] of next[part[k]]) if (!seen[n]) { seen[n] = true; part.push(n) } if (part.length > best.length) best = part }
  const main = new Array(pts.length).fill(false); for (const i of best) main[i] = true
  return { pts, next, main }
}
function shortest(net: Network, from: number, to: number): Pt[] {
  const cost = new Map([[from, 0]]), back = new Map<number, number>(), heap: [number, number][] = [[0, from]], done = new Set<number>()
  const swap = (i: number, j: number) => { const t = heap[i]; heap[i] = heap[j]; heap[j] = t }
  while (heap.length) {
    const [d, n] = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; for (let i = 0; ;) { let s = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[s][0]) s = c; if (s === i) break; swap(i, s); i = s } }
    if (n === to) break
    if (done.has(n)) continue; done.add(n)
    for (const [m, l] of net.next[n]) if (d + l < (cost.get(m) ?? Infinity)) { cost.set(m, d + l); back.set(m, n); heap.push([d + l, m]); for (let i = heap.length - 1; i && heap[(i - 1) >> 1][0] > heap[i][0]; i = (i - 1) >> 1) swap(i, (i - 1) >> 1) }
  }
  const out = [net.pts[to]]; for (let n = to; n !== from;) { const p = back.get(n); if (p === undefined) return []; n = p; out.push(net.pts[n]) }
  return out.reverse()
}
export interface Route { pts: Pt[]; at: number[]; length: number }
/** Street route from one stop to another, with rounded corners. Null when no street connects them. */
export function planRide(net: Network, solids: SolidGrid, a: { x: number; z: number }, b: { x: number; z: number }): Route | null {
  const clear = (p: Pt, q: Pt) => { const n = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / 1.5); for (let i = 0; i <= n; i++) { const x = p[0] + ((q[0] - p[0]) * i) / n, z = p[1] + ((q[1] - p[1]) * i) / n; if (solids.inside(x, z) || solids.nearest(x, z, 1)) return false } return true }
  const door = (s: Pt) => { const near = net.pts.flatMap((p, i) => (net.main[i] ? [[Math.hypot(p[0] - s[0], p[1] - s[1]), i]] : [])).sort((p, q) => p[0] - q[0]).slice(0, 60), hit = near.find(([, i]) => clear(s, net.pts[i])); return hit ? { i: hit[1], lead: [s] } : { i: near[0][1], lead: [] as Pt[] } }
  const s = door([a.x, a.z]), e = door([b.x, b.z]), way = shortest(net, s.i, e.i); if (!way.length) return null
  let pts = [...s.lead, ...way, ...e.lead].filter((p, i, l) => !i || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > 0.3); if (pts.length < 2) return null
  for (let k = 0; k < 2; k++) { // cut corners gently, never by more than 5 m
    const out: Pt[] = [pts[0]]; for (let i = 1; i < pts.length - 1; i++) { const p = pts[i]; for (const q of [pts[i - 1], pts[i + 1]]) { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), c = Math.min(l * 0.25, 5) / l; out.push([p[0] + (q[0] - p[0]) * c, p[1] + (q[1] - p[1]) * c]) } } out.push(pts[pts.length - 1]); pts = out
  }
  const at = [0]; for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  return { pts, at, length: at[at.length - 1] }
}
export function pointAt(r: Route, d: number): Pt {
  d = Math.max(0, Math.min(r.length, d)); let lo = 0, hi = r.at.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.at[m] <= d) lo = m; else hi = m }
  const k = (d - r.at[lo]) / (r.at[hi] - r.at[lo] || 1), a = r.pts[lo], b = r.pts[hi]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]
}
/** The Cub's place and heading after d metres, keeping to the right-hand lane. */
export function poseAt(r: Route, d: number) {
  const a = pointAt(r, d - 3), b = pointAt(r, d + 3), p = pointAt(r, d), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, side = Math.min(1.5, d * 0.1, (r.length - d) * 0.1)
  return { x: p[0] - ((b[1] - a[1]) / l) * side, z: p[1] + ((b[0] - a[0]) / l) * side, heading: Math.atan2(b[0] - a[0], b[1] - a[1]) }
}
const GENTLE = 0.14
/** Seconds for a ride. The Cub cruises at the 40 km/h city limit and never goes faster. */
export const rideTime = (length: number) => Math.max(6, length / (LIMIT * (1 - GENTLE)))
/** The Cub's speed in metres a second, t seconds into the ride. */
export const rideSpeed = (length: number, t: number) => { const T = rideTime(length), h = 0.05; return (length * (rideProgress((t + h) / T) - rideProgress((t - h) / T))) / (2 * h) }
/** Share of the way covered at share k of the time: pulls away gently, cruises, slows to a stop. */
export function rideProgress(k: number, a = GENTLE) { k = Math.max(0, Math.min(1, k)); const v = 1 / (2 * a * (1 - a)); return k < a ? k * k * v : k > 1 - a ? 1 - (1 - k) * (1 - k) * v : (k - a / 2) / (1 - a) }
