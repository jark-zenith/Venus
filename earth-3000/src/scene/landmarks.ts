// Landmark buildings. Venus Tower, Tech House, Teravex Labs and Deon Industries follow the owner's Venus City blueprints.
import * as THREE from 'three'
import { CINEMA } from '../city/cinema'
import { circleSolid, type Solid } from '../city/collision'
import type { Landmark } from '../city/types'
import { deonIndustries } from './deon'
import { Mesher, textTexture } from './geometry'
import { logoTexture } from './logos'
import { facade, paint } from './materials'
import { C, dark, disc, glass, glow, oval, sign, steel, tube, vMark, white } from './parts'
import { trackingDish } from './satellite'

export const LANDMARK_NAMES: Record<string, string> = { 'venus-tower': 'Venus Tower', 'artir-networks': 'ATIR Network', 'tech-house': 'Tech House', 'pruden-industries': 'Pruden Industries', 'deon-industries': 'Deon Industries', 'teravex-labs': 'Teravex Labs', 'kito-exchange': 'Kito Exchange', [CINEMA]: 'Venus Cinema' }

/** The city's first tower: ATIR Network, its data center. */
function atirNetwork(l: Landmark) {
  const g = new THREE.Group(), m = new Mesher(), f = new Mesher()
  disc(f, 0, 0, 0, l.r - 3, 0.12, C('#cfc9bd'), 48)
  m.loft(0, 0, [{ y: 0, r: 38 }, { y: 20, r: 42 }], 40, white, white, 0.05); disc(f, 0, 0, 20, 47, 2.4, white, 48); disc(f, 0, 0, 22.4, 44, 0.6, C('#6f9a55'), 48)
  m.loft(0, 0, [{ y: 22, r: 29 }, { y: 120, r: 24.5 }, { y: 260, r: 20 }, { y: 400, r: 15 }, { y: 520, r: 9.5 }, { y: 600, r: 5 }], 30, glass, white, 0.02)
  for (const [y, r] of [[250, 29], [330, 25]]) { disc(f, 0, 0, y, r, 5, white, 40); disc(f, 0, 0, y + 5, r - 1.5, 3, dark, 40) }
  f.loft(0, 0, [{ y: 600, r: 1.6 }, { y: 680, r: 0.3 }], 8, white, white)
  g.add(new THREE.Mesh(m.build(), facade), new THREE.Mesh(f.build(), paint))
  const fin = new THREE.MeshLambertMaterial({ color: '#e8edf2' })
  for (let i = 0; i < 3; i++) { // three sweeping white fins
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6
    for (const off of [-0.2, 0.2]) {
      const p = [[56, 0], [44, 16], [33.5, 60], [29, 140], [24, 270], [18.5, 410], [11, 540], [3.5, 640]].map(([r, y], k, all) => { const t = a + off * (1 - k / (all.length - 1)); return new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r) })
      const o = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), 60, 1.7, 6), fin); g.add(o)
    }
  }
  for (const [y, r] of [[21, 47.3], [252, 29.3], [332, 25.3]]) { const o = new THREE.Mesh(new THREE.TorusGeometry(r, 0.45, 5, 60), glow); o.rotation.x = Math.PI / 2; o.position.y = y; g.add(o) }
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 130, 6), glow); beam.position.y = 640; g.add(beam)
  sign(g, 'ATIR NETWORK', 0, 27, 45, 46, 7, 0, '#0f6b35'); sign(g, 'Connect, Browse, Enjoy', 0, 13, 42.4, 26, 3.2, 0, '#f6c915')
  for (const [y, r, c] of [[18.2, 41.9, '#16a34a'], [16.6, 41.6, '#ffd21f'], [248.6, 29.2, '#16a34a'], [328.6, 25.2, '#ffd21f']] as const) { const o = new THREE.Mesh(new THREE.TorusGeometry(r, 0.8, 5, 60), new THREE.MeshLambertMaterial({ color: c })); o.rotation.x = Math.PI / 2; o.position.y = y; g.add(o) } // the company's green and yellow
  // A linked-nodes mark, high on the south face
  const dots = [[0, 9], [-8, -6], [8, -6]]; for (const [i, [x, y]] of dots.entries()) {
    const o = new THREE.Mesh(new THREE.CircleGeometry(2.6, 20), glow); o.position.set(x, 300 + y, 21); g.add(o)
    const [p, q] = dots[(i + 1) % 3], bar = new THREE.Mesh(new THREE.PlaneGeometry(Math.hypot(p - x, q - y), 0.9), glow); bar.position.set((x + p) / 2, 300 + (y + q) / 2, 21); bar.rotation.z = Math.atan2(q - y, p - x); g.add(bar)
  }
  const solids = [circleSolid(l.id, l.x, l.z, 42, 28)]
  for (let i = 0; i < 3; i++) for (const off of [-0.2, 0.2]) { const a = (i / 3) * Math.PI * 2 + Math.PI / 6 + off; solids.push(circleSolid(l.id, l.x + Math.cos(a) * 54, l.z + Math.sin(a) * 54, 2.6, 8)) }
  return { g, solids }
}

