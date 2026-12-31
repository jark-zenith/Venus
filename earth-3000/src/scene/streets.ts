// Street markings, crossings, traffic lights and street name signs for the central district.
import * as THREE from 'three'
import type { SolidGrid } from '../city/collision'
import type { City, Pt, Road } from '../city/types'
import { painted, type Mesher } from './geometry'
import { paint } from './materials'

const C = (s: string) => new THREE.Color(s), WHITE = C('#f1eee4'), YELLOW = C('#e8b325')
interface Arm { road: Road; dx: number; dz: number }
export interface Junction { x: number; z: number; arms: Arm[]; big: boolean; r: number }

/** Places where streets meet. "big" ones, between main streets, get crossings and lights. */
export function junctions(roads: Road[], near: (x: number, z: number) => boolean): Junction[] {
  const at = new Map<string, Junction>()
  for (const road of roads) road.pts.forEach((p, i) => {
    if (!near(p[0], p[1])) return
    const k = `${p[0]},${p[1]}`, j = at.get(k) ?? { x: p[0], z: p[1], arms: [], big: false, r: 0 }; at.set(k, j)
    for (const way of [-1, 1]) { let n = i + way; if (!road.pts[n]) continue; while (road.pts[n + way] && Math.hypot(road.pts[n][0] - p[0], road.pts[n][1] - p[1]) < 8) n += way; const q = road.pts[n], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > 0.5) j.arms.push({ road, dx: (q[0] - p[0]) / l, dz: (q[1] - p[1]) / l }) }
  })
  const out = [...at.values()].filter((j) => j.arms.length > 2)
  for (const j of out) { const main = j.arms.filter((a) => a.road.w >= 7); j.big = main.length > 2; j.r = Math.max(...j.arms.map((a) => a.road.w)) / 2 }
  return out
}
const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
const GRID = 1.1 // the main avenues run at this angle
/** Numbered names, New York style: avenues one way, streets across them. Returns 0-19 for avenues and 20-63 for streets. */
export function streetNumber(x: number, z: number, dx: number, dz: number, centre: Pt): number {
  const along = Math.abs(dx * Math.cos(GRID) + dz * Math.sin(GRID)) > Math.SQRT1_2, u = -(x - centre[0]) * Math.sin(GRID) + (z - centre[1]) * Math.cos(GRID), v = (x - centre[0]) * Math.cos(GRID) + (z - centre[1]) * Math.sin(GRID)
  const clamp = (n: number, top: number) => Math.max(0, Math.min(top, n)); return along ? clamp(Math.round((u + 1000) / 125), 19) : 20 + clamp(Math.round((v + 1000) / 48), 43)
}
export const streetName = (n: number) => (n < 20 ? `${nth(n + 1)} Avenue` : `${nth(n - 19)} Street`)

export interface Crossing { j: Junction; a: Arm; /** Distance from the middle of the junction to the zebra, and to the line where cars stop. */ zebra: number; stop: number; /** Which set of lights this street obeys. */ phase: number; names: [number, number] }
const known = new WeakMap<City, Crossing[]>()
/** Every approach to a main junction that has a zebra crossing, a stop line and a light. */
export function crossings(city: City): Crossing[] {
  const old = known.get(city); if (old) return old
  const out: Crossing[] = [], near = (x: number, z: number) => Math.hypot(x - city.centre[0], z - city.centre[1]) < city.radius + 60
  for (const j of junctions(city.roads, near)) if (j.big) for (const a of j.arms) {
    if (a.road.w < 7) continue
    const cross = j.arms.filter((b) => Math.abs(b.dx * a.dz - b.dz * a.dx) > 0.35); if (!cross.length) continue
    const D = Math.max(...cross.map((b) => b.road.w / 2 / Math.abs(b.dx * a.dz - b.dz * a.dx))) + 3; if (D > 30 || covered(city, j.x + a.dx * D, j.z + a.dz * D, a.road)) continue
    const own = streetNumber(j.x, j.z, a.dx, a.dz, city.centre), c = cross[0]; out.push({ j, a, zebra: D, stop: D + 2.7, phase: own < 20 ? 0 : 1, names: [own, streetNumber(j.x, j.z, c.dx, c.dz, city.centre)] })
  }
  known.set(city, out); return out
}
const covered = (city: City, x: number, z: number, own: Road) => city.roads.some((q) => q !== own && q.w >= 7 && q.pts.some((b, i) => { if (!i) return false; const a = q.pts[i - 1], ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1))); return Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t) < q.w / 2 }))
/** 0 green, 1 amber, 2 red. Avenues and cross streets take turns. */
export const lightAt = (phase: number, t: number) => { const s = (((t + phase * 12) % 24) + 24) % 24; return s < 10 ? 0 : s < 12 ? 1 : 2 }

