import * as THREE from 'three'
import type { Pt } from '../city/types'

export const seedOf = (id: string) => { let h = 2166136261; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296 }
export const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const signed = (p: Pt[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1] }, 0)

/** Collects triangles, then makes one geometry. "fac" carries metres along the wall, metres up, and a style seed (-1 = plain). */
const PLAIN = [[0, 0, -1], [0, 0, -1], [0, 0, -1]]
export class Mesher {
  pos: number[] = []; nor: number[] = []; col: number[] = []; fac: number[] = []
  tri(a: number[], b: number[], c: number[], n: number[], col: THREE.Color, f: number[][] = PLAIN) {
    const { pos, nor, fac } = this, k = this.col, { r, g, b: bl } = col, x = n[0], y = n[1], z = n[2]
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); nor.push(x, y, z, x, y, z, x, y, z); k.push(r, g, bl, r, g, bl, r, g, bl)
    fac.push(f[0][0], f[0][1], f[0][2], f[1][0], f[1][1], f[1][2], f[2][0], f[2][1], f[2][2])
  }
  prism(points: Pt[], y0: number, y1: number, wall: THREE.Color, roof: THREE.Color, seed = -1) {
    const pts = signed(points) < 0 ? [...points].reverse() : points
    let u = 0
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], l = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (l < 0.05) continue
      const n = [(b[1] - a[1]) / l, 0, -(b[0] - a[0]) / l], A = [a[0], y0, a[1]], B = [b[0], y0, b[1]], C = [b[0], y1, b[1]], D = [a[0], y1, a[1]]
      this.tri(A, C, B, n, wall, [[u, y0, seed], [u + l, y1, seed], [u + l, y0, seed]]); this.tri(A, D, C, n, wall, [[u, y0, seed], [u, y1, seed], [u + l, y1, seed]])
      u += l
    }
    const v = pts.map((p) => new THREE.Vector2(p[0], p[1]))
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(v, [])) this.flat([pts[i], pts[j], pts[k]], y1, roof)
  }
  /** Horizontal triangle that always faces up. */
  flat(t: Pt[], y: number, col: THREE.Color) { const [a, b, c] = signed(t) > 0 ? [t[0], t[2], t[1]] : t; this.tri([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], [0, 1, 0], col) }
  polygon(pts: Pt[], y: number, col: THREE.Color) { for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(...p)), [])) this.flat([pts[i], pts[j], pts[k]], y, col) }
  box(x: number, y: number, z: number, w: number, h: number, d: number, col: THREE.Color, rot = 0, seed = -1) {
    const c = Math.cos(rot), s = Math.sin(rot), q: Pt[] = ([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]] as Pt[]).map(([a, b]) => [x + a * c - b * s, z + a * s + b * c])
    this.prism(q, y, y + h, col, col, seed)
  }
  ribbon(pts: Pt[], w: number, y: number, col: THREE.Color, closed = false) {
    const n = pts.length, side = (i: number): Pt => {
      const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      return [(-(b[1] - a[1]) / l) * (w / 2), ((b[0] - a[0]) / l) * (w / 2)]
    }
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n, a = pts[i], b = pts[j], s = side(i), t = side(j)
      const A: Pt = [a[0] + s[0], a[1] + s[1]], B: Pt = [a[0] - s[0], a[1] - s[1]], C: Pt = [b[0] - t[0], b[1] - t[1]], D: Pt = [b[0] + t[0], b[1] + t[1]]
      this.flat([A, B, C], y, col); this.flat([A, C, D], y, col)
    }
  }
  /** Tower of stacked rings, each a radius and a twist. sides = 4 gives a square plan. */
  loft(x: number, z: number, rings: { y: number; r: number; twist?: number }[], sides: number, wall: THREE.Color, roof: THREE.Color, seed = -1) {
    const ring = (g: { y: number; r: number; twist?: number }) => Array.from({ length: sides }, (_, i) => { const a = (i / sides) * Math.PI * 2 + (g.twist ?? 0); return [x + Math.cos(a) * g.r, g.y, z + Math.sin(a) * g.r] })
    for (let k = 0; k < rings.length - 1; k++) {
      const lo = ring(rings[k]), hi = ring(rings[k + 1]), w = (2 * Math.PI * rings[0].r) / sides
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides, A = lo[i], B = lo[j], C = hi[j], D = hi[i]
        const e = new THREE.Vector3(D[0] - A[0], D[1] - A[1], D[2] - A[2]).cross(new THREE.Vector3(B[0] - A[0], B[1] - A[1], B[2] - A[2])).normalize(), n = [e.x, e.y, e.z]
        this.tri(A, D, B, n, wall, [[i * w, A[1], seed], [i * w, D[1], seed], [(i + 1) * w, B[1], seed]]); this.tri(B, D, C, n, wall, [[(i + 1) * w, B[1], seed], [i * w, D[1], seed], [(i + 1) * w, C[1], seed]])
      }
    }
    const top = ring(rings[rings.length - 1]); this.polygon(top.map((p) => [p[0], p[2]] as Pt), top[0][1], roof)
  }
  /** Skins a stack of outlines (same point count, clockwise from above in x/z) into a solid. Points may differ in height. */
  skin(rings: number[][][], wall: THREE.Color, roof: THREE.Color, seed = -1) {
    const n = rings[0].length, u = [0]
    for (let i = 0; i < n; i++) { const a = rings[0][i], b = rings[0][(i + 1) % n]; u.push(u[i] + Math.hypot(b[0] - a[0], b[2] - a[2])) }
    const normal = (a: number[], b: number[], c: number[]) => { const p = b[0] - a[0], q = b[1] - a[1], r = b[2] - a[2], s = c[0] - a[0], t = c[1] - a[1], v = c[2] - a[2], x = q * v - r * t, y = r * s - p * v, z = p * t - q * s, l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l] }
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, A = rings[k][i], B = rings[k][j], C = rings[k + 1][j], D = rings[k + 1][i]
      this.tri(A, D, B, normal(A, D, B), wall, [[u[i], A[1], seed], [u[i], D[1], seed], [u[i + 1], B[1], seed]])
      this.tri(B, D, C, normal(B, D, C), wall, [[u[i + 1], B[1], seed], [u[i], D[1], seed], [u[i + 1], C[1], seed]])
    }
    const top = rings[rings.length - 1], c = [0, 1, 2].map((q) => top.reduce((s, p) => s + p[q], 0) / n)
    for (let i = 0; i < n; i++) { const a = top[i], b = top[(i + 1) % n]; this.tri(a, c, b, normal(a, c, b), roof) }
  }
  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.fac, 3))
    g.computeBoundingSphere(); this.pos = []; this.nor = []; this.col = []; this.fac = []
    return g
  }
}