/** Venus Tower, from the owner's blueprint: 450 m tall, 120 m round base, 100 m sky deck swept out over the west side. */
function venusTower(l: Landmark) {
  const g = new THREE.Group(), m = new Mesher(), f = new Mesher(), azure = C('#3f78bd'), deep = C('#2f62a8')
  disc(f, 0, 0, 0, l.r, 0.12, C('#cfc9bd'), 56)
  // Round podium in two tiers with white rims and a planted roof
  m.loft(0, 0, [{ y: 0, r: 58 }, { y: 16, r: 58 }], 56, azure, white, 0.05); disc(f, 0, 0, 16, 60, 2.2, white, 56)
  m.loft(0, 0, [{ y: 18, r: 53 }, { y: 31, r: 53 }], 56, azure, white, 0.05); disc(f, 0, 0, 31, 55, 2.4, white, 56); disc(f, 0, 0, 33.4, 52, 0.5, C('#5f8f4c'), 56)
  // Sail: wide at the foot, drawn in towards the shaft as it climbs
  const left = (y: number) => -3 - 46 * Math.max(0, 1 - (y - 33) / 281) ** 1.5, depth = (y: number) => 17 + 17 * Math.max(0, 1 - (y - 33) / 281) ** 1.2
  const sail = Array.from({ length: 21 }, (_, i) => { const y = 33 + i * 14.05, a = left(y), r = 30; return oval((a + r) / 2, 0, (r - a) / 2, depth(y), y, 2.5) }); m.skin(sail, azure, white, 0.02)
  // The sweep from the sail out to the sky deck
  const sweep = [[314, -3, 17], [325, -6, 18], [334, -13, 21], [341, -23, 26], [347, -37, 32], [352, -54, 38]].map(([y, a, d]) => oval((a + 28) / 2, 0, (28 - a) / 2, d, y, 2.3)); f.skin(sweep, C('#dfe6ee'), white)
  // Shaft with the raked 450 m crown
  const shaft = (y: number | ((x: number) => number), k = 0) => oval(25, 0, 17 - k, 25 - k * 1.5, y, 5)
  m.skin([shaft(33), shaft(180, 0.6), shaft(330, 1.4), shaft((x) => 418 + ((x - 9.8) / 30.4) * 32, 1.8)], deep, white, 0.03)
  // Sky deck, lounge and helipad
  f.skin([oval(-7, 0, 50, 40, 352), oval(-7, 0, 50, 40, 356)], white, white); m.skin([oval(-15, 0, 37, 29, 356), oval(-15, 0, 36, 28, 366)], azure, white, 0.06); f.skin([oval(-15, 0, 40, 32, 366), oval(-15, 0, 40, 32, 368)], white, white)
  m.skin([oval(-13, 0, 29, 23, 368), oval(-13, 0, 28, 22, 377)], azure, white, 0.06); f.skin([oval(-13, 0, 31, 25, 377), oval(-13, 0, 31, 25, 379)], white, white); disc(f, -17, 0, 379, 14, 0.4, C('#39424d'), 32)
  g.add(new THREE.Mesh(m.build(), facade), new THREE.Mesh(f.build(), paint))
  const pad = new THREE.Mesh(new THREE.RingGeometry(10.5, 11.8, 36), new THREE.MeshBasicMaterial({ color: '#ffd23c' })); pad.rotation.x = -Math.PI / 2; pad.position.set(-17, 379.6, 0); g.add(pad)
  const H = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), new THREE.MeshBasicMaterial({ map: textTexture('H', { w: 128, h: 128 }), transparent: true })); H.rotation.x = -Math.PI / 2; H.position.set(-17, 379.7, 0); g.add(H)
  // White ribs: the great curve that runs from the deck down to the podium, front and back
  for (const s of [1, -1]) {
    tube(g, [[-55, 353, s * 8], [-40, 348, s * 27], [-22, 340, s * 25], [-7, 322, s * 20], [3, 290, s * 20], [8, 240, s * 22], [9.5, 160, s * 27], [10, 90, s * 31], [10, 33, s * 35]], 1.9, steel, 70)
    tube(g, [[40.6, 33, s * 22], [40.2, 180, s * 21.4], [39.2, 330, s * 20.4], [38.6, 446, s * 20]], 0.9, steel); tube(g, [[11, 340, s * 20], [11, 418, s * 20], [25, 432.5, s * 22.6], [38.6, 447.5, s * 20]], 0.9, steel)
    for (let y = 62; y < 314; y += 28) tube(g, [0, 0.25, 0.5, 0.75, 1].map((k) => { const a = left(y), c = (a + 30) / 2, w = (30 - a) / 2, x = a + 1 + k * (9 - a - 1), q = Math.max(0, 1 - Math.abs((x - c) / w) ** 2.5); return [x, y, s * (depth(y) * q ** 0.4 + 0.25)] }), 0.45, steel, 16)
  }
  for (const [y, a, b, x] of [[352.5, 50.5, 40.5, -7], [17, 60.4, 60.4, 0], [32, 55.4, 55.4, 0]]) tube(g, [...oval(x, 0, a, b, y, 2, 40), [x + a, y, 0]], 0.4, glow, 90)
  vMark(g, 25, 392, 23.4, 21, 0); vMark(g, 25, 392, -23.4, 21, Math.PI); vMark(g, 41.4, 392, 0, 21, Math.PI / 2)
  sign(g, 'VENUS TOWER', 0, 24.6, 54.6, 44, 7); sign(g, 'VenusHQ | Venuswork.co.ke', 0, 9.5, 58.9, 36, 4, 0, '#0b2347')
  return { g, solids: [circleSolid(l.id, l.x, l.z, 58.4, 40)] }
}

