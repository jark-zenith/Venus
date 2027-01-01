// The hot air balloon tour: where it takes off, its way between the towers, and how it flies. No drawing here, so it can be tested.
import type { Solid } from './collision'
import type { City, Pt } from './types'

export const PAD = { x: -720, z: 640, r: 7 }, ALTITUDE = 155, BALLOON = { r: 8.5, height: 25 }, TOUR = 'city-tour'
/** Sights in the order the balloon passes them: the cinema, the centre, Tech House, Pruden Industries, ATIR Network, then the east side for Deon Industries and Teravex Labs. */
const SIGHTS: Pt[] = [[PAD.x, PAD.z], [-640, 440], [-420, 120], [-240, 20], [-440, -500], [140, -300], [400, 540], [20, 60], [PAD.x, PAD.z]]
const STEP = 10, AWAY = 24
export interface Tour { pts: Pt[]; length: number }

/** Finds a way round everything taller than the balloon's height, then rounds the corners. The same city always gives the same tour. */
export function planTour(city: City, tall: Solid[]): Tour {
  const x0 = city.centre[0] - 1000, z0 = city.centre[1] - 1000, n = 220, shut = new Uint8Array(n * n), high = tall.filter((s) => (s.h ?? Infinity) > ALTITUDE - 20)
  for (const s of high) { const r = s.r + AWAY; for (let i = Math.max(0, Math.floor((s.x - r - x0) / STEP)); i <= Math.min(n - 1, (s.x + r - x0) / STEP); i++) for (let j = Math.max(0, Math.floor((s.z - r - z0) / STEP)); j <= Math.min(n - 1, (s.z + r - z0) / STEP); j++) if (Math.hypot(x0 + i * STEP - s.x, z0 + j * STEP - s.z) < r) shut[i + j * n] = 1 }
  const cell = ([x, z]: Pt) => { const a = Math.round((x - x0) / STEP), b = Math.round((z - z0) / STEP); for (let r = 0; r < 40; r++) { let best = -1, d = Infinity; for (let i = a - r; i <= a + r; i++) for (let j = b - r; j <= b + r; j++) { if (i < 0 || j < 0 || i >= n || j >= n || shut[i + j * n]) continue; const e = Math.hypot(i - a, j - b); if (e < d) { d = e; best = i + j * n } } if (best >= 0) return best } return a + b * n }
  const pt = (c: number): Pt => [x0 + (c % n) * STEP, z0 + Math.floor(c / n) * STEP], open = (a: Pt, b: Pt) => { const k = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4); for (let i = 0; i <= k; i++) { const x = a[0] + ((b[0] - a[0]) * i) / (k || 1), z = a[1] + ((b[1] - a[1]) * i) / (k || 1); if (shut[Math.round((x - x0) / STEP) + Math.round((z - z0) / STEP) * n]) return false } return true }
  const turns: Pt[] = []; let here = cell(SIGHTS[0])
  for (let leg = 1; leg < SIGHTS.length; leg++) {
    // A breadth-first search outwards from the goal, so every cell knows the way back to it.
    const from = here, goal = cell(SIGHTS[leg]), next = new Int32Array(n * n).fill(-1), list = [goal]; next[goal] = goal
    for (let k = 0; k < list.length && next[from] < 0; k++) { const c = list[k], i = c % n; for (const [d, ok] of [[1, i < n - 1], [-1, i > 0], [n, c < n * (n - 1)], [-n, c >= n]] as const) if (ok && next[c + d] < 0 && !shut[c + d]) { next[c + d] = c; list.push(c + d) } }
    if (next[from] < 0) continue; here = goal // walled in by towers: leave that sight out
    const way: Pt[] = [pt(from)]; for (let c = from; c !== goal;) { c = next[c]; way.push(pt(c)) }
    for (let i = 0; i < way.length - 1;) { turns.push(way[i]); let j = way.length - 1; while (j > i + 1 && !open(way[i], way[j])) j--; i = j }
  }
  turns.push(pt(here))
  const even: Pt[] = []; for (let i = 1; i < turns.length; i++) { const [a, b] = [turns[i - 1], turns[i]], k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5)); for (let q = 0; q < k; q++) even.push([a[0] + ((b[0] - a[0]) * q) / k, a[1] + ((b[1] - a[1]) * q) / k]) }
  even.push(turns[turns.length - 1])
  let pts = even; for (let pass = 0; pass < 2; pass++) pts = pts.map((p, i) => { const r = Math.min(3, i, pts.length - 1 - i); let x = 0, z = 0; for (let k = -r; k <= r; k++) { x += pts[i + k][0]; z += pts[i + k][1] } return r ? [x / (2 * r + 1), z / (2 * r + 1)] : p })
  let length = 0; for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  return { pts, length }
}
/** Where the tour is after so many metres, and the way it is going. Points are about 5 m apart. */
export function tourAt(t: Tour, metres: number): { x: number; z: number; heading: number } {
  const k = Math.max(0, Math.min(0.99999, metres / t.length)) * (t.pts.length - 1), i = Math.floor(k), u = k - i, a = t.pts[i], b = t.pts[i + 1], p = t.pts[Math.max(0, i - 3)], q = t.pts[Math.min(t.pts.length - 1, i + 4)]
  return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, heading: Math.atan2(q[0] - p[0], q[1] - p[1]) }
}

export const CRUISE = 14, RISE = 16
export interface Flight { phase: 'up' | 'fly' | 'down' | 'done'; t: number; /** Metres flown, speed and height. */ s: number; v: number; y: number; hover: boolean }
export const newFlight = (): Flight => ({ phase: 'up', t: 0, s: 0, v: 0, y: 0, hover: false })
const ease = (k: number) => k * k * (3 - 2 * k)
/** One step. "push" runs from -1 (slow to a stop) to 1 (faster). */
export function stepFlight(f: Flight, dt: number, push: number, length: number): Flight {
  const t = f.t + dt
  if (f.phase === 'up') return t >= RISE ? { ...f, phase: 'fly', t: 0, y: ALTITUDE } : { ...f, t, y: ALTITUDE * ease(t / RISE) }
  if (f.phase === 'fly') {
    const left = length - f.s, want = Math.min(f.hover ? 0 : CRUISE * (push < 0 ? 1 + push : 1 + push * 1.2), 2 + left * 0.25), v = f.v + Math.max(-8 * dt, Math.min(4 * dt, want - f.v)), s = f.s + v * dt
    return s >= length - 0.5 ? { ...f, phase: 'down', t: 0, s: length, v: 0 } : { ...f, t, v, s }
  }
  if (f.phase === 'down') return t >= RISE ? { ...f, phase: 'done', t: 0, y: 0 } : { ...f, t, y: ALTITUDE * (1 - ease(t / RISE)) }
  return f
}
/** The zoom is a telescope: scrolled all the way in it shows one street corner, all the way out the whole district. */
export const fovFor = (zoom: number) => 7 * (72 / 7) ** (Math.log(Math.max(2.2, Math.min(40, zoom)) / 2.2) / Math.log(40 / 2.2))
/** Whether this User has paid for a tour that has not finished. Kept on the device, so closing the page does not waste it. */
const KEY = (user: string) => `venus-city-tour-${user}`
export const owed = (user: string) => { try { return localStorage.getItem(KEY(user)) === '1' } catch { return false } }
export const setOwed = (user: string, on: boolean) => { try { if (on) localStorage.setItem(KEY(user), '1'); else localStorage.removeItem(KEY(user)) } catch { /* private window */ } }
