// Venus Citizens, from the owner's character sheet: a woman of 170 cm and a man of 180 cm in the Deon Industries smart uniform.
// Skin, hair, clothes and accessories can all be changed by the player.
import * as THREE from 'three'
import { painted } from './geometry'
import { skin } from './materials'
import { canvasTexture, drawLogo } from './logos'

export const BODIES = ['female', 'male'] as const, OUTFITS = ['uniform', 'own colours'] as const, HAIR = ['braids', 'fade', 'short', 'afro', 'long', 'none'] as const, EXTRAS = ['none', 'glasses', 'cap', 'headphones'] as const
export interface Appearance { body: (typeof BODIES)[number]; outfit: (typeof OUTFITS)[number]; skin: string; hair: string; top: string; bottom: string; shoes: string; hairStyle: (typeof HAIR)[number]; accessory: (typeof EXTRAS)[number] }
export const DEFAULT_LOOK: Appearance = { body: 'female', outfit: 'uniform', skin: '#8f5a3a', hair: '#1d1512', top: '#1f7a8c', bottom: '#2b3245', shoes: '#f0ede6', hairStyle: 'braids', accessory: 'none' }
const HEX = /^#[0-9a-f]{6}$/i
/** Accepts whatever is stored and returns a safe, complete look. */
export function toLook(v: any): Appearance {
  const o = { ...DEFAULT_LOOK }, one = <T extends string>(all: readonly T[], x: any, d: T) => (all.includes(x) ? (x as T) : d)
  for (const k of ['skin', 'hair', 'top', 'bottom', 'shoes'] as const) if (HEX.test(v?.[k])) o[k] = v[k]
  o.body = one(BODIES, v?.body, o.body); o.outfit = one(OUTFITS, v?.outfit, o.outfit); o.accessory = one(EXTRAS, v?.accessory, o.accessory)
  o.hairStyle = one(HAIR, v?.hairStyle, o.body === 'male' ? 'fade' : 'braids')
  return o
}

/** Smooth skin over oval rings [height, half-width, half-depth, forward shift]. The picture wraps round it with the front in the middle. */
function loft(rings: number[][], seg = 24) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], y0 = rings[0][0], y1 = rings[rings.length - 1][0], w = seg + 1
  for (const [y, a, b, z = 0] of rings) for (let i = 0; i <= seg; i++) { const t = (i / seg) * Math.PI * 2 - Math.PI; pos.push(Math.sin(t) * a, y, Math.cos(t) * b + z); uv.push(i / seg, (y - y0) / (y1 - y0)) }
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < seg; i++) { const a = k * w + i; idx.push(a, a + 1, a + w + 1, a, a + w + 1, a + w) }
  for (const [k, up] of [[0, 0], [rings.length - 1, 1]]) { const c = pos.length / 3, [y, , , z = 0] = rings[k]; pos.push(0, y, z); uv.push(0.5, up); for (let i = 0; i < seg; i++) up ? idx.push(c, k * w + i, k * w + i + 1) : idx.push(c, k * w + i + 1, k * w + i) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals()
  const n = g.attributes.normal; for (let k = 0; k < rings.length; k++) { const a = k * w, b = a + seg, v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z) }
  return g
}
/** Adds points between rings so shapes curve instead of kinking. */
const smooth = (all: number[][]) => all.map(([y, a, b, z = 0]) => [y, a, b, z]).flatMap((p, i, r) => { const n = r[i + 1]; if (!n) return [p]; const a = r[Math.max(0, i - 1)], b = r[Math.min(r.length - 1, i + 2)]; return [p, p.map((v, k) => (k ? (9 * (v + n[k]) - a[k] - b[k]) / 16 : (v + n[k]) / 2))] })