/** Tech House, from the owner's blueprint: about 70 m wide, 100 m tall, with sweeping white bands and a roof garden. */
function techHouse(l: Landmark) {
  const g = new THREE.Group(), m = new Mesher(), f = new Mesher(), blueGlass = C('#4a78a8'), warm = C('#d8c39a')
  disc(f, 0, 0, 0, l.r - 2, 0.12, C('#cfc9bd'))
  let y = 0
  for (const [i, [a, b, h, x, z]] of [[35, 33, 10, 0, 0], [34.5, 32.5, 10, 0, 0], [33.5, 31, 11, 0, -0.5], [32, 29, 11, 1, -1.5], [29.5, 26, 11, 2.5, -3], [25, 22, 11, 5, -5]].entries()) {
    m.skin([oval(x, z, a, b, y, 3.4), oval(x, z, a - 0.5, b - 0.5, y + h, 3.4)], i < 2 ? warm : blueGlass, white, i < 2 ? 0.05 : 0.03); y += h
    f.skin([oval(x, z, a + 1.6, b + 1.6, y, 3.4), oval(x, z, a + 1.6, b + 1.6, y + 1.7, 3.4)], white, white); y += 1.7
  }
  m.loft(12, -10, [{ y: y - 1, r: 14.5 }, { y: 97, r: 14.5 }], 32, blueGlass, white, 0.02); disc(f, 12, -10, 88, 15.6, 1.2, white, 32); disc(f, 12, -10, 97, 16, 3, white, 32)
  // Roof garden on the west side
  f.skin([oval(-6, -2, 20, 17, y, 3), oval(-6, -2, 20, 17, y + 0.8, 3)], C('#5f8f4c'), C('#5f8f4c'))
  for (const [x, z, k] of [[-20, 4, 1], [-15, -9, 1.3], [-12, 8, 1.1], [-6, 2, 1.5], [-3, 11, 0.9], [-9, -14, 1], [-21, -4, 0.8], [2, 7, 1.1]]) f.loft(x, z, [{ y, r: 0.4 }, { y: y + 2.4 * k, r: 0.4 }, { y: y + 3.2 * k, r: 3 * k }, { y: y + 6 * k, r: 2.3 * k }, { y: y + 8 * k, r: 0.3 }], 8, C('#4f7f3a'), C('#4f7f3a'))
  // The dark, framed logo wall on the south front
  const panel = (z: number, y0: number, y1: number, w: number, c: THREE.Color) => f.skin([oval(4, z - 14, w, 16, y0, 5), oval(4, z - 15, w - 1, 16, (y0 + y1) / 2, 5), oval(4, z - 17, w - 2.5, 16, y1, 5)], c, c)
  panel(33.5, 22, 67, 18, white); panel(34.4, 24, 65, 16, dark)
  g.add(new THREE.Mesh(m.build(), facade), new THREE.Mesh(f.build(), paint))
  sign(g, 'TECH', 4, 39, 36.2, 20, 7); sign(g, 'HOUSE', 4, 31.5, 36.4, 20, 7)
  const hexagon = [0, 1, 2, 3, 4, 5, 6].map((i) => [4 + Math.sin(i * Math.PI / 3) * 6, 53 + Math.cos(i * Math.PI / 3) * 6, 35.4]); for (let i = 0; i < 6; i++) tube(g, [hexagon[i], hexagon[i + 1]], 0.45, glow, 1)
  for (const x of [1.8, 6.2]) tube(g, [[x, 50, 35.5], [x, 56, 35.3]], 0.45, glow, 1); tube(g, [[1.8, 53, 35.4], [6.2, 53, 35.4]], 0.45, glow, 1)
  // White ribbon that rises from the west corner, crosses above the entrance and drops to the east
  tube(g, [[-37, 13, 8], [-34, 17, 24], [-20, 22, 34.5], [-4, 23, 37], [12, 19, 37.2], [23, 11, 35.5], [30, 0.5, 33]], 1.7, steel, 60); tube(g, [[-36, 36, 6], [-32, 45, 21], [-19, 58, 29], [-13, 67, 24]], 1.3, steel)
  tube(g, [[-36.6, 11, 4], [-34.6, 11, 25], [-20, 11, 34.6], [0, 11, 35.2], [20, 11, 34.6]], 0.35, glow, 40)
  return { g, solids: [{ id: l.id, x: l.x, z: l.z, r: 38, pts: oval(l.x, l.z, 35.4, 33.4, 0, 3.4, 32).map((p) => [p[0], p[2]] as [number, number]) }] }
}

