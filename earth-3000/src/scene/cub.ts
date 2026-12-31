// Deon Cub, from the owner's blueprint: 3.90 m long, 1.70 m wide, 1.85 m high, two seats, all electric. The front faces +z.
import * as THREE from 'three'
import { canvasTexture, drawLogo } from './logos'

const pearl = [0.86, 0.87, 0.9], black = [0.012, 0.014, 0.02], glass = [0.03, 0.045, 0.07], trim = [0.05, 0.055, 0.065], blueLight = [0.35, 1.5, 4.5], redLight = [4.5, 0.12, 0.08]
export const CUB = { length: 3.9, width: 1.7, height: 1.85 }
// Sections from nose to tail: z, half-width, underside, belt line, roof
const SECTIONS = [[1.95, 0.6, 0.32, 0.66, 0.7], [1.88, 0.74, 0.25, 0.74, 0.8], [1.7, 0.82, 0.22, 0.81, 0.91], [1.35, 0.85, 0.2, 0.88, 1.03], [0.95, 0.85, 0.2, 0.94, 1.15], [0.55, 0.85, 0.2, 0.98, 1.44], [0.1, 0.85, 0.2, 1, 1.72], [-0.3, 0.85, 0.2, 1.02, 1.84], [-0.72, 0.85, 0.2, 1.04, 1.85], [-1.12, 0.85, 0.2, 1.06, 1.75], [-1.5, 0.85, 0.22, 1.08, 1.52], [-1.8, 0.8, 0.28, 1.06, 1.24], [-1.95, 0.7, 0.36, 0.98, 1.06]]
const AXLES = [1.29, -1.46], WHEEL = 0.42

