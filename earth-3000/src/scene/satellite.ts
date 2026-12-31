// The Pruden Satellite, from the owner's blueprint: 32 m across its solar wings, 12 m tall.
import * as THREE from 'three'
import { Mesher, textTexture } from './geometry'
import { canvasTexture, logoTexture } from './logos'

const C = (s: string) => new THREE.Color(s), silver = C('#d3d9e0'), steel = C('#8f99a5'), gold = C('#e2a52c'), dark = C('#1a2029'), glass = C('#3f6f96')
const metal = new THREE.MeshPhongMaterial({ vertexColors: true, specular: '#aab4c0', shininess: 45 })
const bowl = new THREE.MeshPhongMaterial({ color: '#d5dbe2', specular: '#8a94a0', shininess: 30, side: THREE.DoubleSide })
const brass = new THREE.MeshPhongMaterial({ color: '#e2a52c', specular: '#ffe2a0', shininess: 60 })

/** Parabolic dish of the given radius that opens towards +y, with a gold feed horn on three legs. */
export function trackingDish(r: number) {
  const g = new THREE.Group(), depth = r * 0.36
  g.add(new THREE.Mesh(new THREE.LatheGeometry(Array.from({ length: 9 }, (_, i) => new THREE.Vector2((r * i) / 8, depth * (i / 8) ** 2)), 32), bowl))
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.022, 6, 40), bowl); rim.rotation.x = Math.PI / 2; rim.position.y = depth; g.add(rim)
  const horn = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.05, r * 0.11, r * 0.66, 10), brass); horn.position.y = r * 0.33; g.add(horn)
  const tip = new THREE.Mesh(new THREE.SphereGeometry(r * 0.09, 10, 8), brass); tip.position.y = r * 0.69; g.add(tip)
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2, b = new THREE.Vector3(Math.cos(a) * r * 0.8, depth * 0.64, Math.sin(a) * r * 0.8), t = new THREE.Vector3(0, r * 0.67, 0); g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(b, t), 1, r * 0.013, 5), brass)) }
  return g
}

let model: THREE.Group | undefined
/** One satellite in metres. Every copy shares the same shapes and textures. */
export function prudenSatellite() {
  if (model) return model.clone()
  const g = new THREE.Group(), m = new Mesher()
  // Eight-sided bus with gold edges, collars above and below
  const oct = (w: number, d: number, y: number, c = 0.9) => [[w, d - c], [w - c, d], [c - w, d], [-w, d - c], [-w, c - d], [c - w, -d], [w - c, -d], [w, c - d]].map(([x, z]) => [x, y, z])
  m.skin([oct(2.2, 2.2, -2.3), oct(2.8, 2.8, -1.7), oct(2.8, 2.8, 1.7), oct(2.2, 2.2, 2.3)], silver, silver)
  for (const y of [-1.75, 1.6]) m.skin([oct(2.88, 2.88, y), oct(2.88, 2.88, y + 0.16)], gold, gold)
  for (const [x, z] of [[2.84, 1.9], [1.9, 2.84]]) for (const a of [-1, 1]) for (const b of [-1, 1]) m.box(a * x, -1.7, b * z, 0.14, 3.4, 0.14, gold)
  m.loft(0, 0, [{ y: 2.3, r: 1.9 }, { y: 2.8, r: 1.7 }], 16, steel, silver); m.loft(0, 0, [{ y: 2.8, r: 1.2 }, { y: 3.2, r: 1.1 }], 16, gold, steel)
  m.loft(0, 0, [{ y: -2.9, r: 1.3 }, { y: -2.3, r: 1.8 }], 16, steel, steel); m.loft(0, 0, [{ y: -4.3, r: 1.35 }, { y: -2.9, r: 1.35 }], 16, silver, silver); for (const y of [-3.1, -4.2]) m.loft(0, 0, [{ y, r: 1.43 }, { y: y + 0.14, r: 1.43 }], 16, gold, gold)
  // Glazed cupola with dark ribs
  m.loft(0, 0, [{ y: -6, r: 1.1 }, { y: -5.2, r: 2 }, { y: -4.6, r: 2 }, { y: -4.3, r: 1.5 }], 12, glass, steel); m.flat([[-1, -0.6], [1, -0.6], [0, 1]], -6, dark)
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; m.box(Math.cos(a) * 2, -5.25, Math.sin(a) * 2, 0.14, 0.7, 0.14, steel, a) }
  // Equipment boxes, thrusters, whip aerial
  for (const [x, y, z, w, h, d] of [[-3.1, 0.7, 1, 0.8, 1, 1], [3.1, -1.1, -1, 0.8, 1, 1], [-1.6, -0.6, -3, 1.4, 1.2, 0.6], [1.3, -1, -3, 1, 1.6, 0.6], [-1.3, 2.3, 1.2, 0.8, 0.7, 0.7]]) m.box(x, y, z, w, h, d, steel)
  m.box(-1.6, 2.4, -0.6, 0.1, 3.4, 0.1, silver); m.box(-1.6, 5.8, -0.6, 0.22, 0.22, 0.22, gold)
  // Wing struts and frames
  const beam = (a: number[], b: number[], w = 0.13) => { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), e = new THREE.BoxGeometry(w, w, d.length()).toNonIndexed(); e.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.clone().normalize())); const p = e.attributes.position, n = e.attributes.normal; for (let i = 0; i < p.count; i += 3) m.tri(...([0, 1, 2].map((k) => [p.getX(i + k) + (a[0] + b[0]) / 2, p.getY(i + k) + (a[1] + b[1]) / 2, p.getZ(i + k) + (a[2] + b[2]) / 2]) as [number[], number[], number[]]), [n.getX(i), n.getY(i), n.getZ(i)], gold); e.dispose() }
  const X0 = 5.6, X1 = 16, H = 2.3, tilt = 0.32, P = (x: number, v: number, o = 0) => [x, v * Math.cos(tilt) - o * Math.sin(tilt), v * Math.sin(tilt) + o * Math.cos(tilt)]
  for (const s of [-1, 1]) {
    m.box(s * 3.2, -0.6, 0, 0.8, 1.2, 1.2, steel); m.box(s * 3.75, -0.35, 0, 0.4, 0.7, 0.7, gold)
    for (const v of [-1.5, 1.5]) beam([s * 3.9, 0, 0], P(s * X0, v)); beam(P(s * X0, -1.5), P(s * X0, 1.5))
    for (const v of [-H, 0, H]) beam(P(s * X0, v), P(s * X1, v), 0.16); for (let i = 0; i <= 5; i++) beam(P(s * (X0 + ((X1 - X0) * i) / 5), -H), P(s * (X0 + ((X1 - X0) * i) / 5), H), 0.12)
  }
  g.add(new THREE.Mesh(m.build(), metal))
  const cells = canvasTexture(512, 256, (c) => {
    c.fillStyle = '#17379a'; c.fillRect(0, 0, 512, 256)
    for (let i = 0; i < 40; i++) for (let j = 0; j < 20; j++) { c.fillStyle = `hsl(${222 + ((i * 7 + j * 3) % 5)},${66 + ((i * 5 + j) % 4) * 4}%,${29 + ((i * 3 + j * 7) % 6) * 1.6}%)`; c.fillRect(i * 12.8 + 0.8, j * 12.8 + 0.8, 11.2, 11.2) }
  })
  const panel = new THREE.MeshPhongMaterial({ map: cells, specular: '#5d86ff', shininess: 70, side: THREE.DoubleSide })
  for (const s of [-1, 1]) { const o = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, H * 2), panel); o.position.x = (s * (X0 + X1)) / 2; o.rotation.x = tilt; g.add(o) }
  // Black badge with the P and its gold orbit, front and back
  const badge = new THREE.MeshBasicMaterial({ map: logoTexture('P', true, '#0b0f16') })
  for (const s of [1, -1]) { const o = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), badge); o.position.z = 2.83 * s; if (s < 0) o.rotation.y = Math.PI; g.add(o) }
  // High-gain dish leaning forwards over the bus, three small dishes
  const dish = trackingDish(3.7); dish.position.set(0.9, 3.5, 0.3); dish.rotation.set(0.75, 0, -0.35); g.add(dish)
  for (const [x, y, z, r, a, b] of [[-1.6, -3.3, 1.2, 0.8, 1.4, 0.7], [1.7, -3.4, 0.9, 0.8, 1.2, -0.9], [-2.4, 3.6, 0.6, 0.7, 0.6, 0.6]]) { const o = trackingDish(r); o.position.set(x, y, z); o.rotation.set(a, 0, b); g.add(o) }
  model = g
  return model.clone()
}