/** Pruden Industries: the satellite company's offices beside the ground station from its blueprint. */
function prudenIndustries(l: Landmark) {
  const g = new THREE.Group(), m = new Mesher(), f = new Mesher(), silver = C('#dfe4ea'), gold = C('#e0a92e'), navy = C('#2b5f9e')
  disc(f, 0, 0, 0, l.r - 4, 0.12, C('#b7b4ac'))
  m.box(0, 0, -30, 72, 24, 20, navy, 0, 0.02); f.box(0, 24, -30, 75, 1.6, 23, silver); m.box(-22, 25, -30, 22, 60, 17, navy, 0, 0.02); f.box(-22, 85, -30, 25, 2, 20, silver); f.box(-22, 87, -30, 14, 1, 10, gold)
  // Ground station: two low glazed floors with white eaves, a pedestal and the tracking dish
  m.skin([oval(0, 12, 25, 19, 0, 3), oval(0, 12, 25, 19, 5, 3)], navy, silver, 0.05); f.skin([oval(0, 12, 28, 22, 5, 3), oval(0, 12, 28, 22, 6.2, 3)], silver, silver)
  m.skin([oval(0, 11, 16, 13, 6, 3), oval(0, 11, 16, 13, 10.5, 3)], navy, silver, 0.05); f.skin([oval(0, 11, 18.5, 15, 10.5, 3), oval(0, 11, 18.5, 15, 11.6, 3)], silver, silver)
  m.loft(0, 10, [{ y: 11.6, r: 8 }, { y: 16, r: 7 }], 20, navy, silver, 0.05); f.loft(0, 10, [{ y: 16, r: 5 }, { y: 27, r: 3 }], 16, silver, silver); f.box(0, 24, 10, 9, 5, 5, C('#8d98a5'))
  g.add(new THREE.Mesh(m.build(), facade), new THREE.Mesh(f.build(), paint))
  const dish = trackingDish(19); dish.position.set(0, 29, 11); dish.rotation.x = 0.85; g.add(dish)
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), new THREE.MeshBasicMaterial({ map: logoTexture('P', true), transparent: true })); mark.position.set(-22, 72, -21.3); g.add(mark)
  sign(g, 'PRUDEN INDUSTRIES', 12, 18, -19.8, 44, 6, 0, '#0b2347'); sign(g, 'GROUND STATION', 0, 8.4, 24.4, 20, 2.6, 0, '#0b2347')
  const rect = (x: number, z: number, w: number, d: number): Solid => ({ id: l.id, x: l.x + x, z: l.z + z, r: Math.hypot(w, d) / 2, pts: [[l.x + x - w / 2, l.z + z - d / 2], [l.x + x + w / 2, l.z + z - d / 2], [l.x + x + w / 2, l.z + z + d / 2], [l.x + x - w / 2, l.z + z + d / 2]] })
  return { g, solids: [rect(0, -30, 72, 20), { id: l.id, x: l.x, z: l.z + 12, r: 27, pts: oval(l.x, l.z + 12, 25.3, 19.3, 0, 3, 28).map((p) => [p[0], p[2]] as [number, number]) }] }
}

