// Small building blocks shared by the landmark builders.
import * as THREE from 'three'
import { type Mesher, textTexture } from './geometry'

export const C = (s: string) => new THREE.Color(s), white = C('#eef1f4'), glass = C('#5f86a8'), dark = C('#1b2a3c'), blue = C('#2f8cff')
export const glow = new THREE.MeshBasicMaterial({ color: '#58b4ff' })
export function sign(g: THREE.Group, text: string, x: number, y: number, z: number, w: number, h: number, ry = 0, bg?: string) {
  const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: textTexture(text, { w: 1024, h: Math.round((1024 * h) / w), bg }), transparent: !bg }))
  o.position.set(x, y, z); o.rotation.y = ry; g.add(o)
}
export function disc(m: Mesher, x: number, z: number, y: number, r: number, h: number, col: THREE.Color, n = 40, seed = -1) { m.loft(x, z, [{ y, r }, { y: y + h, r }], n, col, col, seed) }

/** Rounded outline: half-width a, half-depth b; n = 2 is an ellipse, higher is squarer. */
export const oval = (cx: number, cz: number, a: number, b: number, y: number | ((x: number) => number), n = 2, count = 44) => Array.from({ length: count }, (_, i) => {
  const t = (i / count) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), x = cx + Math.sign(c) * Math.abs(c) ** (2 / n) * a
  return [x, typeof y === 'number' ? y : y(x), cz + Math.sign(s) * Math.abs(s) ** (2 / n) * b]
})
export const tube = (g: THREE.Group, pts: number[][], r: number, m: THREE.Material, seg = 48) => g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]))), seg, r, 6), m))
export const steel = new THREE.MeshLambertMaterial({ color: '#eef2f6' })
export function vMark(g: THREE.Group, x: number, y: number, z: number, size: number, ry: number) {
  const v = new THREE.Shape(); for (const [i, [a, b]] of ([[-0.62, 0.5], [-0.3, 0.5], [0.02, -0.2], [0.34, 0.5], [0.66, 0.5], [0.12, -0.6], [-0.1, -0.6]] as const).entries()) i ? v.lineTo(a * size, b * size) : v.moveTo(a * size, b * size)
  const o = new THREE.Mesh(new THREE.ShapeGeometry(v), new THREE.MeshBasicMaterial({ color: '#f4f9ff', side: THREE.DoubleSide })); o.position.set(x, y, z); o.rotation.y = ry; g.add(o)
}
