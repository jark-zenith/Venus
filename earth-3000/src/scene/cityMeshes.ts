// Builds the static city from data. Work is split into steps so the loading bar can move.
import * as THREE from 'three'
import { SolidGrid } from '../city/collision'
import { groundHeight, inland, inPolygon, zoneAt } from '../city/island'
import type { Door } from '../city/interior'
import type { Building, City, Pt } from '../city/types'
import { onStage, type Stage } from '../city/stages'
import type { Quality } from '../city/quality'
import { onForecourt } from '../city/forecourt'
import { buildGrass, type Plant, PLANTS, plantFor } from './flora'
import { Mesher, painted, rng, seedOf } from './geometry'
import { contact, facade, lampGlow, landMaterial, LAYERS, leaf, light, paint } from './materials'
import { tilingNoise } from './grain'
import { addStreets } from './streets'
import { skyscraper } from './towers'

const C = (s: string) => new THREE.Color(s)
const WALLS = ['#d8c7a8', '#c9b79a', '#e3dccd', '#b9aa96', '#cfa988', '#a8b0b4', '#d9d4c8', '#bd8f72', '#9fa8a3', '#e6d2b0'].map(C)
const ROOFS = ['#8d8478', '#9b9185', '#7d7a74', '#a65f44', '#94563f'].map(C)
export interface Ranged { object: THREE.Object3D; x: number; z: number; range: number }
export interface CityMeshes { root: THREE.Group; ranged: Ranged[]; grass: ReturnType<typeof buildGrass> }

const chunked = <T,>(items: T[], size: number, at: (t: T) => Pt) => {
  const m = new Map<string, T[]>()
  for (const i of items) { const [x, z] = at(i), k = `${Math.floor(x / size)},${Math.floor(z / size)}`; const l = m.get(k); if (l) l.push(i); else m.set(k, [i]) }
  return [...m.values()]
}
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, order = 0) => { const o = new THREE.Mesh(g, m); o.renderOrder = order; o.matrixAutoUpdate = false; return o }
const oriented = (p: Pt[]) => (p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1] }, 0) < 0 ? [...p].reverse() : p)

function addBuilding(m: Mesher, b: Building) {
  if (b.style !== undefined) return skyscraper(m, b)
  const s = seedOf(b.id), wall = WALLS[Math.floor(s * WALLS.length)], tall = b.h > 45, roof = ROOFS[Math.floor(s * 97) % (b.h < 12 ? 5 : 3)]
  const colour = tall && s > 0.4 ? wall.clone().lerp(C('#8fa3ad'), 0.6) : wall
  m.prism(b.pts, 0, b.h, colour, roof, s)
}
/** Close-up detail: parapets, rooftop plant, water tanks and shop awnings. Only shown near the player. */
function addDetail(m: Mesher, b: Building, extras: boolean) {
  if (b.style !== undefined) return
  const s = seedOf(b.id), r = rng(Math.floor(s * 1e9)), wall = WALLS[Math.floor(s * WALLS.length)].clone().multiplyScalar(0.8), pts = oriented(b.pts)
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], c = pts[(i + 1) % pts.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l < 1) continue
    const rot = Math.atan2(c[1] - a[1], c[0] - a[0]), nx = (c[1] - a[1]) / l, nz = -(c[0] - a[0]) / l, x = (a[0] + c[0]) / 2, z = (a[1] + c[1]) / 2
    m.box(x, b.h - 0.1, z, l, 0.9, 0.3, wall, rot)
    if (l > 9 && b.h > 7 && r() > 0.35) m.box(x + nx * 0.8, 3.2, z + nz * 0.8, l * 0.8, 0.18, 1.7, C(['#1f6f8b', '#b5432f', '#2f7d4f', '#d89b2b', '#3a4a7a'][Math.floor(r() * 5)]), rot)
  }
  if (extras) addDepth(m, b, pts, wall, rng(Math.floor(s * 7e8)))
  if (inPolygon(b.x, b.z, b.pts) && b.r > 7) {
    m.box(b.x, b.h, b.z, 4.5, 2.6, 3.6, C('#b9b4aa'), s * 3)
    if (r() > 0.4) m.loft(b.x + 1.2, b.z + 3.4, [{ y: b.h, r: 1.1 }, { y: b.h + 2.4, r: 1.1 }], 8, C('#24282b'), C('#24282b'))
  }
}