/** Merges simple primitives (non-indexed, painted) into one geometry for instancing. */
export function painted(parts: [THREE.BufferGeometry, string][]) {
  const pos: number[] = [], nor: number[] = [], col: number[] = []
  for (const [src, c] of parts) {
    const g = src.index ? src.toNonIndexed() : src, k = new THREE.Color(c), p = g.attributes.position.array, n = g.attributes.normal.array
    for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]) }
    for (let i = 0; i < p.length / 3; i++) col.push(k.r, k.g, k.b)
    src.dispose(); g.dispose()
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return g
}

export function textTexture(text: string, o: { w?: number; h?: number; bg?: string; fg?: string } = {}) {
  const c = document.createElement('canvas'); c.width = o.w ?? 512; c.height = o.h ?? 96
  const x = c.getContext('2d')!
  if (o.bg) { x.fillStyle = o.bg; x.fillRect(0, 0, c.width, c.height) }
  let size = c.height * 0.62; x.font = `700 ${size}px "Trebuchet MS", system-ui, sans-serif`
  const wide = x.measureText(text).width; if (wide > c.width * 0.92) { size *= (c.width * 0.92) / wide; x.font = `700 ${size}px "Trebuchet MS", system-ui, sans-serif` }
  x.fillStyle = o.fg ?? '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, c.width / 2, c.height / 2)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return t
}
