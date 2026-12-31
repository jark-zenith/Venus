// Draws the Deon Cub stages: the lay-by, bay markings, a shelter with a sign, and passengers who get in and out.
import * as THREE from 'three'
import { BAY, BAYS, DEEP, type Stage } from '../city/stages'
import type { Rank } from '../city/traffic'
import { citizenGeometry } from './character'
import { Mesher, rng } from './geometry'
import { LAYERS, paint } from './materials'

const C = (s: string) => new THREE.Color(s), EACH = 3
export function buildStands(stages: Stage[]) {
  const root = new THREE.Group(), ground = new Mesher(), lines = new Mesher(), solid = new Mesher(), r = rng(77), half = (BAYS * BAY) / 2
  const at = (s: Stage, u: number, o: number): [number, number] => [s.x + s.dx * u - s.dz * o, s.z + s.dz * u + s.dx * o] // along the kerb, and away from the road
  const glass = new THREE.MeshBasicMaterial({ color: '#bfe0ee', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
  const boards: THREE.PlaneGeometry[] = [], names = document.createElement('canvas'); names.width = 1024; names.height = 128 * Math.max(1, stages.length); const ink = names.getContext('2d')!
  for (const [k, s] of stages.entries()) {
    const rot = Math.atan2(s.dz, s.dx), box = (u: number, o: number, y: number, l: number, d: number, h: number, c: string) => { const [x, z] = at(s, u, o); solid.box(x, y, z, l, h, d, C(c), rot) }
    ground.polygon([at(s, -half - 6, -DEEP / 2 - 0.2), at(s, half + 6, -DEEP / 2 - 0.2), at(s, half, DEEP / 2), at(s, -half, DEEP / 2)], 0.045, C('#57595f')); ground.polygon([at(s, -half, DEEP / 2), at(s, half, DEEP / 2), at(s, half, DEEP / 2 + 3.2), at(s, -half, DEEP / 2 + 3.2)], 0.045, C('#cfc6b4'))
    for (let i = 0; i <= BAYS; i++) lines.ribbon([at(s, -half + i * BAY, -DEEP / 2 + 0.2), at(s, -half + i * BAY, DEEP / 2 - 0.1)], 0.14, 0.055, C('#ffd21f')); lines.ribbon([at(s, -half, DEEP / 2 - 0.1), at(s, half, DEEP / 2 - 0.1)], 0.16, 0.055, C('#ffd21f'))
    for (let i = 0; i < BAYS; i++) { const u = -half + (i + 0.5) * BAY; lines.polygon([at(s, u + 1.1, 0), at(s, u - 0.5, 0.65), at(s, u - 0.5, -0.65)], 0.055, C('#f1eee4')) } // arrow the way the Cubs leave
    // Shelter: posts, roof with a light strip, bench, bin and the name board
    const back = DEEP / 2 + 2.7; for (const u of [-3.6, 0, 3.6]) box(u, back, 0, 0.12, 0.12, 2.6, '#2f3a45'); for (const u of [-3.6, 3.6]) box(u, back - 1.7, 0, 0.1, 0.1, 2.6, '#2f3a45')
    box(0, back - 0.85, 2.6, 7.8, 2.3, 0.14, '#1d4fa3'); box(0, back - 1.98, 2.52, 7.8, 0.08, 0.3, '#ffd21f'); box(0, back - 0.4, 0.46, 4.6, 0.45, 0.08, '#a7794e'); for (const u of [-2, 2]) box(u, back - 0.4, 0, 0.1, 0.4, 0.46, '#2f3a45'); box(4.6, back - 0.3, 0, 0.5, 0.5, 0.95, '#2f6b4a')
    box(-half - 0.4, DEEP / 2 + 0.7, 0, 0.12, 0.12, 3.1, '#2f3a45'); box(-half - 0.4, DEEP / 2 + 0.7, 2.5, 0.1, 0.95, 0.95, '#1d4fa3')
    const y = k * 128; ink.fillStyle = '#0b2347'; ink.fillRect(0, y, 1024, 128); ink.fillStyle = '#ffd21f'; ink.fillRect(0, y, 1024, 8); ink.textBaseline = 'middle'; ink.font = '700 40px "Trebuchet MS", system-ui, sans-serif'; ink.fillText('DEON CUB STAGE', 28, y + 70); ink.fillStyle = '#fff'; ink.font = '600 30px "Trebuchet MS", system-ui, sans-serif'; ink.textAlign = 'right'; ink.fillText(s.name, 1000, y + 70, 560); ink.textAlign = 'left'
    box(0, back - 1.95, 2.72, 6.5, 0.1, 0.86, '#0b2347')
    for (const [o, turn] of [[back - 2.02, 0], [back - 1.88, Math.PI]] as const) { const g = new THREE.PlaneGeometry(6.4, 0.8), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (k + 1 - uv.getY(i)) / stages.length); const [x, z] = at(s, 0, o); g.rotateY(Math.atan2(s.dz, -s.dx) + turn); g.translate(x, 3.15, z); boards.push(g) }
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.9), glass), [px, pz] = at(s, 0, back); pane.position.set(px, 1.45, pz); pane.rotation.y = Math.atan2(s.dz, -s.dx); root.add(pane)
  }
  const flat = new THREE.Mesh(ground.build(), LAYERS[3]), marks = new THREE.Mesh(lines.build(), LAYERS[3]); flat.renderOrder = -14.6; marks.renderOrder = -14.5; flat.userData.flat = marks.userData.flat = true; root.add(flat, marks, new THREE.Mesh(solid.build(), paint))
  const map = new THREE.CanvasTexture(names); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; const face = new THREE.MeshBasicMaterial({ map }); for (const g of boards) root.add(new THREE.Mesh(g, face))
  // Passengers. Each waits by the shelter; when a Cub calls, one gets in, and someone who rode earlier gets out.
  const folk = stages.flatMap((s, k) => Array.from({ length: EACH }, (_, i) => ({ s, k, home: at(s, (i - 1) * 2.1 + (r() - 0.5), DEEP / 2 + 1.2 + r() * 0.7) as [number, number], turn: r() * 0.8 - 0.4, /** 0 at the shelter, 1 inside a Cub. */ in: i === 2 ? 1 : 0, go: i === 2 ? 1 : 0, bay: 0, size: 0.95 + r() * 0.1 })))
  const people = (['female', 'male'] as const).map((b, j) => { const o = new THREE.InstancedMesh(citizenGeometry(b), paint, Math.ceil(folk.length / 2)); o.frustumCulled = false; o.count = folk.filter((_, i) => i % 2 === j).length; root.add(o); return o }), cloth = ['#ffffff', '#f0b23c', '#4b8dff', '#58c9b9', '#e8705a']
  folk.forEach((_, i) => people[i % 2].setColorAt(i >> 1, C(cloth[Math.floor(r() * cloth.length)])))
  const seen = new Set<object>(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), z3 = new THREE.Vector3()
  return {
    root,
    tick(dt: number, rank: Rank) {
      for (const s of stages) rank.bays.get(s.id)!.forEach((c, bay) => {
        const call = c?.call; if (!call || call.state !== 'in' || seen.has(call)) return; seen.add(call)
        const mine = folk.filter((f) => f.s === s && f.in === f.go), out = mine.find((f) => f.go === 1), inn = mine.find((f) => f.go === 0); if (out) { out.go = 0; out.bay = bay } if (inn) { inn.go = 1; inn.bay = bay }
      })
      if (seen.size > 60) for (const c of seen) { seen.delete(c); if (seen.size < 30) break }
      folk.forEach((f, i) => {
        const door = at(f.s, half - (f.bay + 0.5) * BAY, DEEP / 2 - 0.5), l = Math.hypot(door[0] - f.home[0], door[1] - f.home[1]) || 1, was = f.in; f.in = f.go > f.in ? Math.min(1, f.in + (dt * 1.3) / l) : Math.max(0, f.in - (dt * 1.3) / l)
        const moving = f.in !== was, k = f.in, x = f.home[0] + (door[0] - f.home[0]) * k, z = f.home[1] + (door[1] - f.home[1]) * k, a = moving ? Math.atan2((door[0] - f.home[0]) * (f.go || -1), (door[1] - f.home[1]) * (f.go || -1)) : Math.atan2(f.s.dz, -f.s.dx) + f.turn
        people[i % 2].setMatrixAt(i >> 1, m.compose(p.set(x, 0.05 + (moving ? Math.abs(Math.sin(k * l * 3.6)) * 0.04 : 0), z), q.setFromAxisAngle(up, a), z3.setScalar(k >= 1 ? 0 : f.size)))
      }); for (const o of people) o.instanceMatrix.needsUpdate = true
    },
  }
}
