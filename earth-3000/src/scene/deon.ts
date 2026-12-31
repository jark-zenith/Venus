// Deon Industries headquarters and Cub mobility hub, from the owner's blueprint: 340 m across, 280 m tall.
import * as THREE from 'three'
import { circleSolid, type Solid } from '../city/collision'
import type { Landmark } from '../city/types'
import { buildCharacter, toLook } from './character'
import { deonCub } from './cub'
import { Mesher } from './geometry'
import { logoTexture } from './logos'
import { facade, paint } from './materials'
import { C, disc, glow, oval, sign, steel, tube, white } from './parts'

export const BAYS = Array.from({ length: 16 }, (_, i) => { const k = (i % 8) + 0.5, a = Math.PI / 2 + (i < 8 ? -1 : 1) * (0.14 + k * 0.034); return { a, x: Math.cos(a) * 174, z: Math.sin(a) * 174 } })

export function deonIndustries(l: Landmark) {
  const g = new THREE.Group(), m = new Mesher(), f = new Mesher(), blue = C('#3a78bd'), deep = C('#2c62a6'), pale = C('#dfe6ee'), lawn = C('#5f8f4c'), stone = C('#cfcbc2'), dark = C('#1c2836'), sheer = C('#1f5fae'), grid: number[] = []
  disc(f, 0, 0, 0, 178, 0.12, stone, 96)
  // Low public ring: glass front, sloping white roof with long rooflights
  m.loft(0, 0, [{ y: 0, r: 166 }, { y: 13, r: 168 }], 80, blue, white, 0.05); disc(f, 0, 0, 13, 170, 2.4, white, 80); f.loft(0, 0, [{ y: 15.4, r: 168 }, { y: 27, r: 128 }], 80, pale, pale)
  for (let i = 0; i < 40; i++) if (i % 5 !== 4) { const p = (k: number, r: number, y: number) => { const a = ((k + 0.5) / 40) * Math.PI * 2; return [Math.cos(a) * r, y, Math.sin(a) * r] }, A = p(i + 0.06, 163, 17.2), B = p(i + 0.94, 163, 17.2), D = p(i + 0.94, 136, 25.1), E = p(i + 0.06, 136, 25.1), a = ((i + 1) / 40) * Math.PI * 2, n = [Math.cos(a) * 0.28, 0.96, Math.sin(a) * 0.28]; f.tri(A, E, B, n, C('#4f8fd0')); f.tri(B, E, D, n, C('#4f8fd0')) }
  // The great glass bowl, leaning outwards under a thick white rim
  f.loft(0, 0, [{ y: 24, r: 116 }, { y: 50, r: 134 }, { y: 74, r: 147 }], 80, sheer, white); for (let y = 29; y < 74; y += 5) { const r = y < 50 ? 116 + ((y - 24) * 18) / 26 : 134 + ((y - 50) * 13) / 24; for (let i = 0; i < 80; i++) { const a = (i / 80) * Math.PI * 2, b = ((i + 1) / 80) * Math.PI * 2; grid.push(Math.cos(a) * (r + 0.3), y, Math.sin(a) * (r + 0.3), Math.cos(b) * (r + 0.3), y, Math.sin(b) * (r + 0.3)) } }
  f.loft(0, 0, [{ y: 73, r: 147 }, { y: 76, r: 156 }, { y: 82, r: 157 }, { y: 85, r: 150 }], 80, white, pale)
  for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, p = (r: number, y: number) => [Math.cos(a) * r, y, Math.sin(a) * r]; tube(g, [p(117, 25), p(134.6, 50), p(147.6, 74)], 0.55, steel, 6) }
  // Roof garden, two upper tiers and the domed crown that carries the logo
  f.loft(0, 0, [{ y: 85, r: 138 }, { y: 85.6, r: 138 }], 72, lawn, lawn)
  m.loft(0, 0, [{ y: 85, r: 92 }, { y: 101, r: 94 }], 64, deep, white, 0.05); f.loft(0, 0, [{ y: 101, r: 101 }, { y: 104, r: 102 }, { y: 108, r: 84 }], 64, white, pale)
  m.loft(0, 0, [{ y: 107, r: 60 }, { y: 119, r: 62 }], 56, deep, white, 0.05); f.loft(0, 0, [{ y: 119, r: 68 }, { y: 121.5, r: 69 }, { y: 128, r: 54 }, { y: 134, r: 36 }, { y: 136.5, r: 26 }], 56, white, dark)
  m.loft(0, 0, [{ y: 128.4, r: 53.4 }, { y: 134.4, r: 35.4 }], 56, C('#4f8fd0'), dark, 0.02); disc(f, 0, 0, 134.4, 35, 2.4, dark, 48)
  // Four raked towers on the diagonals: white inner spine, leaning outer glass, slanted top
  for (const [sx, sz, top] of [[-1, 1, 280], [1, 1, 280], [-1, -1, 226], [1, -1, 226]]) {
    const e = [sx * Math.SQRT1_2, sz * Math.SQRT1_2], P = (r: number, t: number, y: number) => [e[0] * r - e[1] * t, y, e[1] * r + e[0] * t], back = sz < 0
    const ring = (i: number, o: number, h: number, y0: number, y1 = y0) => [P(i, -h, y0), P(o, -h, y1), P(o, h, y1), P(i, h, y0)]
    const rows = [0, 0.25, 0.5, 0.75, 1].map((k) => { const y = 84 + (top - 84) * k, w = back ? 60 - 42 * k ** 0.55 : 58 - 27 * k; return { i: 78 + 4 * k, o: 78 + w, h: 27 - 11 * k, y, d: k === 1 ? 17 : 0 } })
    f.skin(rows.map((r) => ring(r.i, r.o, r.h, r.y, r.y - r.d)), sheer, pale)
    // White glazing bars: a line every 9 m or so and four uprights on each glass face
    for (let k = 0; k < rows.length - 1; k++) {
      const R0 = rows[k], R1 = rows[k + 1], mix = (a: number, b: number, q: number) => a + (b - a) * q, corner = (q: number, u: number, t: number) => { const o = mix(R0.o, R1.o, q) + 0.35, i = mix(R0.i, R1.i, q), h = mix(R0.h, R1.h, q) + 0.35; return P(mix(i, o, u), t * h, mix(R0.y, R1.y, q) - mix(R0.d, R1.d, q) * u) }
      const steps = Math.round((R1.y - R0.y) / 9); for (let j = 0; j < steps; j++) { const q = j / steps; grid.push(...corner(q, 0, -1), ...corner(q, 1, -1), ...corner(q, 1, -1), ...corner(q, 1, 1), ...corner(q, 1, 1), ...corner(q, 0, 1)) }
      for (const u of [0.25, 0.5, 0.75]) { for (const t of [-1, 1]) grid.push(...corner(0, u, t), ...corner(1, u, t)); grid.push(...corner(0, 1, u * 2 - 1), ...corner(1, 1, u * 2 - 1)) }
    }
    f.skin(rows.map((r) => ring(r.i - 3.5, r.i + 5, r.h + 1.2, r.y, r.y + (r.d ? 2 : 0))), white, white)
    for (const t of [-1, 1]) tube(g, rows.map((r) => P(r.o + 0.3, t * (r.h + 0.3), r.y - r.d)), 0.8, steel, 20)
    f.skin([ring(72, 142, 31, 85), ring(74, 139, 30, 90)], white, white)
    if (back) { const [x, , z] = P(112, 0, 0); f.loft(x, z, [{ y: 176, r: 8 }, { y: 186, r: 22 }, { y: 189, r: 22 }], 36, white, white); m.loft(x, z, [{ y: 189, r: 19 }, { y: 195, r: 19 }], 36, deep, white, 0.05); disc(f, x, z, 195, 21, 1.6, white, 36) } // sky deck from the side elevation
  }
  // South entrance: glazed hall, white portal and canopy
  m.box(0, 0, 156, 46, 24, 26, C('#5d9fe0'), 0, 0.05); f.box(0, 24, 156, 52, 2.4, 31, white); for (const x of [-24.5, 24.5]) f.box(x, 0, 169.5, 2.6, 24, 2.6, white); f.box(0, 9, 172, 30, 0.7, 8, white); for (const x of [-13, 13]) f.box(x, 0, 175, 0.6, 9, 0.6, white)
  // Mobility hub: charging bays under two curved solar canopies
  const roof = (s: number) => { const r: number[][] = []; for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 + s * (0.12 + (i / 10) * 0.31); r.push([Math.cos(a), Math.sin(a)]) } return [...r.map(([c, d]) => [c * 178, d * 178]), ...[...r].reverse().map(([c, d]) => [c * 170.5, d * 170.5])] }
  for (const s of [-1, 1]) { const o = roof(s) as [number, number][]; f.prism(o, 4.2, 4.6, white, C('#16294d')) }
  for (const b of BAYS) { const c = Math.cos(b.a), d = Math.sin(b.a); f.box(c * 170.9, 0.1, d * 170.9, 0.5, 1.7, 0.5, white, b.a); f.box(c * 170.9, 1.8, d * 170.9, 0.55, 0.12, 0.55, C('#2f8cff'), b.a) }
  for (const s of [-1, 1]) for (let i = 0; i <= 4; i++) { const a = Math.PI / 2 + s * (0.137 + i * 0.068); f.box(Math.cos(a) * 171, 0, Math.sin(a) * 171, 0.3, 4.2, 0.3, white) }
  // Trees around the forecourt and on the roof
  for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2, up = i % 2, r = up ? 120 + (i % 3) * 6 : 174, y = up ? 85.6 : 0.1; if (!up && Math.sin(a) > 0.86) continue; if (up && Math.abs(Math.abs(Math.cos(a)) - Math.SQRT1_2) < 0.22) continue; const x = Math.cos(a) * r, z = Math.sin(a) * r; f.loft(x, z, [{ y, r: 0.35 }, { y: y + 2.4, r: 0.35 }, { y: y + 3.2, r: 2.6 }, { y: y + 5.6, r: 2.1 }, { y: y + 7.6, r: 0.3 }], 7, C('#4f7f3a'), C('#4f7f3a')) }
  g.add(new THREE.Mesh(m.build(), facade), new THREE.Mesh(f.build(), paint))
  for (const b of BAYS) { const o = deonCub(); o.position.set(b.x, 0.12, b.z); o.rotation.y = Math.PI / 2 - b.a; g.add(o) }
  const lines = new THREE.BufferGeometry(); lines.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3)); g.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: '#a9cdf2', transparent: true, opacity: 0.7 })))
  // Two Venus Citizens welcome riders at the entrance
  for (const [body, x, turn] of [['female', -4.4, 0.35], ['male', 4.4, -0.35]] as const) { const o = buildCharacter(toLook({ body })); o.animate(0, false, 0); o.root.position.set(x, 0.12, 177); o.root.rotation.y = turn; g.add(o.root) }
  // Names, logos, and light lines
  sign(g, 'DEON INDUSTRIES', 0, 19.5, 169.4, 40, 5.4, 0, '#0b2347'); sign(g, 'DEON CUB MOBILITY HUB', 0, 11, 176.1, 26, 2.2, 0, '#0b2347'); sign(g, 'DEON INDUSTRIES', 0, 79, 157.6, 60, 6.4, 0, '#0b2347')
  const mark = (size: number) => new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: logoTexture('D', true), transparent: true }))
  const topMark = mark(58); topMark.rotation.x = -Math.PI / 2; topMark.position.y = 137.1; g.add(topMark); const front = mark(15); front.position.set(0, 60, 143.5); front.rotation.x = 0.48; g.add(front)
  for (const [r, y] of [[170.4, 14.2], [157.4, 79], [102.4, 103.6]]) tube(g, [...oval(0, 0, r, r, y, 2, 60), [r, y, 0]], 0.5, glow, 140)
  const solids: Solid[] = [circleSolid(l.id, l.x, l.z, 168.4, 64), { id: l.id, x: l.x, z: l.z + 160, r: 26, pts: [[l.x - 23, l.z + 150], [l.x + 23, l.z + 150], [l.x + 23, l.z + 169.5], [l.x - 23, l.z + 169.5]] }]
  for (const b of BAYS) { const c = Math.cos(b.a), d = Math.sin(b.a), q = (u: number, v: number): [number, number] => [l.x + b.x + c * u - d * v, l.z + b.z + d * u + c * v]; solids.push({ id: l.id, x: l.x + b.x, z: l.z + b.z, r: 2.3, h: 1.9, pts: [q(-2, -0.9), q(2, -0.9), q(2, 0.9), q(-2, 0.9)] }) }
  return { g, solids }
}