/** Real depth on ordinary buildings: a ledge over the shops, balconies on homes, and working rooftops. Always the same for the same building. */
function addDepth(m: Mesher, b: Building, pts: Pt[], wall: THREE.Color, r: () => number) {
  const homes = b.h > 9 && b.h < 48 && r() < 0.5, pale = wall.clone().lerp(C('#f1ece0'), 0.55), rail = C(['#2c3238', '#5b4636', '#d9dcdc'][Math.floor(r() * 3)])
  const edges = pts.map((a, i) => { const c = pts[(i + 1) % pts.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]); return { a, c, l, rot: Math.atan2(c[1] - a[1], c[0] - a[0]), nx: (c[1] - a[1]) / l, nz: -(c[0] - a[0]) / l } }).filter((e) => e.l > 3)
  for (const e of edges) if (b.h > 6) m.box((e.a[0] + e.c[0]) / 2 + e.nx * 0.12, 3.62, (e.a[1] + e.c[1]) / 2 + e.nz * 0.12, e.l, 0.26, 0.36, pale, e.rot)
  if (homes) for (const e of [...edges].sort((p, q) => q.l - p.l).slice(0, 2)) {
    if (e.l < 8) continue; const w = Math.min(4.2, e.l * 0.32), n = e.l > 18 ? 2 : 1
    for (let f = 2; f * 3.5 + 1.2 < b.h && f < 12; f++) for (let k = 0; k < n; k++) {
      const u = n === 1 ? 0.5 : 0.27 + k * 0.46, x = e.a[0] + (e.c[0] - e.a[0]) * u, z = e.a[1] + (e.c[1] - e.a[1]) * u, y = f * 3.5
      m.box(x + e.nx * 0.6, y, z + e.nz * 0.6, w, 0.14, 1.2, pale, e.rot); m.box(x + e.nx * 1.17, y + 0.14, z + e.nz * 1.17, w, 0.9, 0.06, rail, e.rot)
    }
  }
  const roof = (x: number, z: number, pad: number) => inPolygon(x, z, b.pts) && [[pad, 0], [-pad, 0], [0, pad], [0, -pad]].every(([i, j]) => inPolygon(x + i, z + j, b.pts)), e = edges.sort((p, q) => q.l - p.l)[0]; if (!e) return
  const solar = r() < 0.4, garden = !solar && r() < 0.35
  for (let i = 0; i < 9; i++) {
    const x = b.x + (r() - 0.5) * b.r * 1.5, z = b.z + (r() - 0.5) * b.r * 1.5; if (!roof(x, z, 2) || Math.hypot(x - b.x, z - b.z) < 4.2) continue
    if (solar) { m.box(x, b.h + 0.35, z, 3, 0.09, 1.7, C('#16294a'), e.rot); m.box(x, b.h, z, 2.6, 0.35, 0.12, C('#a9b0b5'), e.rot) }
    else if (garden) { m.box(x, b.h, z, 2.6, 0.5, 1.3, C('#8d7b66'), e.rot); m.box(x, b.h + 0.5, z, 2.3, 0.45, 1, C('#4f7f3c'), e.rot) }
    else if (i < 4) { m.box(x, b.h, z, 1.5, 1.1, 1.1, C('#c3c7c8'), e.rot); m.box(x, b.h + 1.1, z, 1, 0.08, 0.8, C('#3c4247'), e.rot) }
  }
}

/** A soft dark skirt round every building, which seats it on the ground without any extra work per frame. */
function contactShade(buildings: Building[]) {
  const pos: number[] = [], col: number[] = [], OUT = 2.4
  for (const b of buildings) {
    const p = oriented(b.pts), n = p.length, side = p.map((a, i) => { const c = p[(i + 1) % n], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(c[1] - a[1]) / l, -(c[0] - a[0]) / l] })
    const rim = p.map((a, i) => { const e = side[(i - 1 + n) % n], f = side[i], x = e[0] + f[0], z = e[1] + f[1], l = Math.hypot(x, z) || 1, k = Math.min(1.7, 2 / l); return [a[0] + (x / l) * OUT * k, a[1] + (z / l) * OUT * k] })
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; for (const [v, a] of [[p[i], 0.5], [p[j], 0.5], [rim[j], 0], [p[i], 0.5], [rim[j], 0], [rim[i], 0]] as [number[], number][]) { pos.push(v[0], 0.06, v[1]); col.push(1, 1, 1, a) } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.computeBoundingSphere(); return g
}

/** Red warning lights on the tallest roofs, blinking slowly at night. */
function beacons(city: City) {
  const pos: number[] = []; for (const b of city.buildings) if (b.style !== undefined && b.h > 90) pos.push(b.x, b.h * (b.style === 0 ? 1.12 : b.style === 3 ? 1.08 : 1) + 2.5, b.z)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeBoundingSphere()
  const o = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: light.t, day: light.day },
    vertexShader: 'uniform float t, day; varying float a; void main(){ vec4 m = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m; a = (1. - day) * (.25 + .75 * smoothstep(.55, 1., sin(t * 2.1 + position.x * .7))) * (1. - smoothstep(3000., 9000., -m.z)); gl_PointSize = clamp(2600. / -m.z, 2.5, 13.); }',
    fragmentShader: `varying float a; void main(){ float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; gl_FragColor = vec4(vec3(1.,.09,.05) * a * (1. - d) * 1.6, 1.);
#include <colorspace_fragment>
}` }))
  o.renderOrder = 4; return o
}