/** detail 1 is for traffic, 2 for parked cars and the one you ride in. */
export function cubGeometry(detail: 1 | 2 = 1) {
  const pos: number[] = [], nor: number[] = [], col: number[] = []
  const tri = (a: number[], b: number[], c: number[], k: number[], n?: number[][]) => {
    if (!n) { const v = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize().toArray(); n = [v, v, v] }
    pos.push(...a, ...b, ...c); nor.push(...n[0], ...n[1], ...n[2]); col.push(...k, ...k, ...k)
  }
  const quad = (a: number[], b: number[], c: number[], d: number[], k: number[]) => { tri(a, b, c, k); tri(a, c, d, k) }

  // Body shell
  const rows: number[][] = []
  SECTIONS.forEach((s, i) => { const n = SECTIONS[i + 1]; rows.push(s); if (detail === 2 && n) { const p = SECTIONS[Math.max(0, i - 1)], q = SECTIONS[Math.min(SECTIONS.length - 1, i + 2)]; rows.push(s.map((v, k) => (k ? (9 * (v + n[k]) - p[k] - q[k]) / 16 : (v + n[k]) / 2))) } })
  const half = ([z, W, b, B, R]: number[]) => [[0, b], [0.82 * W, b], [0.96 * W, b + 0.12], [W, (b + B) / 2], [0.98 * W, B - 0.05], [0.92 * W, B], ...[20, 42, 66].map((d) => { const t = (d * Math.PI) / 180; return [0.9 * W * Math.cos(t) ** 0.72, B + (R - B) * Math.sin(t) ** 0.9] }), [0, R]].map(([x, y]) => [x, y, z])
  const grid = rows.map((r) => { const h = half(r); return [...h, ...h.slice(1, -1).reverse().map(([x, y, z]) => [-x, y, z])] }), n = grid[0].length, H = half(rows[0]).length - 1
  const sum = grid.map((r) => r.map(() => new THREE.Vector3())), faces: [number, number][][] = [], shade: number[][] = []
  const at = ([i, j]: [number, number]) => grid[i][j]
  for (let i = 0; i < grid.length - 1; i++) for (let j = 0; j < n; j++) {
    const j2 = (j + 1) % n, strip = j < H ? j : n - 1 - j, z = (rows[i][0] + rows[i + 1][0]) / 2
    const door = strip === 2 ? z < 0.6 && z > -0.72 : z < 0.75 && z > -1.12
    const c = strip < 2 ? trim : strip < 5 ? (door || (z > 1.8 && strip === 2) || (z < -1.86 && strip < 4) ? black : pearl) : (strip === 5 || (strip === 6 && z > 0.95)) && (z > 0.95 || z < -1.5) ? pearl : z > 0.95 || z < -1.5 ? black : glass
    for (const f of [[[i, j], [i, j2], [i + 1, j2]], [[i, j], [i + 1, j2], [i + 1, j]]] as [number, number][][]) {
      const [a, b, d] = f.map((q) => new THREE.Vector3(...(at(q) as [number, number, number]))), v = b.sub(a).cross(d.sub(a)).negate(); f.forEach(([p, q]) => sum[p][q].add(v)); faces.push([f[0], f[2], f[1]]); shade.push(c)
    }
  }
  sum.forEach((r) => r.forEach((v) => v.normalize()))
  faces.forEach((f, i) => tri(at(f[0]), at(f[1]), at(f[2]), shade[i], f.map(([p, q]) => sum[p][q].toArray())))
  for (const [r, s] of [[grid[0], 1], [grid[grid.length - 1], -1]] as const) { const c = [0, (r[0][1] + r[H][1]) / 2, r[0][2]]; r.forEach((p, i) => { const q = r[(i + 1) % n]; s > 0 ? tri(c, p, q, black) : tri(c, q, p, black) }) }

  // Full-width light bars, front and rear, and the blue sill lines
  const bar = (pts: number[][], y: number, h: number, k: number[]) => { for (let i = 0; i < pts.length - 1; i++) { const [a, b] = [pts[i], pts[i + 1]]; quad([a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + h, b[1]], [a[0], y + h, a[1]], k); quad([a[0], y + h, a[1]], [b[0], y + h, b[1]], [b[0] * 0.9, y + h, b[1] * 0.95], [a[0] * 0.9, y + h, a[1] * 0.95], k) } }
  bar([[-0.865, 1.5], [-0.84, 1.72], [-0.75, 1.9], [-0.58, 1.95], [0.58, 1.95], [0.75, 1.9], [0.84, 1.72], [0.865, 1.5]], 0.7, 0.065, blueLight)
  bar([[0.86, -1.6], [0.82, -1.82], [0.7, -1.95], [-0.7, -1.95], [-0.82, -1.82], [-0.86, -1.6]], 0.95, 0.065, redLight)
  for (const s of [-1, 1]) { const a = [s * 0.853, 0.29, -0.95], b = [s * 0.853, 0.29, 0.8], c = [s * 0.853, 0.33, 0.8], d = [s * 0.853, 0.33, -0.95]; s > 0 ? quad(b, a, d, c, blueLight) : quad(a, b, c, d, blueLight) }

  // Wheels: black arch, tyre, glowing ring, hub
  const N = detail === 2 ? 28 : 14
  for (const s of [-1, 1]) for (const z of AXLES) {
    const p = (i: number, r: number, x: number) => { const a = (i / N) * Math.PI * 2; return [s * x, WHEEL + Math.sin(a) * r, z + Math.cos(a) * r] }
    const band = (r0: number, r1: number, x0: number, x1: number, k: number[]) => { for (let i = 0; i < N; i++) { const a = p(i, r0, x0), b = p(i + 1, r0, x0), c = p(i + 1, r1, x1), d = p(i, r1, x1); s > 0 ? quad(a, b, c, d, k) : quad(d, c, b, a, k) } }
    band(0.42, 0.5, 0.854, 0.854, black); band(0.36, 0.42, 0.875, 0.865, trim); band(0.32, 0.36, 0.876, 0.876, blueLight); band(0.001, 0.32, 0.866, 0.872, black); band(0.42, 0.42, 0.865, 0.6, black); for (let i = 0; i < N; i++) { const o = p(0, 0, 0.6), a = p(i, WHEEL, 0.6), b = p(i + 1, WHEEL, 0.6); s > 0 ? tri(o, a, b, black) : tri(o, b, a, black) }
    if (detail === 2) for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2, u = [Math.cos(a), Math.sin(a)], e = [-u[1] * 0.025, u[0] * 0.025], q = (r: number, k: number) => [s * 0.879, WHEEL + u[1] * r + e[1] * k, z + u[0] * r + e[0] * k], v = [q(0.09, -1), q(0.31, -1), q(0.31, 1), q(0.09, 1)]; s > 0 ? quad(v[3], v[2], v[1], v[0], [0.2, 0.22, 0.25]) : quad(v[0], v[1], v[2], v[3], [0.2, 0.22, 0.25]) }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeBoundingSphere()
  return g
}