export function addStreets(root: THREE.Group, m: Mesher, city: City, solids: SolidGrid) {
  const near = (x: number, z: number) => Math.hypot(x - city.centre[0], z - city.centre[1]) < city.radius + 60, all = junctions(city.roads, near), Y = 0.05
  const cells = new Map<string, Junction[]>(); for (const j of all) { const k = `${Math.floor(j.x / 60)},${Math.floor(j.z / 60)}`; cells.set(k, [...(cells.get(k) ?? []), j]) }
  const close = (x: number, z: number, own: Road) => { const i = Math.floor(x / 60), j = Math.floor(z / 60); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const q of cells.get(`${a},${b}`) ?? []) { const o = q.arms.reduce((s, t) => (t.road === own ? s : Math.max(s, t.road.w / 2)), 0); if (Math.hypot(q.x - x, q.z - z) < o + (q.big && own.w >= 7 ? 7.5 : 1.2)) return true } return false }
  // Lines along the street: yellow in the middle, white lane dashes, white edges. All stop short of a junction.
  for (const r of city.roads) {
    if (r.w < 7) continue
    let run = 0
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], l = Math.hypot(bx - ax, bz - az); if (l < 0.2) continue
      const dx = (bx - ax) / l, dz = (bz - az) / l, n = Math.max(1, Math.round(l / 4))
      for (let k = 0; k < n; k++) {
        const a = (l * k) / n, b = (l * (k + 1)) / n, x = ax + dx * (a + b) / 2, z = az + dz * (a + b) / 2, dash = run++ % 2 === 0; if (!near(x, z) || close(x, z, r)) continue
        const line = (o: number, w: number, c: THREE.Color, part = 1) => m.ribbon([[ax + dx * a - dz * o, az + dz * a + dx * o], [ax + dx * (a + (b - a) * part) - dz * o, az + dz * (a + (b - a) * part) + dx * o]], w, Y, c)
        if (r.w >= 11) { line(-0.17, 0.14, YELLOW); line(0.17, 0.14, YELLOW) } else if (dash) line(0, 0.16, YELLOW, 0.8)
        for (const e of [-1, 1]) { line(e * (r.w / 2 - 0.4), 0.14, WHITE); if (dash) for (let o = 3.4; o < r.w / 2 - 2.4; o += 3.4) line(e * o, 0.14, WHITE, 0.75) }
      }
    }
  }
  const poles: { x: number; z: number; dx: number; dz: number; phase: number; names: [number, number] }[] = []
  const quad = (x: number, z: number, dx: number, dz: number, l: number, w: number) => m.ribbon([[x - dx * l / 2, z - dz * l / 2], [x + dx * l / 2, z + dz * l / 2]], w, Y, WHITE)
  for (const { j, a, zebra: D, stop, phase, names } of crossings(city)) {
    const w = a.road.w, x = j.x + a.dx * D, z = j.z + a.dz * D, sx = -a.dz, sz = a.dx
    for (let o = -w / 2 + 0.7; o <= w / 2 - 0.6; o += 1.15) quad(x + sx * o, z + sz * o, a.dx, a.dz, 3.2, 0.6) // zebra crossing
    // Traffic keeps right, so cars coming towards the junction are on this side of the street.
    const tx = -a.dx, tz = -a.dz, rx = -tz, rz = tx, half = w / 4
    quad(j.x + a.dx * stop + rx * half, j.z + a.dz * stop + rz * half, rx, rz, w / 2 - 0.8, 0.45)
    if (w >= 9) { const cx = j.x + a.dx * (D + 11) + rx * half, cz = j.z + a.dz * (D + 11) + rz * half; if (!covered(city, cx, cz, a.road)) { quad(cx - tx * 0.6, cz - tz * 0.6, tx, tz, 2.4, 0.22); m.flat([[cx + tx * 1.8, cz + tz * 1.8], [cx + tx * 0.5 + rx * 0.6, cz + tz * 0.5 + rz * 0.6], [cx + tx * 0.5 - rx * 0.6, cz + tz * 0.5 - rz * 0.6]], Y, WHITE) } }
    const px = j.x + a.dx * (stop + 0.4) + rx * (w / 2 + 1.1), pz = j.z + a.dz * (stop + 0.4) + rz * (w / 2 + 1.1)
    if (solids.inside(px, pz) || covered(city, px, pz, a.road)) continue
    poles.push({ x: px, z: pz, dx: a.dx, dz: a.dz, phase, names })
  }
  if (!poles.length) return
  addLights(root, poles); addSigns(root, poles)
}
type Pole = { x: number; z: number; dx: number; dz: number; phase: number; names: [number, number] }
/** Pole-local frame: +z faces the cars that must stop, and the arm reaches over the street towards +x. */
const place = (p: Pole) => new THREE.Matrix4().makeRotationY(Math.atan2(p.dx, p.dz)).setPosition(p.x, 0, p.z)