/** A pair of glazed doors in a frame, with a step and a canopy. */
function addDoor(m: Mesher, q: Door, s: number, k: number) {
  const rot = Math.atan2(q.nx, -q.nz), ax = -q.nz, az = q.nx, leaf = C(s === 0.99 ? '#17324a' : ['#7a4a2c', '#1f5f6b', '#8c2f2a', '#2f5d3a', '#2b3245', '#a8752e'][Math.floor(s * 6)]), put = (u: number, out: number, y: number, w: number, h: number, d: number, c: THREE.Color) => m.box(q.x + ax * u * k + q.nx * out, y * k, q.z + az * u * k + q.nz * out, w * k, h * k, d, c, rot)
  put(0, 0.7, 0, 3, 0.05, 1.4, C('#b3aa9a')); put(0, 0.05, 0, 2.5, 2.75, 0.3, C('#e9e4d8')); put(0, 0.12, 0, 2.1, 2.55, 0.3, C('#1b2229'))
  for (const e of [-1, 1]) { put(e * 0.52, 0.16, 0.04, 0.98, 2.44, 0.3, leaf); put(e * 0.52, 0.19, 0.85, 0.62, 1.4, 0.3, C('#a9d3e3')); put(e * 0.14, 0.23, 1, 0.06, 0.4, 0.3, C('#d9b45a')) }
  put(0, 0.8, 2.85, 3.2, 0.14, 1.6, leaf); put(0, 0.8, 2.99, 3.3, 0.05, 1.7, C('#e9e4d8'))
}

