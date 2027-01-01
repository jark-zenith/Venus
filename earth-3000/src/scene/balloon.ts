// Hot air balloons: one waits on its pad beside Venus Tower, one carries the User, and a few drift over the city.
import * as THREE from 'three'
import { ALTITUDE, PAD, type Tour, tourAt } from '../city/balloon'
import { Mesher, painted, textTexture } from './geometry'
import { extend, paint } from './materials'

const COLOURS = [['#d8342c', '#ffc93c'], ['#1d5fd1', '#ffffff'], ['#1f9d6b', '#ffe27a'], ['#8a3fc0', '#ffb545']]
/** The cloth glows a little from the burner, so the balloons can be seen at night. */
const cloth = extend(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'balloon', (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * .34;') })
/** The basket floor is at 0 and the top of the balloon at about 25 m. */
function shape([a, b]: string[]) {
  const line = [[1.5, 6.6], [2.6, 8.2], [4.6, 10.6], [6.8, 13.4], [8.1, 16.2], [8.4, 18.4], [7.7, 21], [5.8, 23.2], [3, 24.6], [0.02, 25]].map(([x, y]) => new THREE.Vector2(x, y)), parts: [THREE.BufferGeometry, string][] = [], n = 16
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number): THREE.BufferGeometry => { g.translate(x, y, z); return g }
  for (let i = 0; i < n; i++) parts.push([new THREE.LatheGeometry(line, 2, (i / n) * Math.PI * 2, (Math.PI * 2) / n), i % 2 ? a : b])
  parts.push([at(new THREE.CylinderGeometry(1.7, 1.5, 0.5, 16, 1, true), 0, 6.5, 0), '#2b2f36'], [at(new THREE.BoxGeometry(2.6, 0.12, 1.9), 0, 0.06, 0), '#6b4526'])
  for (const s of [-1, 1]) { parts.push([at(new THREE.BoxGeometry(2.6, 1.05, 0.1), 0, 0.6, s * 0.95), '#9a6a3c'], [at(new THREE.BoxGeometry(0.1, 1.05, 1.9), s * 1.3, 0.6, 0), '#8a5c32'], [at(new THREE.BoxGeometry(2.8, 0.14, 0.18), 0, 1.15, s * 0.95), '#4d3018'], [at(new THREE.BoxGeometry(0.18, 0.14, 2), s * 1.3, 1.15, 0), '#4d3018']); for (const q of [-1, 1]) { const g = new THREE.CylinderGeometry(0.035, 0.035, 5.5, 4); g.translate(s * 1.28, 3.9, q * 0.95); parts.push([g, '#3a3f46']) } }
  parts.push([at(new THREE.CylinderGeometry(0.25, 0.32, 0.5, 8), 0, 2.9, 0), '#b9c0c8'], [at(new THREE.BoxGeometry(2.5, 0.07, 0.07), 0, 2.7, 0), '#3a3f46'])
  return painted(parts)
}
export function balloons(tour: Tour) {
  const root = new THREE.Group(), made = COLOURS.map((c) => new THREE.Mesh(shape(c), cloth)), mine = new THREE.Mesh(made[0].geometry, cloth), flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.5, 10), new THREE.MeshBasicMaterial({ color: '#ffb347' })); flame.position.y = 3.9; mine.add(flame); mine.visible = false
  const m = new Mesher(), C = (s: string) => new THREE.Color(s); m.loft(PAD.x, PAD.z, [{ y: 0, r: PAD.r }, { y: 0.1, r: PAD.r }], 36, C('#e9e2d2'), C('#e9e2d2')); m.loft(PAD.x, PAD.z, [{ y: 0.1, r: 4.2 }, { y: 0.13, r: 4.2 }], 36, C('#d8342c'), C('#d8342c')); m.loft(PAD.x, PAD.z, [{ y: 0.13, r: 3.5 }, { y: 0.16, r: 3.5 }], 36, C('#e9e2d2'), C('#e9e2d2'))
  const sx = PAD.x + 6.4, sz = PAD.z + 6; m.box(sx, 0, sz, 0.14, 2.6, 0.14, C('#2f3a45')); m.box(sx, 2.2, sz, 3.4, 0.9, 0.12, C('#0b2347')); root.add(new THREE.Mesh(m.build(), paint))
  const words = new THREE.MeshBasicMaterial({ map: textTexture('SKY TOURS', { w: 512, h: 120, bg: '#0b2347' }) }); for (const s of [1, -1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.75), words); p.position.set(sx, 2.65, sz + s * 0.07); p.rotation.y = s > 0 ? 0 : Math.PI; root.add(p) }
  const waiting = made[0]; waiting.position.set(PAD.x, 0.16, PAD.z); root.add(...made, mine); let t = 0
  return { root, mine, tick(dt: number, calm: boolean, flying: { x: number; y: number; z: number; heading: number; burn: boolean; seen: boolean } | null) {
    t += dt; waiting.visible = !flying; mine.visible = !!flying?.seen
    if (flying) { mine.position.set(flying.x, flying.y, flying.z); mine.rotation.y = flying.heading; flame.visible = flying.burn; flame.scale.y = 1 + Math.sin(t * 23) * 0.2 }
    for (let i = 1; i < made.length; i++) { const p = tourAt(tour, (t * 5 + (i * tour.length) / 3.3) % tour.length), o = made[i]; o.position.set(p.x, ALTITUDE + 3 + (calm ? 0 : Math.sin(t * 0.3 + i) * 2), p.z); o.rotation.y = t * 0.03 + i; o.visible = !flying || Math.hypot(p.x - flying.x, p.z - flying.z) > 45 }
  } }
}