/** Teravex Labs, from the owner's blueprint: a 340 m round campus with twin raked towers, 280 m tall. */
function teravexLabs(l: Landmark) {
  const g = new THREE.Group(), m = new Mesher(), f = new Mesher(), teal = C('#3f8790'), slate = C('#3a424c'), pale = C('#d5dade')
  disc(f, 0, 0, 0, l.r, 0.12, C('#c4c1ba'), 72)
  // Public ring: glass front, white rim and a sloping glass skirt
  m.loft(0, 0, [{ y: 0, r: 168 }, { y: 12, r: 168 }], 72, teal, white, 0.05); disc(f, 0, 0, 12, 170, 3, white, 72)
  m.loft(0, 0, [{ y: 15, r: 162 }, { y: 36, r: 126 }], 72, C('#6fb3bd'), slate, 0.02)
  // The floating upper disc: dark underside, glazed edge, panelled roof
  f.loft(0, 0, [{ y: 36, r: 112 }, { y: 47, r: 141 }], 72, slate, slate); m.loft(0, 0, [{ y: 47, r: 141 }, { y: 53, r: 142 }], 72, teal, slate, 0.02)
  for (let i = 0; i < 36; i++) { // alternate glass and slate roof panels, as drawn
    const p = (k: number, r: number, y: number) => { const a = (k / 36) * Math.PI * 2; return [Math.cos(a) * r, y, Math.sin(a) * r] }, A = p(i, 142, 53), B = p(i + 1, 142, 53), D = p(i, 80, 70), E = p(i + 1, 80, 70), c = Math.floor(i / 4) % 3 === 1 ? C('#7cc0c8') : slate, n = [Math.cos(((i + 0.5) / 36) * Math.PI * 2) * 0.26, 0.965, Math.sin(((i + 0.5) / 36) * Math.PI * 2) * 0.26]
    f.tri(A, D, B, n, c); f.tri(B, D, E, n, c)
  }
  m.loft(0, 0, [{ y: 66, r: 80 }, { y: 77, r: 80 }], 60, teal, white, 0.05); disc(f, 0, 0, 77, 83, 3, white, 60); disc(f, 0, 0, 80, 62, 0.5, pale, 48)
  for (let i = -3; i <= 3; i++) f.box(i * 6.4, 80.6, 0, 5.4, 0.7, 46, C('#16243c')) // solar array
  for (const s of [-1, 1]) { f.box(0, 40, s * 112, 26, 34, 64, pale); m.box(0, 0, s * 158, 34, 24, 26, teal, 0, 0.05); f.box(0, 24, s * 158, 37, 2, 29, white) } // north and south wings
  // Twin towers: upright inner face, raked outer face, sloping crown
  for (const s of [-1, 1]) {
    const e = [s * 0.947, -0.322], q = [-e[1], e[0]], P = (r: number, t: number, y: number) => [e[0] * r + q[0] * t, y, e[1] * r + q[1] * t]
    const ring = (inner: number, outer: number, half: number, y0: number, y1 = y0) => [P(inner, -half, y0), P(outer, -half, y1), P(outer, half, y1), P(inner, half, y0)]
    const levels = [[96, 146, 41, 48, 48], [97, 141, 36, 120, 118], [98, 135, 30, 200, 194], [99, 129, 24, 280, 262]] as const
    m.skin(levels.map((v) => ring(v[0], v[1], v[2], v[3], v[4])), teal, pale, 0.02)
    f.skin(levels.map((v) => ring(v[0] - 3, v[0] + 6, v[2] * 0.3, v[3] === 280 ? 285 : v[3])), pale, pale) // slim white spine on the inner face
    f.skin([ring(92, 151, 46, 47), ring(92, 149, 45, 60)], slate, slate)
    for (const t of [-1, 1]) tube(g, levels.map((v) => P(v[1] + 0.3, t * (v[2] + 0.3), v[4])), 0.7, steel)
    tube(g, [P(146, -41, 52), P(139, 6, 130), P(133, 28, 214)], 0.6, steel)
  }
  g.add(new THREE.Mesh(m.build(), facade), new THREE.Mesh(f.build(), paint))
  const copper = new THREE.LineBasicMaterial({ color: '#e08a4a' }), lines: number[] = [], at = (a: number, k: number) => [Math.cos(a) * (142 - 62 * k), 53.35 + 17 * k, Math.sin(a) * (142 - 62 * k)]
  for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2, b = ((i + 1) / 72) * Math.PI * 2; if (i % 2 === 0) lines.push(...at(a, 0), ...at(a, 1)); for (const k of [0.02, 0.35, 0.68, 0.98]) lines.push(...at(a, k), ...at(b, k)) }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)); g.add(new THREE.LineSegments(lg, copper))
  tube(g, [...oval(0, 0, 170.4, 170.4, 13.5, 2, 60), [170.4, 13.5, 0]], 0.5, glow, 140)
  sign(g, 'TERAVEX LABS', 0, 17, 171.3, 30, 5, 0, '#0b2347'); sign(g, 'AI for Africa', 0, 10, 171.3, 20, 3, 0, '#0b2347')
  return { g, solids: [circleSolid(l.id, l.x, l.z, 168.4, 60), { id: l.id, x: l.x, z: l.z + 158, r: 22, pts: [[l.x - 17, l.z + 145], [l.x + 17, l.z + 145], [l.x + 17, l.z + 171], [l.x - 17, l.z + 171]] as [number, number][] }, { id: l.id, x: l.x, z: l.z - 158, r: 22, pts: [[l.x - 17, l.z - 171], [l.x + 17, l.z - 171], [l.x + 17, l.z - 145], [l.x - 17, l.z - 145]] as [number, number][] }] }
}

