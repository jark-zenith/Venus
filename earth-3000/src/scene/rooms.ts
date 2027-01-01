// Draws one floor of a building from its plan: walls, windows, doors, name plates, furniture, staff and the AI host.
import * as THREE from 'three'
import { CAR, CEILING, DOORWAY, type FloorInfo, type FloorPlan, type Interior, type Room, toCity } from '../city/interior'
import { buildCharacter, citizenGeometry, toLook } from './character'
import { Mesher, rng, seedOf, textTexture } from './geometry'
import { poster } from './cinema'
import { paint } from './materials'

const C = (s: string) => new THREE.Color(s), H = CEILING
const LOOK: Record<string, string> = { wood: '#b98a5a', dark: '#4a3326', desk: '#e8e2d6', white: '#eef1f2', chair: '#3d5a73', sofa: '#2f7f86', pot: '#c9b49a', leaf: '#4c8a45', screen: '#10202c', rack: '#23292f', glow: '#58e0c0', bench: '#a7794e', amber: '#e7a83a', metal: '#9aa5ac', rug: '#8d5a52', carpet: '#234a63', board: '#f7f7f2', gold: '#cfa550', seat: '#9c2335', film: '#0c1016' }
const FLOOR: Record<string, string> = { lobby: '#d8d2c6', office: '#9fa9ad', meeting: '#7f93a3', service: '#c9bfae', lab: '#dfe5e6', servers: '#59636b', cafe: '#b98f66', workshop: '#a9a49a', studio: '#8a8398', lounge: '#a3937f', class: '#b5a88f', kitchen: '#d5d9d6', owner: '#6d4a35', control: '#56687a', deck: '#c3b59b', cinema: '#4a3040', closed: '#8b8b88' }
const HOSTS: Record<string, any> = { 'venus-tower': { body: 'female', hairStyle: 'long' }, 'teravex-labs': { body: 'female', hairStyle: 'braids', accessory: 'glasses' }, 'deon-industries': { body: 'male', hairStyle: 'fade', accessory: 'headphones' }, 'pruden-industries': { body: 'female', hairStyle: 'afro' }, 'tech-house': { body: 'female', hairStyle: 'short', accessory: 'headphones' }, 'kito-exchange': { body: 'male', hairStyle: 'short' }, 'artir-networks': { body: 'male', hairStyle: 'fade', accessory: 'glasses' }, 'venus-cinema': { body: 'female', hairStyle: 'afro', accessory: 'glasses' } }