export async function buildCity(city: City, solids: SolidGrid, doors: Map<string, Door>, stages: Stage[], q: Quality, progress: (k: number) => void): Promise<CityMeshes> {
  const root = new THREE.Group(), ranged: Ranged[] = []
  const pause = async (k: number) => { progress(k); await new Promise((r) => setTimeout(r, 0)) }
  const central = (x: number, z: number, pad = 0) => Math.hypot(x - city.centre[0], z - city.centre[1]) < city.radius + pad
  const add = (o: THREE.Object3D) => { root.add(o); return o }

  // Ground: land, beach, then parks, pavements, roads and lines in that order.
  const land = new Mesher(); land.polygon(city.coast, 0, C('#8d9668'))
  const island = add(mesh(land.build(), landMaterial, -20)); island.userData.flat = true; island.name = 'island'
  add(mesh(shoreSlope(city.coast), landMaterial, -21)).userData.flat = true
  const beach = new Mesher(); beach.ribbon(city.coast.map(([x, z]) => [x * 0.993, z * 0.993] as Pt), 95, 0.02, C('#e2cd98'), true)
  const urban = new Mesher(); urban.polygon(Array.from({ length: 64 }, (_, i) => [Math.cos(i / 32 * Math.PI) * 2900, Math.sin(i / 32 * Math.PI) * 2900] as Pt), 0.02, C('#87955f')); const downtown = new Mesher(); downtown.polygon(Array.from({ length: 48 }, (_, i) => [city.centre[0] + Math.cos(i / 24 * Math.PI) * (city.radius + 40), city.centre[1] + Math.sin(i / 24 * Math.PI) * (city.radius + 40)] as Pt), 0.02, C('#a59d8d'))
  const parks = new Mesher(); for (const p of city.parks) parks.polygon(p, 0.02, C('#557f42'))
  add(mesh(beach.build(), LAYERS[0], -19)); add(mesh(urban.build(), LAYERS[0], -19)); add(mesh(downtown.build(), LAYERS[1], -18.5))
  const zones = new Mesher(); addZones(zones, city); add(mesh(zones.build(), LAYERS[1], -18)); add(mesh(parks.build(), LAYERS[1], -18))
  await pause(0.15)

  const pave = new Mesher(), road = new Mesher(), lines = new Mesher(), markings = new Mesher(), grey = C('#4a4b4f'), kerb = C('#bdb5a6'), amber = C('#d9a53a')
  for (const r of city.roads) {
    const [x, z] = r.pts[r.pts.length >> 1], near = central(x, z, 250)
    if (near) pave.ribbon(r.pts, r.w + 6, 0.03, kerb)
    road.ribbon(r.pts, r.w, 0.04, grey)
  }
  const loop = city.coast.map(([x, z]) => [x * 0.9, z * 0.9] as Pt); road.ribbon(loop, 26, 0.04, grey, true); lines.ribbon(loop, 1.2, 0.05, amber, true)
  for (const d of [100, 160, 205, 262, 310, 338]) { // links from the city to the coastal expressway
    const a = (d * Math.PI) / 180, p = (r: number): Pt => [Math.cos(a) * r, -Math.sin(a) * r]; let r = 2600; while (r < 6000 && inland(...p(r / 0.9), city.coast) > 0) r += 40
    road.ribbon([p(2600), p(r)], 18, 0.04, grey)
  }
  add(mesh(pave.build(), LAYERS[1], -17)); add(mesh(road.build(), LAYERS[2], -16)); add(mesh(lines.build(), LAYERS[3], -15))
  addStreets(root, markings, city, solids); add(mesh(markings.build(), LAYERS[3], -15))
  await pause(0.3)

  // Buildings, in chunks so off-screen blocks are skipped.
  const inner = city.buildings.filter((b) => b.central), outer = city.buildings.filter((b) => !b.central)
  for (const list of chunked(inner, 300, (b) => [b.x, b.z])) {
    const m = new Mesher(), d = new Mesher(); for (const b of list) { addBuilding(m, b); addDetail(d, b, q.extras); const way = doors.get(b.id); if (way) addDoor(d, way, seedOf(b.id), b.style === undefined ? 1 : 1.25) }
    add(mesh(m.build(), facade))
    const detail = add(mesh(d.build(), paint)); ranged.push({ object: detail, x: list.reduce((s, b) => s + b.x, 0) / list.length, z: list.reduce((s, b) => s + b.z, 0) / list.length, range: 480 })
  }
  add(mesh(contactShade(inner), contact, -14)); add(beacons(city))
  const fronts = new Mesher(); for (const l of city.landmarks) { const q = doors.get(l.id); if (q) addDoor(fronts, q, 0.99, 1.7) } add(mesh(fronts.build(), paint))
  await pause(0.5)
  for (const list of chunked(outer, 900, (b) => [b.x, b.z])) { const m = new Mesher(); for (const b of list) addBuilding(m, b); add(mesh(m.build(), facade)) }
  await pause(0.6)
  addHomes(root, city, solids, central); await pause(0.7)
  const grass = addStreetLife(root, ranged, city, solids, central, q, stages); await pause(0.85)
  add(mesh(hills(city), landMaterial)).userData.flat = true; addFarAway(root, city); await pause(1)
  return { root, ranged, grass }
}

export function along(pts: Pt[], step: number, f: (x: number, z: number, dx: number, dz: number) => void) {
  let carry = step / 2
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az); if (!l) continue
    const dx = (bx - ax) / l, dz = (bz - az) / l; let t = carry
    for (; t < l; t += step) f(ax + dx * t, az + dz * t, dx, dz)
    carry = t - l
  }
}

function instanced(root: THREE.Group, ranged: Ranged[] | null, g: THREE.BufferGeometry, spots: { x: number; z: number; s: number; r: number; c?: THREE.Color }[], size: number, range = 0, look: THREE.Material = paint) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
  for (const list of chunked(spots, size, (s) => [s.x, s.z])) {
    const o = new THREE.InstancedMesh(g, look, list.length)
    list.forEach((s, i) => { o.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, 0, s.z), q.setFromAxisAngle(up, s.r), new THREE.Vector3(s.s, s.s, s.s))); if (s.c) o.setColorAt(i, s.c) })
    o.computeBoundingSphere(); root.add(o)
    if (ranged) ranged.push({ object: o, x: list[0].x, z: list[0].z, range })
  }
}