/** Lettering, plates and logos as one flat geometry over one shared picture. */
function decalGeometry() {
  const pos: number[] = [], uv: number[] = [], put = (o: number[], r: number[], u: number[], w: number, h: number, t: number[]) => {
    const P = (a: number, b: number) => [o[0] + r[0] * a * w + u[0] * b * h, o[1] + r[1] * a * w + u[1] * b * h, o[2] + r[2] * a * w + u[2] * b * h], [a, b, c, d] = [P(-0.5, -0.5), P(0.5, -0.5), P(0.5, 0.5), P(-0.5, 0.5)]
    pos.push(...a, ...b, ...c, ...a, ...c, ...d); uv.push(t[0], t[1], t[2], t[1], t[2], t[3], t[0], t[1], t[2], t[3], t[0], t[3])
  }
  const words = [0, 0.5, 1, 1], plate = [0, 0.18, 0.5, 0.5], logo = [0.5, 0, 0.75, 0.5], up = [0, 1, 0]
  for (const s of [1, -1]) { put([s * 0.862, 0.66, -0.12], [0, 0.07, -s], up, 1.15, 0.29, words); for (const z of AXLES) put([s * 0.882, WHEEL, z], [0, 0, -s], up, 0.17, 0.17, logo) }
  put([0, 0.41, 1.965], [1, 0, 0], up, 0.5, 0.15, plate); put([0, 0.585, 1.965], [1, 0, 0], up, 0.2, 0.2, logo)
  put([0, 0.52, -1.965], [-1, 0, 0], up, 0.5, 0.15, plate); put([0, 0.78, -1.965], [-1, 0, 0], up, 0.24, 0.24, logo)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeBoundingSphere(); return g
}
let polished = false
/** Lacquered paint that mirrors the sky, or a simple shine on light graphics. Set before the first Cub is built. */
export function polishCubs(on: boolean) { polished = on }
const bodyPaint = () => (polished ? new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9 }) : new THREE.MeshPhongMaterial({ vertexColors: true, specular: '#5a6472', shininess: 70 }))
let kit: { near: THREE.BufferGeometry; far: THREE.BufferGeometry; decals: THREE.BufferGeometry; body: THREE.Material; ink: THREE.Material } | undefined
export function cubKit() {
  return (kit ??= { near: cubGeometry(2), far: cubGeometry(1), decals: decalGeometry(), body: bodyPaint(),
    ink: new THREE.MeshBasicMaterial({ alphaTest: 0.4, map: canvasTexture(1024, 512, (c) => {
      c.textBaseline = 'middle'; c.font = 'italic 700 190px "Trebuchet MS", system-ui, sans-serif'; const a = c.measureText('Deon ').width, b = c.measureText('Cub').width, k = Math.min(1, 960 / (a + b)); c.save(); c.translate(512, 132); c.scale(k, k)
      c.fillStyle = '#fff'; c.fillText('Deon ', -(a + b) / 2, 0); c.fillStyle = '#ffd21f'; c.fillText('Cub', a - (a + b) / 2, 0); c.restore()
      c.fillStyle = '#0a0d12'; c.fillRect(0, 256, 512, 164); c.strokeStyle = '#8fb4d8'; c.lineWidth = 8; c.strokeRect(6, 262, 500, 152); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = '700 82px "Trebuchet MS", system-ui, sans-serif'; c.fillText('DEON CUB', 256, 342)
      drawLogo(c, 'D', 640, 384, 200)
    }) }) })
}
/** A full-detail Cub for parking bays and rides. */
export function deonCub() { const k = cubKit(), g = new THREE.Group(); g.add(new THREE.Mesh(k.near, k.body), new THREE.Mesh(k.decals, k.ink)); return g }
/** Many Cubs in two draw calls. */
export function cubFleet(n: number) {
  const k = cubKit(), body = new THREE.InstancedMesh(k.far, k.body, n), ink = new THREE.InstancedMesh(k.decals, k.ink, n), root = new THREE.Group(); body.frustumCulled = ink.frustumCulled = false; root.add(body, ink)
  return { root, set(i: number, m: THREE.Matrix4) { body.setMatrixAt(i, m); ink.setMatrixAt(i, m) }, done() { body.instanceMatrix.needsUpdate = ink.instanceMatrix.needsUpdate = true } }
}