const bulbs = [0, 1].map(() => ['#ff3b2f', '#ffb52e', '#2fe07a'].map((c) => ({ on: C(c), off: C(c).multiplyScalar(0.12), m: new THREE.MeshBasicMaterial({ color: c }) })))
/** Call once a frame. */
export function tickLights(t: number) { for (const p of [0, 1]) { const lit = 2 - lightAt(p, t); bulbs[p].forEach((b, i) => b.m.color.copy(i === lit ? b.on : b.off)) } }

function addLights(root: THREE.Group, poles: Pole[]) {
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => { g.translate(x, y, z); return g }
  const frame = painted([[at(new THREE.CylinderGeometry(0.11, 0.16, 6.2, 8), 0, 3.1, 0), '#2f3a35'], [at(new THREE.BoxGeometry(4.6, 0.14, 0.14), 2.3, 6.1, 0), '#2f3a35'], [at(new THREE.BoxGeometry(0.46, 1.4, 0.34), 4.2, 5.7, 0), '#e0a91f'], [at(new THREE.BoxGeometry(0.4, 1.2, 0.3), 0, 3.1, 0.22), '#e0a91f'], [at(new THREE.CylinderGeometry(0.3, 0.34, 0.5, 8), 0, 0.25, 0), '#2f3a35']])
  const far = (o: THREE.InstancedMesh, l: Pole[]) => { l.forEach((p, i) => o.setMatrixAt(i, place(p))); o.computeBoundingSphere(); root.add(o) }
  far(new THREE.InstancedMesh(frame, paint, poles.length), poles)
  for (const phase of [0, 1]) { const l = poles.filter((p) => p.phase === phase); if (l.length) for (let i = 0; i < 3; i++) { const g = painted([[at(new THREE.CircleGeometry(0.16, 10), 4.2, 6.14 - i * 0.44, 0.18), '#fff'], [at(new THREE.CircleGeometry(0.13, 10), 0, 3.5 - i * 0.38, 0.38), '#fff']]); far(new THREE.InstancedMesh(g, bulbs[phase][i].m, l.length), l) } }
}
function addSigns(root: THREE.Group, poles: Pole[]) {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const q = c.getContext('2d')!; q.textAlign = 'center'; q.textBaseline = 'middle'
  for (let n = 0; n < 64; n++) { const x = (n % 4) * 256, y = (n >> 2) * 64; q.fillStyle = '#0b6b3a'; q.fillRect(x, y, 256, 64); q.strokeStyle = '#fff'; q.lineWidth = 3; q.strokeRect(x + 5, y + 5, 246, 54); q.fillStyle = '#fff'; q.font = '700 32px "Trebuchet MS", system-ui, sans-serif'; q.fillText(streetName(n), x + 128, y + 34, 236) }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; const pos: number[] = [], uv: number[] = [], v = new THREE.Vector3()
  for (const p of poles) { const M = place(p); p.names.forEach((n, i) => { // the cross street faces drivers; this street's own name faces the side
    const u0 = (n % 4) / 4, v1 = 1 - (n >> 2) / 16, y = 4.6 + i * 0.6, f = i ? (x: number, h: number, b: number) => v.set(x, y + h, b) : (x: number, h: number, b: number) => v.set(b, y + h, -x)
    for (const back of [1, -1]) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { f(a * back * 1.05, b * 0.27, 0.13 * back).applyMatrix4(M); pos.push(v.x, v.y, v.z); uv.push(u0 + (a + 1) / 8, v1 - (1 - b) / 32) } }) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeBoundingSphere()
  root.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map })))
}
