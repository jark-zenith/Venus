// Cars that drive the main roads and people who keep to the pavements. No drawing here, so it can be tested.
import { SolidGrid } from './collision'
import { BAY, BAYS, edgeKey, type Stage } from './stages'
import type { City, Pt, Road } from './types'

export const MAIN_ROAD = 9
/** The city speed limit for every Deon Cub, 40 km/h, and the slower limit when calling at a stage, 20 km/h. In metres a second. */
export const LIMIT = 40 / 3.6, STAGE_LIMIT = 20 / 3.6
export const roadCells = (city: City, pad: number) => new SolidGrid(city.roads.flatMap((q) => q.pts.slice(1).map((b, i) => { const a = q.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l, o = q.w / 2 + pad, e = o; return { id: '', x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, r: l / 2 + q.w + pad, pts: [[a[0] - ux * e - uz * o, a[1] - uz * e + ux * o], [b[0] + ux * e - uz * o, b[1] + uz * e + ux * o], [b[0] + ux * e + uz * o, b[1] + uz * e - ux * o], [a[0] - ux * e + uz * o, a[1] - uz * e - ux * o]] as Pt[] } })))

/** Stretches of pavement with no road, wall or landmark in the way. People walk to the end and turn back. */
export function pavements(city: City, solids: SolidGrid, taken: (x: number, z: number) => boolean = () => false): Pt[][] {
  const out: Pt[][] = [], roads = roadCells(city, 0.25), here = (x: number, z: number) => Math.hypot(x - city.centre[0], z - city.centre[1]) < city.radius
  for (const r of city.roads) if (r.w >= 7) for (const s of [-1, 1]) {
    let run: Pt[] = []; const end = () => { if (run.length > 24) out.push(run); run = [] }
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], l = Math.hypot(bx - ax, bz - az); if (l < 0.2) continue
      const dx = (bx - ax) / l, dz = (bz - az) / l, o = s * (r.w / 2 + 0.95)
      for (let t = 0; t < l; t += 1) { const x = ax + dx * t - dz * o, z = az + dz * t + dx * o, last = run[run.length - 1]; if (last && Math.hypot(x - last[0], z - last[1]) > 2.2) end(); if (!here(x, z) || taken(x, z) || roads.inside(x, z) || solids.inside(x, z) || solids.nearest(x, z, 0.5) || city.landmarks.some((m) => Math.hypot(x - m.x, z - m.z) < m.r)) end(); else run.push([x, z]) }
    }
    end()
  }
  return out
}

interface Node { x: number; z: number; to: { n: number; w: number }[] }
/** The main roads as a network. Streets that run under a building are left out. */
export function mainRoads(city: City, solids: SolidGrid): Node[] {
  const ids = new Map<string, number>(), nodes: Node[] = [], id = (p: Pt) => { const k = `${p[0]},${p[1]}`; let i = ids.get(k); if (i === undefined) { i = nodes.length; ids.set(k, i); nodes.push({ x: p[0], z: p[1], to: [] }) } return i }
  const near = (p: Pt) => Math.hypot(p[0] - city.centre[0], p[1] - city.centre[1]) < city.radius + 150, blocked = (a: Pt, b: Pt) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4) || 1; for (let i = 0; i <= n; i++) if (solids.inside(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)) return true; return false }
  for (const r of city.roads as Road[]) if (r.w >= MAIN_ROAD) for (let i = 1; i < r.pts.length; i++) { const p = r.pts[i - 1], q = r.pts[i]; if (!near(p) || !near(q) || blocked(p, q)) continue; const a = id(p), b = id(q); if (a === b) continue; nodes[a].to.push({ n: b, w: r.w }); nodes[b].to.push({ n: a, w: r.w }) }
  return nodes
}