/** Red-roofed homes that fill the streets outside the central district. */
function addHomes(root: THREE.Group, city: City, solids: SolidGrid, central: (x: number, z: number, pad?: number) => boolean) {
  const roof = new THREE.ConeGeometry(9.2, 4, 4); roof.rotateY(Math.PI / 4); roof.translate(0, 8, 0)
  const walls = new THREE.BoxGeometry(11, 6, 11); walls.translate(0, 3, 0)
  const home = painted([[walls, '#ffffff'], [roof, '#b5603f'], ...[-1, 1].flatMap((e): [THREE.BufferGeometry, string][] => [[new THREE.BoxGeometry(1.5, 2.4, 0.16).translate(0, 1.2, e * 5.5), '#6b4630'], [new THREE.BoxGeometry(2.2, 0.14, 1.1).translate(0, 2.7, e * 5.9), '#7d4a35'], [new THREE.BoxGeometry(1.5, 1.2, 0.12).translate(3.2, 1.8, e * 5.5), '#5f7f92'], [new THREE.BoxGeometry(1.5, 1.2, 0.12).translate(-3.2, 1.8, e * 5.5), '#5f7f92']])]), taken = new Set<string>(), spots: any[] = [], r = rng(11)
  const greens = new SolidGrid(city.parks.map((pts) => { const x = pts[0][0], z = pts[0][1]; return { id: '', pts, x, z, r: Math.max(...pts.map((p) => Math.hypot(p[0] - x, p[1] - z))) } }))
  const kept = (x: number, z: number) => central(x, z, 30) || city.landmarks.some((l) => Math.hypot(x - l.x, z - l.z) < l.r + 20)
  const onRoad = new Set<string>(); for (const q of city.roads) along(q.pts, 6, (x, z) => onRoad.add(`${Math.round(x / 9)},${Math.round(z / 9)}`))
  for (const q of city.roads) along(q.pts, 24, (x, z, dx, dz) => {
    for (const side of [-1, 1]) {
      const o = q.w / 2 + 13, hx = x - dz * o * side, hz = z + dx * o * side, k = `${Math.round(hx / 19)},${Math.round(hz / 19)}`
      if (taken.has(k) || kept(hx, hz) || spots.length > 6500 || r() < 0.2 || onRoad.has(`${Math.round(hx / 9)},${Math.round(hz / 9)}`) || inland(hx, hz, city.coast) < 90 || solids.nearest(hx, hz, 11) || solids.inside(hx, hz)) continue
      taken.add(k); spots.push({ x: hx, z: hz, s: 0.8 + r() * 0.5, r: -Math.atan2(dz, dx), c: WALLS[Math.floor(r() * WALLS.length)] })
    }
  })
  // Fill the blocks behind the street fronts too, so the outer city reads as dense neighbourhoods.
  for (let gx = -2850; gx <= 2850; gx += 27) for (let gz = -2850; gz <= 2850; gz += 27) {
    if (spots.length >= 11000) break
    const hx = gx + (r() - 0.5) * 8, hz = gz + (r() - 0.5) * 8, k = `${Math.round(hx / 19)},${Math.round(hz / 19)}`
    if (Math.hypot(hx, hz) > 2850 || taken.has(k) || kept(hx, hz) || r() < 0.3) continue
    let blocked = false; for (let i = -1; i <= 1 && !blocked; i++) for (let j = -1; j <= 1; j++) if (onRoad.has(`${Math.round(hx / 9) + i},${Math.round(hz / 9) + j}`)) { blocked = true; break }
    if (blocked || solids.nearest(hx, hz, 10) || solids.inside(hx, hz) || greens.inside(hx, hz) || inland(hx, hz, city.coast) < 90) continue
    taken.add(k); spots.push({ x: hx, z: hz, s: 0.75 + r() * 0.45, r: r() * 6.3, c: WALLS[Math.floor(r() * WALLS.length)] })
  }
  instanced(root, null, home, spots, 1200)
}

/** Small differences in tint, so a row of the same tree never looks copied. */
const hue = (k: number) => new THREE.Color().setRGB(0.86 + 0.28 * ((k * 7.3) % 1), 0.88 + 0.24 * k, 0.84 + 0.22 * ((k * 3.1) % 1))