export interface DrawnFloor { root: THREE.Group; /** Slides the lift doors: 0 shut, 1 open. */ doors(open: number): void; /** Text on the lift's floor display. */ display(text: string): void; tick(dt: number): void; dispose(): void }
/** "plate" gives the words on a door, for offices that are rented out. */
export function drawFloor(place: Interior, f: FloorInfo, p: FloorPlan, plate: (room: string) => { text: string; bg?: string } = (text) => ({ text })): DrawnFloor {
  const atir = place.id === 'artir-networks', root = new THREE.Group(), m = new Mesher(), X = p.w / 2, Z = p.d / 2, wallC = C(atir ? '#ffffff' : '#ece7dc'), trim = C(atir ? '#16a34a' : '#5b6b77'), doorC = C('#8a5f3c'), r = rng(Math.floor(seedOf(place.id + f.n) * 1e9)), owned: { dispose(): void }[] = []
  const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, c: THREE.Color) => m.box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, c)
  const add = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0, rx = 0) => { const o = new THREE.Mesh(g, mat); o.position.set(x, y, z); o.rotation.set(rx, ry, 0); root.add(o); owned.push(g, mat); return o }
  const text = (t: string, x: number, y: number, z: number, w: number, h: number, ry: number, bg = '#17324a') => { const map = textTexture(t, { w: 512, h: Math.round((512 * h) / w), bg }); owned.push(map); add(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map }), x, y, z, ry) }

  box(-X, X, -Z, Z, -0.2, -0.01, C('#9b968c')); for (const q of p.rooms) m.flat([[q.x0, q.z0], [q.x1, q.z0], [q.x1, q.z1]], 0.004, C(FLOOR[q.kind])), m.flat([[q.x0, q.z0], [q.x1, q.z1], [q.x0, q.z1]], 0.004, C(FLOOR[q.kind]))
  const tiles = (x0: number, x1: number, z0: number, z1: number, y: number, c: THREE.Color, s: number) => { for (let x = Math.ceil(x0 / s) * s; x < x1; x += s) m.ribbon([[x, z0], [x, z1]], 0.03, y, c); for (let z = Math.ceil(z0 / s) * s; z < z1; z += s) m.ribbon([[x0, z], [x1, z]], 0.03, y, c) }
  tiles(-X, X, -Z, Z, -0.004, C('#847f75'), 1.2); for (const q of p.rooms) if (q.kind !== 'closed') tiles(q.x0, q.x1, q.z0, q.z1, 0.008, C(FLOOR[q.kind]).multiplyScalar(0.86), q.kind === 'lobby' || q.kind === 'deck' ? 1.5 : 1)
  // Walls. The outside ones are mostly glass, so the city shows through.
  for (const w of p.walls) {
    const lengthX = w.x1 - w.x0 > w.z1 - w.z0, outside = lengthX ? Math.abs(Math.abs((w.z0 + w.z1) / 2) - Z) < 0.35 : Math.abs(Math.abs((w.x0 + w.x1) / 2) - X) < 0.02
    if (!outside) { box(w.x0, w.x1, w.z0, w.z1, 0, H, wallC); box(w.x0 - 0.01, w.x1 + 0.01, w.z0 - 0.01, w.z1 + 0.01, 0, 0.12, trim); continue }
    const l = lengthX ? w.x1 - w.x0 : w.z1 - w.z0; if (l < 2.6 && w.z0 > Z) continue // the front door is drawn below
    box(w.x0, w.x1, w.z0, w.z1, 0, 0.75, wallC); box(w.x0, w.x1, w.z0, w.z1, 2.75, H, wallC); const n = Math.max(1, Math.round(l / 2.8))
    for (let i = 0; i <= n; i++) { const t = (l * i) / n; if (lengthX) box(Math.max(w.x0, w.x0 + t - 0.06), Math.min(w.x1, w.x0 + t + 0.06), w.z0, w.z1, 0.75, 2.75, trim); else box(w.x0, w.x1, Math.max(w.z0, w.z0 + t - 0.06), Math.min(w.z1, w.z0 + t + 0.06), 0.75, 2.75, trim) }
  }
  const sign = (q: Room) => {
    const d = q.door!, out = d.z > (q.z0 + q.z1) / 2 ? 1 : -1, a = d.x - DOORWAY / 2, b = d.x + DOORWAY / 2, shut = q.kind === 'closed'
    if (!shut) { box(a, b, d.z - 0.1, d.z + 0.1, 2.3, H, wallC); box(a - 0.02, a + 0.06, d.z - out * 1.5, d.z - out * 0.1, 0, 2.25, doorC) } // the door stands open into the room
    else { box(a + 0.1, b - 0.1, d.z + out * 0.1, d.z + out * 0.15, 0, 2.25, doorC); box(b - 0.4, b - 0.25, d.z + out * 0.15, d.z + out * 0.2, 1, 1.08, C(LOOK.gold)) }
    for (const x of [a, b]) box(x - 0.07, x + 0.07, d.z - 0.14, d.z + 0.14, 0, 2.32, trim); box(a, b, d.z - 0.14, d.z + 0.14, 2.25, 2.36, trim)
    const words = plate(q.name); text(words.text, d.x, 2.68, d.z + out * 0.16, Math.min(2.9, q.x1 - q.x0 - 0.4), 0.42, out > 0 ? 0 : Math.PI, shut ? '#5a5f66' : words.bg ?? '#17324a')
  }
  for (const q of p.rooms) if (q.door) sign(q)
  for (const q of p.rooms) if (q.name === 'Stairs') { // seen from the corridor
    const c = (q.x0 + q.x1) / 2, z = q.z1 + 0.1; for (let i = 0; i < 7; i++) box(c - 1.1, c + 1.1, z + 0.02, z + 0.06, i * 0.3, i * 0.3 + 0.16, C(i % 2 ? '#c9b49a' : '#a3937f')); text('Stairs', c, 2.65, z + 0.08, 2, 0.42, 0, '#1c7c8c')
  }
  // The lift: a lined car with a handrail, buttons and a display, and two doors that slide apart.
  const leaves: [THREE.Mesh, number][] = []; let show = (_: string) => {}
  if (p.lift) {
    const { x: c, z } = p.lift, d = CAR.door / 2, a = c - CAR.w / 2, b = c + CAR.w / 2, back = z - CAR.d, steel = C('#c3ccd2'), warm = C('#a9825a'), rail = C('#5b6b77')
    box(c - d, c + d, z - 0.1, z + 0.1, 2.3, H, wallC); for (const s of [-1, 1]) box(c + s * d - 0.07, c + s * d + 0.07, z - 0.13, z + 0.13, 0, 2.34, rail); box(c - d, c + d, z - 0.13, z + 0.13, 2.28, 2.4, rail)
    box(a + 0.1, b - 0.1, back + 0.1, z - 0.24, 0.006, 0.02, C('#3b4650')); box(c - 1.1, c + 1.1, back + 0.3, z - 0.5, 0.02, 0.03, C('#6d5140')); box(a + 0.12, b - 0.12, back + 0.1, back + 0.14, 0.12, 2.6, warm); box(b - 0.15, b - 0.1, back + 0.14, z - 0.3, 0.12, 2.6, warm)
    for (const y of [0.95, 1.02]) box(a + 0.2, b - 0.2, back + 0.17, back + 0.21, y, y + 0.03, steel); box(b - 0.21, b - 0.17, back + 0.3, z - 1, 0.95, 1.05, steel); box(a + 0.1, b - 0.1, back + 0.1, z - 0.24, 2.66, 2.72, C('#e9e4d8'))
    box(b - 0.18, b - 0.14, z - 0.85, z - 0.45, 0.95, 1.65, steel); for (let i = 0; i < 10; i++) box(b - 0.2, b - 0.18, z - 0.78 + (i % 2) * 0.17, z - 0.68 + (i % 2) * 0.17, 1.02 + (i >> 1) * 0.12, 1.1 + (i >> 1) * 0.12, C('#ffd98a')); box(c + d + 0.22, c + d + 0.36, z + 0.1, z + 0.13, 1.05, 1.35, steel)
    const door = new THREE.BoxGeometry(d, 2.26, 0.05), face = new THREE.MeshLambertMaterial({ color: '#b9c3c9' }); for (const s of [-1, 1]) leaves.push([add(door, face, c + (s * d) / 2, 1.14, z - 0.17), c + (s * d) / 2])
    const pad = document.createElement('canvas'); pad.width = 256; pad.height = 80; const pen = pad.getContext('2d')!, map = new THREE.CanvasTexture(pad), glass = new THREE.MeshBasicMaterial({ map }); map.colorSpace = THREE.SRGBColorSpace; owned.push(map); let was = ''
    show = (t) => { if (t === was) return; was = t; pen.fillStyle = '#071019'; pen.fillRect(0, 0, 256, 80); pen.fillStyle = '#ffb648'; pen.font = '700 54px "Trebuchet MS", system-ui, sans-serif'; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillText(t, 128, 43); map.needsUpdate = true }
    add(new THREE.PlaneGeometry(1, 0.31), glass, c, 2.6, z + 0.12); add(new THREE.PlaneGeometry(1, 0.31), glass, c, 2.5, z - 0.21, Math.PI); show(f.label)
  }
  if (!p.rooms.some((q) => q.name === 'Stairs') && p.spots.some((s) => s.kind === 'stairs')) { const s = p.spots.find((q) => q.kind === 'stairs')!; for (let i = 0; i < 6; i++) box(s.x - 0.9 + i * 0.3, s.x - 0.6 + i * 0.3, s.z - 0.8, s.z + 0.1, 0, 0.12, C('#a3937f')); text('Stairs', s.x, 2.3, -Z + 0.14, 1.4, 0.36, 0, '#1c7c8c') }
  if (f.n === 0) { for (const s of [-1, 1]) box(s * 1.1 - 0.08, s * 1.1 + 0.08, Z - 0.12, Z + 0.12, 0, 2.6, trim); box(-1.1, 1.1, Z - 0.1, Z + 0.1, 2.4, H, wallC); text('Way out', 0, 2.75, Z - 0.13, 1.5, 0.34, Math.PI, '#1f7a4a') }
  if (f.n === 0 && p.rooms.some((q) => q.kind === 'lobby' || q.kind === 'cafe')) text(atir ? 'ATIR Network · Connect, Browse, Enjoy' : f.name, 0, 2.62, p.rooms.find((q) => q.kind === 'lobby' || !q.door)!.z0 + 0.16, atir ? 6.4 : 4.4, 0.6, 0, atir ? '#0f6b35' : '#0b2347')

  for (const q of p.furniture) { const c = C(atir && q.look === 'carpet' ? '#0f6b35' : LOOK[q.look] ?? '#999'); if (q.look === 'chair' || q.look === 'seat') { box(q.x0, q.x1, q.z0, q.z1, 0.36, 0.48, c); box(q.x0 + 0.2, q.x1 - 0.2, q.z0 + 0.2, q.z1 - 0.2, 0, 0.36, trim); box(q.x0, q.x1, q.z1 - 0.07, q.z1, 0.48, q.h, c) } else if (q.look === 'wood' && q.h > 0.6) { box(q.x0, q.x1, q.z0, q.z1, q.h - 0.07, q.h, c); for (const x of [q.x0, q.x1 - 0.08]) for (const z of [q.z0, q.z1 - 0.08]) box(x, x + 0.08, z, z + 0.08, 0, q.h - 0.07, trim) } else box(q.x0, q.x1, q.z0, q.z1, (q.y ?? 0) + 0.006, (q.y ?? 0) + q.h, c) }
  for (const q of p.furniture) if (q.look === 'film') { const map = poster(1024, Math.round((1024 * (q.h - 0.12)) / (q.x1 - q.x0 - 0.16)), 'Press play'); owned.push(map); add(new THREE.PlaneGeometry(q.x1 - q.x0 - 0.16, q.h - 0.12), new THREE.MeshBasicMaterial({ map }), (q.x0 + q.x1) / 2, (q.y ?? 0) + q.h / 2, q.z1 + 0.02) }
  const glow = new Mesher(); for (const q of p.furniture) if (q.look === 'screen') glow.box((q.x0 + q.x1) / 2, (q.y ?? 0) + 0.05, (q.z0 + q.z1) / 2, Math.max(0.05, q.x1 - q.x0 - 0.08), q.h - 0.1, q.z1 - q.z0 + 0.02, C(r() < 0.5 ? '#6fb7d6' : '#8fd0b4'))
  const lamps = new Mesher(); for (const q of p.rooms) { const nx = Math.max(1, Math.round((q.x1 - q.x0) / 5)), nz = Math.max(1, Math.round((q.z1 - q.z0) / 5)); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = q.x0 + ((i + 0.5) * (q.x1 - q.x0)) / nx, z = q.z0 + ((j + 0.5) * (q.z1 - q.z0)) / nz; lamps.polygon([[x - 0.8, z - 0.15], [x + 0.8, z - 0.15], [x + 0.8, z + 0.15], [x - 0.8, z + 0.15]], 0, C('#fff6dd')) } }
  const plain = new THREE.MeshBasicMaterial({ vertexColors: true }), solid = m.build(), lit = glow.build(), light = lamps.build(); owned.push(solid, lit, light, plain); root.add(new THREE.Mesh(solid, paint), new THREE.Mesh(lit, plain))
  add(new THREE.PlaneGeometry(p.w, p.d), new THREE.MeshBasicMaterial({ color: '#d9d6cd' }), 0, H, 0, 0, Math.PI / 2)
  const under = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }); owned.push(under); const lampsUp = new THREE.Mesh(light, under); lampsUp.position.y = H - 0.02; root.add(lampsUp)
  const pane = new THREE.MeshBasicMaterial({ color: '#bfe0ee', transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })
  for (const [w, x, z, ry] of [[p.w, 0, Z, 0], [p.w, 0, -Z, 0], [p.d, X, 0, Math.PI / 2], [p.d, -X, 0, Math.PI / 2]] as const) add(new THREE.PlaneGeometry(w, 2), pane, x, 1.75, z, ry)

  // People at work, standing where there is room
  const free = (x: number, z: number) => p.furniture.every((q) => q.soft || x < q.x0 - 0.4 || x > q.x1 + 0.4 || z < q.z0 - 0.4 || z > q.z1 + 0.4), spots: [number, number, number][] = []
  for (const q of p.rooms) if (q.kind !== 'closed' && r() < 0.62) for (let k = 0; k < 14; k++) { const x = q.x0 + 0.7 + r() * (q.x1 - q.x0 - 1.4), z = q.z0 + 0.7 + r() * (q.z1 - q.z0 - 1.4); if (free(x, z) && !(q.door && Math.hypot(x - q.door.x, z - q.door.z) < 2) && Math.abs(x) + Math.abs(z - Z) > 4 && Math.hypot(x - p.landing[0], z - p.landing[1]) > 2) { spots.push([x, z, r() * 6.3]); break } }
  const M = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1)
  for (const [i, b] of (['female', 'male'] as const).entries()) { const mine = spots.filter((_, k) => k % 2 === i); if (!mine.length) continue; const g = citizenGeometry(b), o = new THREE.InstancedMesh(g, paint, mine.length); mine.forEach(([x, z, a], k) => o.setMatrixAt(k, M.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(up, a), one))); owned.push(g, o); root.add(o) }
  const host = p.host && buildCharacter(toLook(HOSTS[p.host.id] ?? {})); if (host) { host.root.position.set(p.host!.x, 0, p.host!.z); root.add(host.root) }

  const [x, z] = toCity(place, f.cx, f.cz); root.position.set(x, f.y, z); root.rotation.y = place.turn
  return { root, doors: (k) => leaves.forEach(([o, x], i) => { o.position.x = x + (i ? 1 : -1) * k * (CAR.door / 2 - 0.02) }), display: show, tick: (dt) => host?.animate(0, false, dt), dispose() { owned.forEach((o) => o.dispose()); host?.dispose() } }
}
