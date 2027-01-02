// Draws the gate, the billboard and the car parks in front of Venus Tower.
import * as THREE from 'three'
import { BAY, BAYS, BOARD_SIZE, GATE, GATE_BOARD, LOTS, PAVED } from '../city/forecourt'
import { FIRM } from '../city/tower'
import { cubFleet } from './cub'
import { Mesher, textTexture } from './geometry'
import { lampGlow, paint } from './materials'

const C = (s: string) => new THREE.Color(s), FONT = '"Trebuchet MS", system-ui, sans-serif'
function poster() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, 1024, 512)
  g.addColorStop(0, '#071f4f'); g.addColorStop(0.6, '#1556b8'); g.addColorStop(1, '#3f9bf0'); x.fillStyle = g; x.fillRect(0, 0, 1024, 512)
  x.fillStyle = '#ffffff14'; for (const [a, h] of [[690, 250], [750, 360], [820, 440], [890, 330], [950, 230]]) x.fillRect(a, 512 - h, 48, h) // a skyline
  x.strokeStyle = '#ffc93c'; x.lineWidth = 34; x.lineJoin = 'round'; x.beginPath(); x.moveTo(750, 120); x.lineTo(844, 320); x.lineTo(938, 120); x.stroke()
  x.textBaseline = 'alphabetic'; x.fillStyle = '#ffc93c'; x.font = `700 34px ${FONT}`; x.fillText('AT VENUS TOWER', 56, 92); x.fillStyle = '#fff'; x.font = `800 84px ${FONT}`; x.fillText('Venus Digital', 52, 186, 640); x.fillText('Solutions', 52, 276, 640)
  x.font = `600 40px ${FONT}`; x.fillText(FIRM.line, 56, 348, 640); x.fillStyle = '#ffc93c'; x.beginPath(); x.roundRect(52, 388, 470, 76, 38); x.fill(); x.fillStyle = '#071f4f'; x.font = `800 44px ${FONT}`; x.fillText('venuswork.co.ke', 92, 441, 400)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t
}
export function forecourt() {
  const root = new THREE.Group(), m = new Mesher(), face = (map: THREE.Texture, w: number, h: number, x: number, y: number, z: number, ry = 0) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map })); p.position.set(x, y, z); p.rotation.y = ry; root.add(p) }
  const white = C('#f4f7fb'), dark = C('#1b2530'), gold = C('#ffc93c'), navy = C('#0b2347'), kerb = C('#c9c4b8')
  const slab = (r: { x0: number; x1: number; z0: number; z1: number }, c: string, y: number) => m.box((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2, r.x1 - r.x0, y, r.z1 - r.z0, C(c))
  for (const p of PAVED) slab(p, '#4a5058', 0.06)
  for (const l of LOTS) {
    slab(l, '#3d434b', 0.06); const n = Math.floor((l.x1 - l.x0) / BAY.w)
    for (const z of [l.z0, l.z1]) m.box((l.x0 + l.x1) / 2, 0, z, l.x1 - l.x0, 0.2, 0.24, kerb)
    for (let i = 0; i <= n; i++) for (const z of [l.z0 + BAY.d / 2, l.z1 - BAY.d / 2]) m.box(l.x0 + i * BAY.w, 0.06, z, 0.12, 0.02, BAY.d, white)
  }
  // Wheel stops and chargers
  for (const b of BAYS) { const out = b.a ? 1 : -1; m.box(b.x, 0.06, b.z + out * 2.2, 1.7, 0.14, 0.18, gold) }
  const cars = BAYS.filter((b) => b.full), fleet = cubFleet(cars.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1.05, 1.05, 1.05)
  cars.forEach((b, i) => fleet.set(i, M.compose(new THREE.Vector3(b.x, 0.07, b.z), q.setFromAxisAngle(up, b.a), one))); fleet.done(); root.add(fleet.root)
  // Blue P signs where the lanes reach each car park
  const P = textTexture('P', { w: 128, h: 128, bg: '#1d5fd1' }), words = textTexture('VISITOR PARKING · FREE', { w: 512, h: 72, bg: '#0b2347' })
  for (const [x, z] of [[-659, 661.6], [-613.4, 670.6]]) { m.box(x, 0, z, 0.16, 4.4, 0.16, dark); m.box(x, 2.5, z, 2.5, 1.95, 0.12, navy); for (const s of [1, -1]) { face(P, 1.3, 1.3, x, 3.7, z + s * 0.08, s > 0 ? 0 : Math.PI); face(words, 2.4, 0.34, x, 2.72, z + s * 0.08, s > 0 ? 0 : Math.PI) } }
  // Lamps along the car parks and the drive. Their pools of light come on with the street lamps.
  const lamps: [number, number][] = [[-690, 657], [-676, 657], [-664, 657], [-690, 675], [-676, 675], [-608, 675], [-598, 675], [-651, 690], [-640, 690], [-651, 661], [-729, 648]], pool = new THREE.CircleGeometry(7.5, 20).rotateX(-Math.PI / 2), tint = new Float32Array(pool.attributes.position.count * 3); tint.fill(1, 0, 3); pool.setAttribute('color', new THREE.BufferAttribute(tint, 3))
  const pools = new THREE.InstancedMesh(pool, lampGlow, lamps.length), heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.14, 0.34), new THREE.MeshBasicMaterial({ color: '#fff0c8' }), lamps.length), T = new THREE.Matrix4()
  lamps.forEach(([x, z], i) => { m.box(x, 0, z, 0.14, 5.2, 0.14, dark); pools.setMatrixAt(i, T.makeTranslation(x, 0.1, z)); heads.setMatrixAt(i, T.makeTranslation(x, 5.2, z)) }); pools.computeBoundingSphere(); heads.computeBoundingSphere(); pools.renderOrder = 2; root.add(pools, heads)
  // The gate: two pillars, a beam with the name on both sides, and a gold line
  for (const s of [-1, 1]) { const x = GATE.x + s * GATE.half; m.box(x, 0, GATE.z, 1.4, 7.4, 1.4, white); m.box(x, 0, GATE.z, 1.7, 0.5, 1.7, navy); m.box(x, 7.4, GATE.z, 1.8, 0.3, 1.8, gold); m.box(x + s * 1.5, 0, GATE.z, 1.2, 0.8, 1.2, kerb); m.box(x + s * 1.5, 0.8, GATE.z, 0.9, 0.7, 0.9, C('#4f7f3a')) }
  m.box(GATE.x, 5.6, GATE.z, GATE.half * 2, 1.7, 0.7, navy); m.box(GATE.x, 5.45, GATE.z, GATE.half * 2, 0.15, 0.8, gold)
  const name = textTexture('VENUS TOWER', { w: 1024, h: 120, bg: '#0b2347' }); for (const s of [1, -1]) face(name, 12.4, 1.45, GATE.x, 6.45, GATE.z + s * 0.37, s > 0 ? 0 : Math.PI)
  // The billboard
  const { w, h, y } = BOARD_SIZE, b = GATE_BOARD; for (const s of [-1, 1]) m.box(b.x + s * 3.8, 0, b.z, 0.5, y, 0.5, dark); m.box(b.x, y - 0.2, b.z, w + 0.5, h + 0.4, 0.5, dark); m.box(b.x, y - 0.5, b.z, w + 0.5, 0.15, 1.6, C('#55636f'))
  const art = poster(); for (const s of [1, -1]) face(art, w, h, b.x, y + h / 2, b.z + s * 0.27, s > 0 ? 0 : Math.PI)
  root.add(new THREE.Mesh(m.build(), paint)); return root
}