function kitoExchange(l: Landmark) { // stacked drums in warm stone
  const g = new THREE.Group(), m = new Mesher(), f = new Mesher(); let y = 0
  disc(f, 0, 0, 0, l.r - 4, 0.12, C('#c9bca4'))
  for (const [r, h] of [[24, 24], [20, 52], [16, 40], [11, 22]]) { m.loft(0, 0, [{ y, r }, { y: y + h, r }], 24, C('#cf9f72'), C('#8f6a48'), 0.1); disc(f, 0, 0, y + h - 0.5, r + 1.2, 1.6, C('#f0dfc2'), 24); y += h }
  f.loft(0, 0, [{ y, r: 11.5 }, { y: y + 9, r: 0.4 }], 24, C('#a8542f'), C('#a8542f'))
  g.add(new THREE.Mesh(m.build(), facade), new THREE.Mesh(f.build(), paint)); sign(g, 'KITO EXCHANGE', 0, 8, 24.6, 22, 3.6, 0, '#4a2413')
  return { g, solids: [circleSolid(l.id, l.x, l.z, 24.3, 22)] }
}

const MAKERS: Record<string, (l: Landmark) => { g: THREE.Group; solids: Solid[] }> = { 'venus-tower': venusTower, 'artir-networks': atirNetwork, 'tech-house': techHouse, 'pruden-industries': prudenIndustries, 'deon-industries': deonIndustries, 'teravex-labs': teravexLabs, 'kito-exchange': kitoExchange }
export function buildLandmarks(list: Landmark[]) {
  const root = new THREE.Group(), solids: Solid[] = []
  for (const l of list) { const r = MAKERS[l.id](l); r.g.name = l.id; r.g.position.set(l.x, 0, l.z); root.add(r.g); solids.push(...r.solids) }
  return { root, solids }
}