function addStreetLife(root: THREE.Group, ranged: Ranged[], city: City, solids: SolidGrid, central: (x: number, z: number, pad?: number) => boolean, quality: Quality, stages: Stage[]) {
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => { g.translate(x, y, z); return g }
  const lamp = painted([[at(new THREE.CylinderGeometry(0.07, 0.1, 6.5, 5), 0, 3.25, 0), '#33383d'], [at(new THREE.BoxGeometry(1.7, 0.1, 0.16), 0.8, 6.5, 0), '#33383d'], [at(new THREE.BoxGeometry(0.6, 0.12, 0.3), 1.5, 6.42, 0), '#fff1c4']])
  const bench = painted([[at(new THREE.BoxGeometry(1.8, 0.1, 0.5), 0, 0.5, 0), '#8a5f3c'], [at(new THREE.BoxGeometry(1.8, 0.5, 0.08), 0, 0.85, -0.24), '#8a5f3c'], [at(new THREE.BoxGeometry(0.1, 0.5, 0.45), -0.75, 0.25, 0), '#33383d'], [at(new THREE.BoxGeometry(0.1, 0.5, 0.45), 0.75, 0.25, 0), '#33383d']])
  const plants = Object.fromEntries(Object.keys(PLANTS).map((k) => [k, []])) as unknown as Record<Plant, any[]>, lamps: any[] = [], benches: any[] = [], r = rng(5)
  const roads = new SolidGrid(city.roads.flatMap((q) => q.pts.slice(1).map((b, i) => { const a = q.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / l) * (q.w / 2 + 0.4), nz = ((b[0] - a[0]) / l) * (q.w / 2 + 0.4); return { id: '', x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, r: l / 2 + q.w, pts: [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]] as Pt[] } })))
  const free = (x: number, z: number, pad: number) => !onStage(stages, x, z, 0.5) && !onForecourt(x, z, 1.5) && !roads.inside(x, z) && !solids.inside(x, z) && !solids.nearest(x, z, pad) && city.landmarks.every((l) => Math.hypot(x - l.x, z - l.z) > l.r)
  for (const q of city.roads) {
    let n = 0
    along(q.pts, 11, (x, z, dx, dz) => {
      if (!central(x, z, 120)) return
      const side = n % 2 ? 1 : -1, o = q.w / 2 + 1.9, px = x - dz * o * side, pz = z + dx * o * side; n++
      if (!free(px, pz, 1.6)) return
      if (n % 5 === 0) lamps.push({ x: px, z: pz, s: 1, r: Math.atan2(-dz * side, -dx * side) + Math.PI / 2 * side })
      else if (n % 11 === 0) benches.push({ x: px, z: pz, s: 1, r: Math.atan2(dz * side, dx * side) })
      else if (r() < 0.68) plants[plantFor('street', r())].push({ x: px, z: pz, s: 0.8 + r() * 0.6, r: r() * 6, c: hue(r()) })
    })
  }
  for (const p of city.parks) {
    const xs = p.map((a) => a[0]), zs = p.map((a) => a[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), n = Math.min(340, ((x1 - x0) * (z1 - z0)) / 190)
    for (let i = 0; i < n; i++) { const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0); if (central(x, z, 300) && inPolygon(x, z, p) && free(x, z, 2)) plants[plantFor('park', r())].push({ x, z, s: 0.9 + r() * 1, r: r() * 6, c: hue(r()) }) }
  }
  for (const k of Object.keys(PLANTS) as Plant[]) if (plants[k].length) instanced(root, ranged, PLANTS[k](), plants[k], 260, k === 'shrub' ? 240 : 620, leaf)
  // Palms and beach scrub along the whole coast.
  const shore: Partial<Record<Plant, any[]>> = {}; along([...city.coast, city.coast[0]], quality.tier === 'low' ? 90 : 42, (x, z, dx, dz) => { const back = 70 + r() * 70, side = inland(x - dz * back, z + dx * back, city.coast) > 0 ? 1 : -1, px = x - dz * back * side, pz = z + dx * back * side; if (inland(px, pz, city.coast) < 50 || roads.inside(px, pz)) return; (shore[plantFor('coast', r())] ??= []).push({ x: px, z: pz, s: 0.9 + r() * 0.9, r: r() * 6, c: hue(r()) }) })
  for (const [k, list] of Object.entries(shore)) instanced(root, ranged, PLANTS[k as Plant](), list!, 900, 2600, leaf)
  if (lamps.length) { // one soft pool per lamp, bright in the middle; only drawn when it is dark
    const g = new THREE.CircleGeometry(6.5, 18).rotateX(-Math.PI / 2), n = g.attributes.position.count, col = new Float32Array(n * 3); col.fill(0); col[0] = col[1] = col[2] = 1; g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const o = new THREE.InstancedMesh(g, lampGlow, lamps.length), M = new THREE.Matrix4(); lamps.forEach((s, i) => o.setMatrixAt(i, M.makeTranslation(s.x + Math.cos(s.r) * 1.5, 0.07, s.z - Math.sin(s.r) * 1.5))); o.renderOrder = -10; o.computeBoundingSphere(); root.add(o)
    const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff0c8' }), lamps.length); lamps.forEach((s, i) => head.setMatrixAt(i, M.makeScale(1, 0.4, 1).setPosition(s.x + Math.cos(s.r) * 1.5, 6.35, s.z - Math.sin(s.r) * 1.5))); head.computeBoundingSphere(); root.add(head)
  }
  instanced(root, ranged, lamp, lamps, 260, 330); instanced(root, ranged, bench, benches, 260, 220)
  const greens = new SolidGrid(city.parks.map((pts) => { const x = pts.reduce((s, p) => s + p[0], 0) / pts.length, z = pts.reduce((s, p) => s + p[1], 0) / pts.length; return { id: '', pts, x, z, r: Math.max(...pts.map((p) => Math.hypot(p[0] - x, p[1] - z))) } }))
  const grass = buildGrass(solids, greens, roads, quality.grass); root.add(grass.mesh); return grass
}