export interface Orbit { radius: number; tilt: number; turn: number; phase: number; speed: number }
/** Nine orbits around the globe. Each plane is turned well away from the camera's dive path, so nothing blocks the descent. */
export const ORBITS: Orbit[] = Array.from({ length: 9 }, (_, i) => ({ radius: 122 + (i % 3) * 7, tilt: 0.2 + ((i * 4) % 9) * 0.04, turn: (i / 9) * Math.PI * 2, phase: i * 2.4, speed: (0.05 + (i % 4) * 0.009) * (i % 2 ? -1 : 1) }))
/** Position on an orbit at time t. tilt is the angle between the orbit's axis and the line to the camera (+z). */
export function orbitAt(o: Orbit, t: number, out = new THREE.Vector3()) {
  const a = o.phase + o.speed * t
  return out.set(Math.cos(a) * o.radius, Math.sin(a) * o.radius, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), o.tilt).applyAxisAngle(new THREE.Vector3(0, 0, 1), o.turn)
}
export const FLEET = ORBITS.length + 1

/** Ten Pruden satellites: number 01 flies beside the camera for the opening shot, 02 to 10 circle the Earth. */
export function buildFleet() {
  const root = new THREE.Group(), v = new THREE.Vector3(), n = new THREE.Vector3(), base = new THREE.Quaternion(), out = new THREE.Vector3(0, 0, 1)
  const label = (text: string, w: number, y: number) => { const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(text, { w: 1024, h: 110 }), transparent: true, depthWrite: false })); o.scale.set(w, w * 0.107, 1); o.position.y = y; return o }
  const lead = new THREE.Group(), hull = prudenSatellite(); hull.scale.setScalar(0.78); lead.add(hull, label('PRUDEN INDUSTRIES 01', 17, 8.6)); lead.position.set(55, 24, 206); root.add(lead)
  const rest = ORBITS.map((_, i) => { const g = new THREE.Group(), s = prudenSatellite(); s.scale.setScalar(0.5); const tag = label(`PRUDEN ${String(i + 2).padStart(2, '0')}`, 11, 5.4); g.add(s, tag); root.add(g); return { g, s } })
  return { root, tick(t: number) {
    hull.rotation.set(0.2 + Math.sin(t * 0.31) * 0.03, 0.42 + Math.sin(t * 0.17) * 0.08, -0.22 + Math.sin(t * 0.4) * 0.03)
    ORBITS.forEach((o, i) => { orbitAt(o, t, v); rest[i].g.position.copy(v); base.setFromUnitVectors(out, n.copy(v).normalize().lerp(out, 0.75).normalize()); rest[i].s.quaternion.copy(base); rest[i].s.rotateZ(o.turn * 0.5) })
  } }
}