export interface Car { path: { x: number; z: number; w: number; /** Distance from the start of the path. */ s: number; n: number }[]; at: number; v: number; top: number; x: number; z: number; a: number; /** How far the car still has to turn. */ off: number; /** Metres to the right of its lane, and the angle of that slide. */ side: number; slip: number; /** The stage it is calling at. "at" is where it stops. */ call: null | { stage: Stage; at: number; bay: number; state: 'plan' | 'coming' | 'in' | 'out'; wait: number } }
/** Which Cub stands in which bay. Bay 0 is at the front. */
export interface Rank { on: Map<string, Stage[]>; bays: Map<string, (Car | null)[]> }
export function makeRank(stages: Stage[]): Rank { const on = new Map<string, Stage[]>(); for (const s of stages) on.set(s.key, [...(on.get(s.key) ?? []), s]); return { on, bays: new Map(stages.map((s) => [s.id, Array(BAYS).fill(null)])) } }
const smooth = (k: number) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k) }
/** Where cars must wait: distance back from the junction, and which light they obey. */
export type Lights = (node: { x: number; z: number }, dx: number, dz: number) => { back: number; red: boolean } | null

export function startCars(nodes: Node[], count: number, rnd: () => number): Car[] {
  const from = nodes.flatMap((n, i) => (n.to.length ? [i] : [])); if (!from.length) return []
  return Array.from({ length: count }, () => { const i = from[Math.floor(rnd() * from.length)], c: Car = { path: [{ x: nodes[i].x, z: nodes[i].z, w: nodes[i].to[0].w, s: 0, n: i }], at: 0, v: 0, top: 6.5 + rnd() * 3, x: 0, z: 0, a: 0, off: 0, side: 0, slip: 0, call: null }; extend(c, nodes, rnd); c.at = Math.min(6, c.path[c.path.length - 1].s / 2); place(c, 9); return c })
}
function extend(c: Car, nodes: Node[], rnd: () => number, rank?: Rank) {
  while (c.path[c.path.length - 1].s < c.at + 70) {
    const p = c.path[c.path.length - 1], q = c.path[c.path.length - 2], ways = nodes[p.n].to; let on = ways.filter((t) => !q || t.n !== q.n)
    if (q && on.length > 1) { const l = Math.hypot(p.x - q.x, p.z - q.z) || 1, turn = (t: { n: number }) => { const n = nodes[t.n], k = Math.hypot(n.x - p.x, n.z - p.z) || 1; return ((n.x - p.x) * (p.x - q.x) + (n.z - p.z) * (p.z - q.z)) / (k * l) }; const smooth = on.filter((t) => turn(t) > -0.3); if (smooth.length) on = smooth; if (rnd() < 0.55) on = [on.reduce((a, b) => (turn(b) > turn(a) ? b : a))] }
    const t = on.length ? on[Math.floor(rnd() * on.length)] : ways[0], n = nodes[t.n]; c.path.push({ x: n.x, z: n.z, w: t.w, s: p.s + Math.hypot(n.x - p.x, n.z - p.z), n: t.n })
    if (rank && !c.call) { const s = rank.on.get(edgeKey(p, n))?.[0]; if (s && p.s + s.along > c.at + 40 && rnd() < 0.85) c.call = { stage: s, at: p.s + s.along, bay: 0, state: 'plan', wait: 0 } }
  }
  while (c.path.length > 3 && c.path[2].s < c.at - 12) c.path.shift()
}
function pointOn(c: Car, s: number) { const P = c.path; s = Math.max(P[0].s, Math.min(P[P.length - 1].s, s)); let i = 1; while (i < P.length - 1 && P[i].s < s) i++; const a = P[i - 1], b = P[i], k = (s - a.s) / (b.s - a.s || 1); return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, w: b.w } }
function place(c: Car, turn: number) { // in the right-hand lane, turning gently through corners
  const a = pointOn(c, c.at - 3), b = pointOn(c, c.at + 3), p = pointOn(c, c.at), dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz); if (l > 0.5) { const e = Math.atan2(dx, dz) - c.a; c.off = Math.atan2(Math.sin(e), Math.cos(e)); c.a += Math.max(-turn, Math.min(turn, c.off)) }
  const o = ((a.w + b.w) / 2) * 0.22 + c.side; c.x = p.x - Math.cos(c.a) * o; c.z = p.z + Math.sin(c.a) * o
}
/** One step of calling at a stage: take a bay, slide in, wait for passengers, then pull out when the lane is clear. Returns the room ahead. */
function callAt(c: Car, cars: Car[], rank: Rank, dt: number, rnd: () => number): number {
  const q = c.call!, bays = rank.bays.get(q.stage.id)!, out = q.stage.side - q.stage.w * 0.22
  if (q.state === 'plan') {
    if (q.at - c.at > 42) return 60
    let b = 0; bays.forEach((o, i) => { if (o) b = i + 1 }); if (b >= BAYS || q.at - b * BAY < c.at + 16) { c.call = null; return 60 } // full: carry on
    q.bay = b; q.at -= b * BAY; q.state = 'coming'; bays[b] = c
  }
  if (q.state === 'coming') { const left = q.at - c.at; c.side = out * (1 - smooth((left - 2) / 13)); if (left < 0.7 && c.v < 0.5) { q.state = 'in'; q.wait = 7 + rnd() * 8; c.v = 0 } return left }
  if (q.state === 'in') {
    q.wait -= dt; if (q.wait > 0 || bays.some((o, i) => o && i < q.bay)) return 0 // the front Cub leaves first
    const fx = Math.sin(c.a), fz = Math.cos(c.a), busy = cars.some((o) => { if (o === c) return false; const X = o.x - c.x, Z = o.z - c.z, u = X * fx + Z * fz, l = X * fz - Z * fx; return u > -16 && u < 5 && l > 1.9 && l < q.stage.w && o.v > 0.5 && Math.sin(o.a) * fx + Math.cos(o.a) * fz > 0.4 })
    if (busy && q.wait > -20) return 0; q.state = 'out'; return 60
  }
  const gone = c.at - q.at; c.side = out * (1 - smooth((gone - 1) / 12)); if (gone > 7 && bays[q.bay] === c) bays[q.bay] = null; if (gone > 13.5) { c.side = 0; c.call = null } return 60
}
/** Moves every car: keeps to the speed limit, calls at stages, and slows for the car in front, for anyone in the road and for red lights. */
export function stepCars(cars: Car[], nodes: Node[], dt: number, rnd: () => number, lights: Lights, people: { x: number; z: number }[] = [], rank?: Rank) {
  cars.forEach((c, i) => {
    extend(c, nodes, rnd, rank); let room = 60; const fx = Math.sin(c.a), fz = Math.cos(c.a)
    const see = (x: number, z: number, gap: number) => { const u = (x - c.x) * fx + (z - c.z) * fz, v = Math.abs((x - c.x) * fz - (z - c.z) * fx); if (u > 0.5 && u < 30 && v < 1.9) room = Math.min(room, u - gap) }
    for (let j = 0; j < cars.length; j++) if (j !== i) { const o = cars[j]; if (Math.abs(o.x - c.x) < 30 && Math.abs(o.z - c.z) < 30 && Math.sin(o.a) * fx + Math.cos(o.a) * fz > 0.4) see(o.x, o.z, 6.5) }
    for (const p of people) see(p.x, p.z, 4.5)
    for (let k = 1; k < c.path.length; k++) { const p = c.path[k], q = c.path[k - 1]; if (p.s < c.at) continue; if (p.s > c.at + 45) break; const l = p.s - q.s || 1, g = lights(p, (p.x - q.x) / l, (p.z - q.z) / l); if (g?.red) { const stop = p.s - g.back - 2.2 - c.at; if (stop > -1.5) { room = Math.min(room, stop); break } } }
    const was = c.side; if (rank && c.call) room = Math.min(room, callAt(c, cars, rank, dt, rnd))
    const slow = c.call && c.call.state !== 'plan' ? STAGE_LIMIT : LIMIT, want = room <= 0.2 ? 0 : Math.min(slow, Math.abs(c.off) > 0.35 ? 2.5 : c.top, Math.sqrt(2 * 4 * room)); c.v = want < c.v ? Math.max(want, c.v - 14 * dt) : Math.min(want, c.v + 3.5 * dt); c.at += c.v * dt; if (c.v > 0.05) c.slip = Math.max(-0.5, Math.min(0.5, -Math.atan((c.side - was) / Math.max(1e-3, c.v * dt)))); place(c, 2.4 * dt)
  })
}