/** The beach runs down under the water instead of ending in a step. */
function shoreSlope(coast: Pt[]) {
  const m = new Mesher(), n = coast.length, sand = C('#e2cd98'), wet = C('#a8946a'), out = (i: number, k: number): Pt => { const [x, z] = coast[i], l = Math.hypot(x, z); return [x + (x / l) * k, z + (z / l) * k] }
  for (let i = 0; i < n; i++) for (const [a, b, ya, yb, c] of [[-4, 26, 0.01, -1.9, sand], [26, 90, -1.9, -9, wet]] as const) {
    const A = out(i, a), B = out((i + 1) % n, a), D = out((i + 1) % n, b), E = out(i, b), v = (p: Pt, y: number) => [p[0], y, p[1]], up = [0, 1, 0]
    const tri = (p: number[], q: number[], r: number[]) => ((q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]) > 0 ? m.tri(p, q, r, up, c) : m.tri(p, r, q, up, c)); tri(v(A, ya), v(B, ya), v(D, yb)); tri(v(A, ya), v(D, yb), v(E, yb))
  }
  return m.build()
}

/** The Ngong ridge: the planned height plus fractal noise, with smooth shading, bare rock on steep ground and grass below. */
function hills(city: City) {
  const x0 = -1700, x1 = 5400, z0 = -5300, z1 = 1300, s = 60, nx = Math.ceil((x1 - x0) / s), nz = Math.ceil((z1 - z0) / s), N = 128, noise = tilingNoise(N, 77, 5, 4)
  const rough = (x: number, z: number) => { const u = (((x / 2600) % 1) + 1) % 1 * N, v = (((z / 2600) % 1) + 1) % 1 * N, i = Math.floor(u) % N, j = Math.floor(v) % N, a = u - Math.floor(u), b = v - Math.floor(v), g = (p: number, q: number) => noise[(q % N) * N + (p % N)]; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b - 0.5 }
  const h: number[][] = []; for (let i = 0; i <= nx; i++) { h[i] = []; for (let j = 0; j <= nz; j++) { const x = x0 + i * s, z = z0 + j * s, v = groundHeight(x, z, city.coast); h[i][j] = v > 0.5 ? Math.max(0.2, v + rough(x, z) * Math.min(150, v * 0.75)) : -6 } }
  const at = (i: number, j: number) => h[Math.max(0, Math.min(nx, i))][Math.max(0, Math.min(nz, j))], low = C('#73894d'), mid = C('#4a6b38'), top = C('#8f8c66'), rock = C('#8a7a66'), n = new THREE.Vector3(), pos: number[] = [], nor: number[] = [], col: number[] = []
  const put = (i: number, j: number) => {
    const y = h[i][j]; n.set(at(i - 1, j) - at(i + 1, j), 2 * s, at(i, j - 1) - at(i, j + 1)).normalize(); pos.push(x0 + i * s, y, z0 + j * s); nor.push(n.x, n.y, n.z)
    const c = (y < 160 ? low.clone().lerp(mid, Math.max(0, y) / 160) : mid.clone().lerp(top, Math.min(1, (y - 160) / 280))).lerp(rock, Math.max(0, Math.min(0.85, (0.93 - n.y) * 7))).multiplyScalar(0.92 + seedOf(`${i}.${j}`) * 0.14); col.push(c.r, c.g, c.b)
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { if (Math.max(h[i][j], h[i + 1][j], h[i][j + 1], h[i + 1][j + 1]) < 0) continue; put(i, j); put(i, j + 1); put(i + 1, j); put(i + 1, j); put(i, j + 1); put(i + 1, j + 1) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeBoundingSphere(); return g
}

/** Farms, harbour yard, airport ground, racing track and the three reserved plots, from the masterplan. */
function addZones(m: Mesher, city: City) {
  const crops = ['#7f9a3f', '#a3a34d', '#5f8437', '#b89a55', '#8a6b3f', '#6f9348'].map(C), r = rng(3)
  for (let x = -5800; x < 2500; x += 210) for (let z = -5200; z < 3000; z += 160) if (zoneAt(x, z) === 'farmland' && inland(x, z, city.coast) > 230) { const w = 98, d = 73, c = crops[Math.floor(r() * 6)]; m.polygon([[x - w, z - d], [x + w, z - d], [x + w, z + d], [x - w, z + d]], 0.03, c) }
  const polar = (d: number, q: number): Pt => [Math.cos((d * Math.PI) / 180) * q, -Math.sin((d * Math.PI) / 180) * q]
  const shore = (d: number) => { let q = CITY_EDGE; while (inland(...polar(d, q + 20), city.coast) > 130) q += 20; return q }
  for (const [a, b] of [[237, 253], [255, 271], [273, 289]]) { // reserved plots, outlined in gold
    const edge: Pt[] = []; for (let d = a; d <= b; d += 2) edge.push(polar(d, CITY_EDGE)); for (let d = b; d >= a; d -= 2) edge.push(polar(d, Math.max(CITY_EDGE + 80, shore(d) * 0.86))); m.polygon(edge, 0.03, C('#94a05a')); m.ribbon(edge, 9, 0.04, C('#e3b93c'), true)
  }
  const yard: Pt[] = []; for (let d = 196; d <= 228; d += 2) yard.push(polar(d, CITY_EDGE + 40)); for (let d = 228; d >= 196; d -= 2) yard.push(polar(d, shore(d))); m.polygon(yard, 0.03, C('#8f8d88'))
  const apron: Pt[] = []; for (let d = 297; d <= 327; d += 2) apron.push(polar(d, CITY_EDGE + 40)); for (let d = 327; d >= 297; d -= 2) apron.push(polar(d, shore(d))); m.polygon(apron, 0.03, C('#9a9c92'))
}
const CITY_EDGE = 3010

function addFarAway(root: THREE.Group, city: City) {
  const m = new Mesher(), r = rng(9), polar = (d: number, q: number): Pt => [Math.cos((d * Math.PI) / 180) * q, -Math.sin((d * Math.PI) / 180) * q]
  const box = ['#b5432f', '#1f6f8b', '#d89b2b', '#3b7a57', '#8a8f94'].map(C), white = C('#eceae4'), dark = C('#3b3e44')
  for (let i = 0; i < 420; i++) { const [x, z] = polar(197 + r() * 30, 3080 + r() * 1100); if (inland(x, z, city.coast) > 150) m.box(x, 0, z, 26, 5 + Math.floor(r() * 3) * 5, 9, box[Math.floor(r() * 5)], 0.6) }
  for (let d = 198; d < 228; d += 5) { let q = 3100; while (inland(...polar(d, q), city.coast) > 60) q += 20; const [x, z] = polar(d, q); m.box(x, 0, z, 6, 60, 6, box[0], 0.6); m.box(x, 56, z, 90, 5, 6, box[0], (d * Math.PI) / 180 * -1) }
  // Airport: runway, terminal, tower and parked aircraft
  const [ax, az] = polar(312, 3560), rot = 0.72
  const put = (u: number, v: number): Pt => [ax + u * Math.cos(rot) - v * Math.sin(rot) * -1, az - u * Math.sin(rot) + v * Math.cos(rot)]
  const strip = (u0: number, v: number, u1: number, w: number, y: number, c: THREE.Color) => { const a = put(u0, v), b = put(u1, v); m.ribbon([a, b], w, y, c) }
  strip(-850, 150, 850, 60, 0.6, dark); for (let u = -780; u < 780; u += 70) strip(u, 150, u + 34, 2.4, 0.8, white)
  { const [x, z] = put(0, -190); m.box(x, 0, z, 460, 20, 60, white, -rot, 0.7); m.box(x, 20, z, 480, 3, 72, C('#2f6fb0'), -rot) }
  { const [x, z] = put(300, -120); m.loft(x, z, [{ y: 0, r: 5 }, { y: 52, r: 4 }, { y: 54, r: 10 }, { y: 62, r: 11 }], 10, white, dark) }
  for (let u = -200; u <= 200; u += 80) { const [x, z] = put(u, -110); m.box(x, 3, z, 5, 5, 44, white, -rot); m.box(x, 4, z, 42, 1, 7, white, -rot) }
  // Racing track in the east
  const [tx, tz] = polar(-22, 3820), lap: Pt[] = Array.from({ length: 60 }, (_, i) => { const a = (i / 60) * Math.PI * 2, q = 1 + 0.22 * Math.sin(3 * a) + 0.1 * Math.cos(5 * a); return [tx + Math.cos(a) * 330 * q, tz + Math.sin(a) * 430 * q] })
  m.ribbon(lap, 26, 0.7, C('#c4473a'), true); m.ribbon(lap, 19, 0.9, dark, true); m.box(tx - 470, 0, tz, 30, 22, 260, white)
  // Stadium, east of the centre as on the masterplan
  m.loft(2020, 100, [{ y: 0, r: 125 }, { y: 34, r: 150 }], 36, white, C('#4d8a43'), 0.7); m.loft(2020, 100, [{ y: 34, r: 150 }, { y: 40, r: 108 }], 36, C('#c4473a'), C('#4d8a43'))
  const o = mesh(m.build(), facade); root.add(o)
}