const BLACK = '#14161c', WHITE = '#e9ecf1', GOLD = '#e3a62f', BLUE = '#2f7bff'
type Ctx = CanvasRenderingContext2D
const shape = (c: Ctx, p: number[][], fill: string, edge?: string, w = 7) => { c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fillStyle = fill; c.fill(); if (edge) { c.strokeStyle = edge; c.lineWidth = w; c.lineJoin = 'round'; c.stroke() } }
const line = (c: Ctx, p: number[][], s: string, w: number) => { c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.strokeStyle = s; c.lineWidth = w; c.lineJoin = c.lineCap = 'round'; c.stroke() }
const wraps = (c: Ctx, W: number, f: () => void) => { for (const d of [-W, 0, W]) { c.save(); c.translate(d, 0); f(); c.restore() } }
const brand = (c: Ctx, x: number, y: number, s: number) => { drawLogo(c, 'D', x, y, s, { ring: true }); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `700 ${s * 0.27}px "Trebuchet MS", system-ui, sans-serif`; c.fillText('DEON', x, y + s * 0.68); c.font = `700 ${s * 0.17}px "Trebuchet MS", system-ui, sans-serif`; c.fillText('INDUSTRIES', x, y + s * 0.88) }

/** Jacket and belt. The picture covers hips to neck: 1024 wide (front at 512), 768 high. */
const jacket = () => canvasTexture(1024, 768, (c) => {
  c.fillStyle = BLACK; c.fillRect(0, 0, 1024, 768)
  for (const s of [-1, 1]) wraps(c, 1024, () => { // white side panels that sweep up over the shoulder
    const X = (d: number) => 512 + s * d; shape(c, [[X(196), 470], [X(172), 340], [X(150), 250], [X(118), 170], [X(100), 90], [X(330), 90], [X(345), 190], [X(318), 330], [X(300), 470]], WHITE, GOLD); shape(c, [[X(262), 90], [X(335), 90], [X(345), 180], [X(300), 200]], GOLD); line(c, [[X(110), 480], [X(125), 360], [X(98), 240], [X(84), 120]], BLUE, 5)
  })
  line(c, [[512, 40], [512, 500]], '#5d6675', 5); line(c, [[518, 40], [518, 500]], BLUE, 2)
  brand(c, 586, 212, 62); drawLogo(c, 'D', 440, 214, 34); wraps(c, 1024, () => brand(c, 0, 190, 170))
  c.fillStyle = '#0c0d11'; c.fillRect(0, 498, 1024, 50); c.fillStyle = WHITE; for (const x of [110, 330, 640, 860]) c.fillRect(x, 502, 60, 42); line(c, [[0, 498], [1024, 498]], GOLD, 6); line(c, [[0, 548], [1024, 548]], GOLD, 6)
  c.fillStyle = GOLD; c.fillRect(470, 494, 84, 58); c.fillStyle = '#17130a'; c.fillRect(478, 501, 68, 44); drawLogo(c, 'D', 512, 523, 36, { color: '#ffd977' })
})
/** Trousers: outer side at x = 512 + 128 * side. */
const trousers = (s: number, low: boolean) => canvasTexture(512, 512, (c) => {
  c.fillStyle = BLACK; c.fillRect(0, 0, 512, 512); const X = (d: number) => 256 + s * (128 + d)
  if (!low) { shape(c, [[X(-10), 0], [X(46), 0], [X(34), 190], [X(4), 420], [X(-14), 200]], WHITE, GOLD, 8); shape(c, [[X(10), 60], [X(34), 60], [X(26), 240], [X(8), 330]], GOLD); line(c, [[X(-34), 0], [X(-40), 200], [X(-14), 430], [X(-6), 512]], BLUE, 14) }
  else { line(c, [[X(-6), 0], [X(22), 160], [X(4), 330]], BLUE, 16); shape(c, [[X(24), 60], [X(40), 170], [X(16), 330], [X(28), 170]], WHITE, GOLD, 6); c.fillStyle = WHITE; c.fillRect(0, 418, 512, 94); c.fillStyle = BLACK; c.fillRect(190, 418, 132, 94); c.fillStyle = GOLD; c.fillRect(0, 408, 512, 14); c.fillRect(0, 470, 512, 10) }
})
const sleeve = (s: number, low: boolean, skin: string) => canvasTexture(256, 256, (c) => {
  c.fillStyle = BLACK; c.fillRect(0, 0, 256, 256); const X = (d: number) => 128 + s * (64 + d)
  if (!low) { shape(c, [[X(-34), 0], [X(40), 0], [X(24), 120], [X(-4), 170]], WHITE, GOLD, 6); line(c, [[X(-26), 150], [X(4), 220], [X(20), 256]], GOLD, 10) }
  else { shape(c, [[X(-22), 0], [X(26), 0], [X(20), 100], [X(-10), 110]], WHITE, GOLD, 6); line(c, [[X(-34), 0], [X(-24), 130]], BLUE, 6); c.fillStyle = GOLD; c.fillRect(0, 146, 256, 8); c.fillStyle = skin; c.fillRect(0, 154, 256, 102) }
})
const shade = (hex: string, k: number) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`
/** The face, painted. The centre of the picture is the front of the head. */
const face = (a: Appearance) => canvasTexture(1024, 512, (c) => {
  const her = a.body === 'female', dark = shade(a.skin, 0.55); c.fillStyle = a.skin; c.fillRect(0, 0, 1024, 512)
  const soft = (x: number, y: number, rx: number, ry: number, col: string, k: number) => { c.save(); c.translate(x, y); c.scale(rx, ry); const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, col); g.addColorStop(1, `${col}00`); c.globalAlpha = k; c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore() }
  if (a.hairStyle === 'fade') { const g = c.createLinearGradient(0, 90, 0, 290); g.addColorStop(0, a.hair); g.addColorStop(1, `${a.hair}00`); c.fillStyle = g; c.fillRect(0, 60, 372, 240); c.fillRect(652, 60, 372, 240) }
  soft(512, 330, 40, 26, dark, 0.35)
  for (const s of [-1, 1]) {
    const x = 512 + s * 66, y = 236; soft(x, y - 6, 52, 34, dark, 0.55); soft(x + s * 26, 318, 44, 34, shade(a.skin, 1.35), 0.4)
    c.fillStyle = '#f4f1ec'; c.beginPath(); c.moveTo(x - 32, y + 2); c.quadraticCurveTo(x, y - 24, x + 32, y - (s > 0 ? 4 : -2)); c.quadraticCurveTo(x, y + 20, x - 32, y + 2); c.fill()
    c.fillStyle = '#4a2a17'; c.beginPath(); c.arc(x, y - 1, 11.5, 0, 7); c.fill(); c.fillStyle = '#0a0605'; c.beginPath(); c.arc(x, y - 1, 5.5, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(x + 4, y - 5, 2.8, 0, 7); c.fill()
    c.strokeStyle = '#120b09'; c.lineWidth = her ? 7 : 4.5; c.lineCap = 'round'; c.beginPath(); c.moveTo(x - 33, y + (s > 0 ? 3 : 0)); c.quadraticCurveTo(x, y - 25, x + 33, y + (s > 0 ? 0 : 3)); if (her) c.lineTo(x + s * 42 + (s > 0 ? 0 : 0), y - 12); c.stroke()
    c.strokeStyle = a.hairStyle === 'none' ? '#1d1512' : shade(a.hair, 0.8); c.lineWidth = her ? 9 : 13; c.beginPath(); c.moveTo(x - s * 32, y - 38); c.quadraticCurveTo(x + s * 14, y - (her ? 58 : 50), x + s * 42, y - 34); c.stroke()
    c.fillStyle = shade(a.skin, 0.4); c.beginPath(); c.ellipse(512 + s * 12, 322, 6, 3.6, 0, 0, 7); c.fill()
  }
  const lip = her ? '#8c3038' : shade(a.skin, 0.68), y = 372; c.fillStyle = lip; c.beginPath(); c.moveTo(470, y); c.quadraticCurveTo(496, y - 17, 512, y - 9); c.quadraticCurveTo(528, y - 17, 554, y); c.quadraticCurveTo(512, y + 27, 470, y); c.fill(); line(c, [[474, y], [512, y + 3], [550, y]], shade(lip, 0.45), 3)
})

export function buildCharacter(a: Appearance) {
  const her = a.body === 'female', smart = a.outfit === 'uniform', root = new THREE.Group(), body = new THREE.Group(); root.add(body); root.scale.setScalar(her ? 0.92 : 0.97)
  const mat = (color: string) => new THREE.MeshLambertMaterial({ color }), pic = (map: THREE.Texture) => new THREE.MeshLambertMaterial({ map })
  const M = { skin: skin(mat(a.skin)), hair: mat(a.hair), top: mat(a.top), bottom: mat(a.bottom), shoes: mat(smart ? BLACK : a.shoes), sole: mat('#f2f3f5'), dark: mat('#15181d'), gold: mat(GOLD), blue: mat(BLUE), cap: mat(smart ? BLACK : a.top) }
  const add = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); p.add(o); return o }

  // Torso with belt, stand-up collar and neck
  const torso = her
    ? [[0.8, 0.09, 0.085], [0.86, 0.165, 0.128, -0.012], [0.93, 0.19, 0.142, -0.016], [1, 0.172, 0.122, -0.008], [1.09, 0.132, 0.098], [1.17, 0.142, 0.105, 0.004], [1.27, 0.168, 0.13, 0.016], [1.35, 0.176, 0.118, 0.01], [1.42, 0.168, 0.09], [1.47, 0.1, 0.07], [1.5, 0.066, 0.064]]
    : [[0.8, 0.09, 0.085], [0.87, 0.158, 0.118], [0.95, 0.164, 0.12], [1.05, 0.156, 0.112], [1.15, 0.172, 0.116, 0.004], [1.27, 0.202, 0.134, 0.01], [1.36, 0.214, 0.126, 0.004], [1.43, 0.194, 0.098], [1.48, 0.108, 0.078], [1.51, 0.072, 0.07]]
  add(body, loft(smooth(torso), 32), smart ? pic(jacket()) : M.top); if (!smart) add(body, loft([[0.798, 0.092, 0.087], [0.862, 0.168, 0.131, -0.012], [0.94, 0.193, 0.145, her ? -0.016 : 0], [1, 0.176, 0.126, her ? -0.008 : 0]], 28), M.bottom)
  add(body, loft([[1.44, 0.062, 0.062], [1.6, 0.056, 0.06, 0.008]], 16), M.skin)
  if (smart) { add(body, loft([[1.465, 0.09, 0.082], [1.545, 0.076, 0.076, 0.006]], 20), M.dark); add(body, loft([[1.54, 0.079, 0.079, 0.006], [1.55, 0.079, 0.079, 0.006]], 20), M.gold) }

  const head = new THREE.Group(); head.position.set(0, 1.71, 0.012); body.add(head)
  add(head, loft(smooth([[-0.155, 0.026, 0.028, 0.058], [-0.135, 0.054, 0.062, 0.036], [-0.09, 0.08, 0.098, 0.014], [-0.03, 0.095, 0.115, 0.004], [0.03, 0.1, 0.122, -0.002], [0.09, 0.096, 0.118, -0.006], [0.135, 0.072, 0.092, -0.01], [0.16, 0.024, 0.03, -0.012]]).map((r) => (her ? r : [r[0], r[1] * 1.06, r[2] * 1.02, r[3]])), 32), skin(pic(face(a))))
  add(head, new THREE.SphereGeometry(0.017, 10, 8), M.skin, 0, -0.045, 0.122).scale.set(0.95, 0.8, 1); add(head, new THREE.CapsuleGeometry(0.0085, 0.05, 3, 8), M.skin, 0, -0.018, 0.118).rotation.x = -0.18
  for (const s of [-1, 1]) add(head, new THREE.SphereGeometry(0.026, 10, 8), M.skin, s * (her ? 0.098 : 0.104), -0.015, -0.008).scale.set(0.45, 1.15, 0.8)

  const tail = new THREE.Group(), dome = (r: number, cut: number, y: number, z: number, m: THREE.Material = M.hair) => { const o = add(head, new THREE.SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, cut), m, 0, y, z); return o }
  if (a.hairStyle === 'braids') { // cornrows drawn up into a high ponytail of long braids with gold beads
    const cap = dome(0.13, 1.62, 0.028, -0.014); cap.scale.set(0.83, 1.08, 0.98); cap.rotation.x = -0.38
    const rows: [THREE.BufferGeometry, string][] = [], hair = a.hair, curve = (p: number[][], r: number, n = 14) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map((v) => new THREE.Vector3(v[0], v[1], v[2]))), n, r, 5)
    for (let i = -4; i <= 4; i++) { const t = i * 0.3, x = Math.sin(t) * 0.099, z = Math.cos(t) * 0.112; rows.push([curve([[x, 0.075 - Math.abs(i) * 0.012, z], [x * 0.86, 0.142 - Math.abs(i) * 0.006, z * 0.52], [x * 0.3, 0.188, -0.05]], 0.0095, 10), i % 3 ? hair : shade(hair, 1.5)]) }
    for (const s of [-1, 1]) rows.push([curve([[s * 0.06, 0.1, 0.1], [s * 0.096, 0.02, 0.092], [s * 0.1, -0.1, 0.07], [s * 0.097, -0.19, 0.062]], 0.005), hair])
    add(head, painted(rows), new THREE.MeshLambertMaterial({ vertexColors: true }))
    tail.position.set(0, 0.185, -0.055); head.add(tail); const knot = add(tail, new THREE.TorusGeometry(0.036, 0.024, 8, 18), M.hair); knot.rotation.x = 1.1; add(tail, new THREE.SphereGeometry(0.043, 14, 10), M.hair, 0, 0.026, -0.008); const band = add(tail, new THREE.TorusGeometry(0.036, 0.009, 6, 18), M.gold, 0, -0.004, -0.018); band.rotation.x = 0.9
    const long: [THREE.BufferGeometry, string][] = []
    for (let i = 0; i < 22; i++) { const u = ((i % 11) / 10 - 0.5) * 2, back = i > 10 ? 1 : 0, x = u * 0.075, end = -0.66 - (i * 7 % 5) * 0.018; long.push([curve([[x * 0.25, 0.02, -0.02], [x * 0.7, 0.012 - Math.abs(u) * 0.03, -0.075 - back * 0.02], [x, -0.17, -0.105 - back * 0.026], [x * 1.12, -0.42, -0.1 - back * 0.026], [x, end, -0.092 - back * 0.02]], 0.0105, 22), i % 4 === 1 ? shade(hair, 2.1) : i % 2 ? hair : shade(hair, 1.4)]); if (i % 3 === 0) for (const y of [-0.12, -0.36, end + 0.05]) { const g = new THREE.CylinderGeometry(0.0135, 0.0135, 0.02, 7); g.translate(x * 1.06, y, -0.103 - back * 0.026); long.push([g, GOLD]) } }
    add(tail, painted(long), new THREE.MeshLambertMaterial({ vertexColors: true }))
  }
  if (a.hairStyle === 'fade') { const curls: [THREE.BufferGeometry, string][] = []; for (let i = 0; i < 90; i++) { const k = 1 - (i / 90) * 0.72, t = i * 2.39996, q = Math.sqrt(1 - k * k), g = new THREE.IcosahedronGeometry(0.021, 0); g.translate(Math.sin(t) * q * 0.102, 0.052 + k * 0.118, Math.cos(t) * q * 0.12 - 0.01); curls.push([g, i % 3 ? a.hair : shade(a.hair, 1.5)]) } add(head, painted(curls), new THREE.MeshLambertMaterial({ vertexColors: true })); dome(0.12, 1.15, 0.05, -0.012).scale.set(0.9, 1.02, 1.04) }
  if (a.hairStyle === 'short') dome(0.13, 1.42, 0.034, -0.018).scale.set(0.86, 1.08, 1.02)
  if (a.hairStyle === 'afro') add(head, new THREE.IcosahedronGeometry(0.19, 3), M.hair, 0, 0.09, -0.05)
  if (a.hairStyle === 'long') { dome(0.132, 1.5, 0.034, -0.02).scale.set(0.88, 1.08, 1.02); add(head, loft(smooth([[-0.3, 0.07, 0.02, -0.1], [-0.18, 0.108, 0.045, -0.085], [-0.02, 0.112, 0.07, -0.06], [0.1, 0.09, 0.07, -0.05]])), M.hair) }
  if (her && smart) for (const s of [-1, 1]) { const o = add(head, new THREE.TorusGeometry(0.019, 0.0048, 6, 16), M.gold, s * 0.106, -0.068, 0); o.scale.y = 1.35; o.rotation.y = 0.5 * s }
  if (a.accessory === 'glasses') { for (const s of [-1, 1]) add(head, new THREE.TorusGeometry(0.029, 0.0045, 6, 20), M.dark, s * 0.04, 0.012, 0.124); add(head, new THREE.BoxGeometry(0.024, 0.005, 0.005), M.dark, 0, 0.018, 0.127) }
  if (a.accessory === 'cap') { dome(0.137, 1.4, 0.05, -0.014, M.cap).scale.set(0.9, 1.05, 1.02); add(head, new THREE.BoxGeometry(0.15, 0.012, 0.11), M.cap, 0, 0.078, 0.155).rotation.x = 0.16 }
  if (a.accessory === 'headphones') { add(head, new THREE.TorusGeometry(0.125, 0.012, 6, 24, Math.PI), M.dark, 0, 0.045, -0.01).scale.y = 1.15; for (const s of [-1, 1]) add(head, new THREE.CylinderGeometry(0.036, 0.036, 0.03, 16), M.dark, s * 0.118, -0.012, -0.008).rotation.z = Math.PI / 2 }

  if (smart) { // blue lanyard and Deon ID badge
    const z = her ? 0.153 : 0.149; for (const s of [-1, 1]) add(body, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.066, 1.5, 0.05), new THREE.Vector3(s * 0.05, 1.42, 0.1), new THREE.Vector3(s * 0.03, 1.3, z), new THREE.Vector3(0, 1.17, z - 0.012)]), 12, 0.005, 5), M.blue)
    add(body, new THREE.BoxGeometry(0.052, 0.074, 0.006), M.gold, 0, 1.13, z - 0.022); add(body, new THREE.PlaneGeometry(0.046, 0.068), pic(canvasTexture(128, 192, (c) => { c.fillStyle = '#0d1017'; c.fillRect(0, 0, 128, 192); brand(c, 64, 78, 80) })), 0, 1.13, z - 0.0185)
  }

  const shoe = () => { const g = new THREE.Group(), up = loft([[0, 0.042, 0.115, 0.045], [0.03, 0.044, 0.116, 0.044], [0.06, 0.042, 0.1, 0.03], [0.09, 0.04, 0.066, 0.004], [0.15, 0.044, 0.052, 0]], 18); add(g, up, M.shoes); add(g, loft([[-0.022, 0.046, 0.122, 0.047], [0.006, 0.048, 0.125, 0.047]], 18), M.sole)
    if (smart) { for (const s of [-1, 1]) { const o = add(g, new THREE.BoxGeometry(0.004, 0.018, 0.12), M.sole, s * 0.043, 0.036, 0.03); o.rotation.x = 0.28 } for (let i = 0; i < 3; i++) add(g, new THREE.BoxGeometry(0.044, 0.006, 0.008), M.blue, 0, 0.082 + i * 0.022, 0.082 - i * 0.017); add(g, loft([[0.146, 0.047, 0.055], [0.158, 0.047, 0.055]], 18), M.gold) } return g }
  const T = her ? [[-0.44, 0.052, 0.056], [-0.36, 0.059, 0.064], [-0.2, 0.079, 0.084], [-0.06, 0.094, 0.1], [0.04, 0.086, 0.096]] : [[-0.44, 0.058, 0.062], [-0.36, 0.064, 0.068], [-0.2, 0.08, 0.086], [-0.06, 0.09, 0.096], [0.04, 0.082, 0.09]]
  const S = her ? [[-0.4, 0.036, 0.04], [-0.3, 0.041, 0.046], [-0.14, 0.055, 0.063, -0.01], [-0.04, 0.052, 0.056], [0.03, 0.05, 0.054]] : [[-0.4, 0.043, 0.046], [-0.3, 0.05, 0.054], [-0.14, 0.061, 0.067, -0.008], [-0.04, 0.058, 0.062], [0.03, 0.056, 0.06]]
  const legs = [-1, 1].map((s) => {
    const hip = new THREE.Group(), knee = new THREE.Group(); hip.position.set(s * 0.092, 0.88, 0); body.add(hip); add(hip, loft(smooth(T)), smart ? pic(trousers(s, false)) : M.bottom)
    knee.position.y = -0.42; hip.add(knee); add(knee, loft(smooth(S)), smart ? pic(trousers(s, true)) : M.bottom); const f = shoe(); f.position.y = -0.438; knee.add(f); return { hip, knee }
  })
  const k = her ? 0.86 : 1.06, reach = her ? 0.185 : 0.222
  const arms = [-1, 1].map((s) => {
    const hip = new THREE.Group(), knee = new THREE.Group(); hip.position.set(s * reach, 1.4, 0); body.add(hip); add(hip, loft(smooth([[-0.3, 0.036 * k, 0.038 * k], [-0.2, 0.044 * k, 0.047 * k], [-0.08, 0.052 * k, 0.056 * k], [0, 0.054 * k, 0.058 * k], [0.045, 0.03 * k, 0.036 * k]]), 18), smart ? pic(sleeve(s, false, a.skin)) : M.top)
    knee.position.y = -0.28; hip.add(knee); add(knee, loft(smooth([[-0.26, 0.022 * k, 0.026 * k], [-0.16, 0.031 * k, 0.034 * k], [-0.06, 0.038 * k, 0.041 * k], [0.02, 0.036 * k, 0.038 * k]]), 18), smart ? pic(sleeve(s, true, a.skin)) : M.skin)
    add(knee, loft(smooth([[-0.42, 0.009, 0.022, 0.012], [-0.36, 0.015, 0.036, 0.01], [-0.3, 0.018, 0.04, 0.006], [-0.25, 0.021 * k, 0.025 * k]]), 14), M.skin); const th = add(knee, new THREE.CapsuleGeometry(0.0095, 0.045, 3, 8), M.skin, 0, -0.312, 0.046); th.rotation.x = -0.5
    if (smart && s > 0) { add(knee, loft([[-0.245, 0.029 * k, 0.033 * k], [-0.215, 0.031 * k, 0.035 * k]], 16), M.dark); add(knee, new THREE.BoxGeometry(0.014, 0.042, 0.038), M.dark, 0.032 * k, -0.23, 0); const w = add(knee, new THREE.PlaneGeometry(0.032, 0.036), new THREE.MeshBasicMaterial({ map: canvasTexture(64, 64, (c) => { c.fillStyle = '#071326'; c.fillRect(0, 0, 64, 64); drawLogo(c, 'D', 32, 32, 46) }) }), 0.0405 * k + 0.001, -0.23, 0); w.rotation.y = Math.PI / 2 }
    return { hip, knee }
  })
  let phase = 0
  return {
    root,
    animate(speed: number, air: boolean, dt: number) {
      phase += dt * (speed < 0.2 ? 1.6 : 4 + speed * 0.85)
      const k = Math.min(1, speed / 9), swing = speed < 0.2 ? 0 : 0.42 + k * 0.5
      legs.forEach((l, i) => { const p = phase + i * Math.PI; l.hip.rotation.x = air ? -0.5 + i * 0.6 : -Math.sin(p) * swing; l.hip.rotation.z = (i ? 1 : -1) * (speed < 0.2 ? 0.045 : 0.01); l.knee.rotation.x = air ? 0.8 : Math.max(0, Math.cos(p)) * swing * 1.5 })
      arms.forEach((l, i) => { const p = phase + i * Math.PI; l.hip.rotation.x = air ? -0.9 : Math.sin(p) * swing * 0.9; l.hip.rotation.z = (i ? 1 : -1) * 0.13; l.knee.rotation.x = -0.12 - k * 1.1 })
      body.rotation.x = k * 0.13; body.position.y = speed < 0.2 ? Math.sin(phase) * 0.004 : Math.abs(Math.sin(phase)) * 0.045 * (0.5 + k)
      tail.rotation.x = -k * 0.35 - Math.abs(Math.sin(phase)) * swing * 0.12; tail.rotation.z = Math.sin(phase) * swing * 0.14
    },
    dispose() { root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); const m = o.material as THREE.MeshLambertMaterial; m.map?.dispose(); m.dispose() } }) },
  }
}

/** Light version for the crowd. White parts take each person's own colour. */
export function citizenGeometry(body: 'female' | 'male') {
  const her = body === 'female', at = (g: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sz = 1) => { g.scale(sx, 1, sz); g.translate(x, y, z); return g }, skin = '#7d4e33', hair = '#1a1310'
  const parts: [THREE.BufferGeometry, string][] = [
    [loft(her ? [[0.84, 0.12, 0.1], [0.93, 0.185, 0.135], [1.09, 0.13, 0.095], [1.27, 0.165, 0.125], [1.42, 0.15, 0.085], [1.5, 0.07, 0.07]] : [[0.84, 0.12, 0.1], [0.95, 0.16, 0.115], [1.1, 0.165, 0.112], [1.3, 0.21, 0.13], [1.43, 0.18, 0.095], [1.51, 0.075, 0.075]], 8), BLACK],
    [loft([[1.045, her ? 0.146 : 0.168, 0.118], [1.085, her ? 0.14 : 0.17, 0.116]], 8), GOLD], [at(new THREE.SphereGeometry(0.1, 7, 5), 0, 1.7, 0.01, 0.95, 1.1), skin], [at(new THREE.CylinderGeometry(0.055, 0.06, 0.14, 5), 0, 1.54, 0), skin],
  ]
  for (const s of [-1, 1]) {
    const w = her ? 0.185 : 0.222; parts.push([at(new THREE.CapsuleGeometry(0.045, 0.42, 1, 5), s * (w + 0.02), 1.16, s * 0.05), BLACK], [at(new THREE.SphereGeometry(0.066, 5, 4), s * (w - 0.005), 1.38, 0), '#ffffff'], [at(new THREE.BoxGeometry(0.05, 0.26, 0.15), s * (her ? 0.125 : 0.158), 1.22, 0.012), '#ffffff'], [at(new THREE.SphereGeometry(0.04, 4, 3), s * (w + 0.02), 0.89, s * 0.05), skin])
    parts.push([at(new THREE.CapsuleGeometry(0.075, 0.7, 1, 6), s * 0.092, 0.48, s * 0.08), BLACK], [at(new THREE.BoxGeometry(0.02, 0.5, 0.045), s * 0.162, 0.55, s * 0.08), BLUE], [at(new THREE.BoxGeometry(0.09, 0.05, 0.25), s * 0.092, 0.03, s * 0.08 + 0.04), '#f2f3f5'], [at(new THREE.BoxGeometry(0.08, 0.08, 0.2), s * 0.092, 0.09, s * 0.08 + 0.02), BLACK])
  }
  parts.push([at(new THREE.SphereGeometry(0.112, 7, 4, 0, 7, 0, her ? 1.6 : 1.3), 0, 1.735, -0.012, 0.95, 1.05), hair])
  if (her) parts.push([at(new THREE.SphereGeometry(0.05, 5, 4), 0, 1.87, -0.05), hair], [at(new THREE.CapsuleGeometry(0.055, 0.56, 1, 6), 0, 1.5, -0.165, 1.3, 0.8), hair])
  const g = painted(parts); g.scale(her ? 0.92 : 0.97, her ? 0.92 : 0.97, her ? 0.92 : 0.97); return g
}
