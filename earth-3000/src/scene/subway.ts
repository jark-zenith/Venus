// Draws the subway: entrances in the street, the platform, the train and the tunnel, and moves the User through them.
import * as THREE from 'three'
import { viewCamera } from '../city/camera'
import { type Input, type PlayerState, spawn, stepPlayer } from '../city/player'
import { aboard, DOOR, DOORS, doorsOpen, GATE, HALL, hallSolids, inDoorway, type Line, MACHINE, newLine, STAIRS, START, type Station, stationOf, STATIONS, stepLine, stopsBetween, TRAIN, trainX, travelled, wait } from '../city/subway'
import { get, live, set, toast } from '../lib/store'
import { citizenGeometry } from './character'
import { Mesher, textTexture } from './geometry'
import { paint } from './materials'

const C = (s: string) => new THREE.Color(s), H = 3.9, BLUE = '#0b2f73', GOLD = '#ffc93c'
/** Boxes have no underside, so every ceiling is its own sheet, seen from below. */
const ceiling = (w: number, d: number, y: number, z: number, c: string) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color: c })); o.rotation.x = Math.PI / 2; o.position.set(0, y, z); return o }
/** Stairs under a canopy, with a tall sign that can be seen down the street. */
export function subwayEntrances() {
  const root = new THREE.Group(), m = new Mesher()
  for (const s of STATIONS) {
    const b = (x: number, y: number, z: number, w: number, h: number, d: number, c: string) => m.box(s.x + x, y, s.z + z, w, h, d, C(c))
    b(0, 0.05, 0, 7, 0.06, 5.4, '#cfc6b4'); b(0, 0.11, -0.3, 4, 0.02, 3.8, '#0a0f16'); for (let i = 0; i < 7; i++) b(0, 0.13, 1.4 - i * 0.5, 3.8, 0.012, 0.24, ['#b9b2a4', '#9c968a', '#7f7a70', '#625e57', '#47443f', '#2f2d2a', '#1c1b1a'][i])
    for (const x of [-2.1, 2.1]) { b(x, 0.1, -0.3, 0.14, 1, 3.9, BLUE); for (const z of [-2.2, 1.7]) b(x, 0.1, z, 0.16, 2.9, 0.16, '#2f3a45') } b(0, 0.1, -2.25, 4.3, 1, 0.14, BLUE)
    b(0, 3, -0.3, 5, 0.16, 5, '#f4f7fb'); b(0, 2.86, 2.2, 5, 0.42, 0.1, BLUE); b(3.1, 0.1, 2, 0.24, 5.6, 0.24, '#2f3a45')
    const face = (w: number, h: number, t: string, o: object, x: number, y: number, z: number, ry = 0) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: textTexture(t, o) })); p.position.set(s.x + x, y, s.z + z); p.rotation.y = ry; root.add(p) }
    b(3.1, 4.3, 2, 2, 1.5, 0.2, BLUE); for (const [z, r] of [[2.12, 0], [1.88, Math.PI]] as const) { face(1.9, 0.9, 'SUBWAY', { w: 256, h: 120, bg: BLUE, fg: GOLD }, 3.1, 5.28, z, r); face(1.9, 0.42, s.name, { w: 256, h: 56, bg: '#fff', fg: '#0b2545' }, 3.1, 4.6, z, r) } face(4.6, 0.38, `Subway · ${s.name}`, { w: 640, h: 52, bg: BLUE }, 0, 3.07, 2.26)
  }
  root.add(new THREE.Mesh(m.build(), paint)); return root
}

/** A platform, its tunnel mouths and its signs. The signs are painted again for each station. */
function hall() {
  const root = new THREE.Group(), m = new Mesher(), glow = new Mesher(), { x: X, z: Z } = HALL, L = 300, b = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: string) => m.box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, C(c))
  b(-X, X, -0.2, 0, -Z, Z + 0.3, '#cfd3d2'); for (let x = -X + 2; x < X; x += 2) b(x - 0.02, x + 0.02, 0, 0.006, -Z, Z, '#aab0b0'); b(GATE, X, 0, 0.01, Z - 0.9, Z - 0.6, GOLD)
  b(-X, X, 0, H, -Z - 0.3, -Z, '#eef3f6'); b(-X, X, 1, 1.35, -Z, -Z + 0.03, BLUE); for (const s of [-1, 1]) b(s > 0 ? X : -X - 0.3, s > 0 ? X + 0.3 : -X, 0, H, -Z, Z + 0.3, '#e3eaee'); b(-X - 0.3, X + 0.3, H, H + 0.2, -Z - 0.3, 9.6, '#3b4752')
  for (let x = -X + 5; x < X; x += 10) { b(x - 0.25, x + 0.25, 0, H, -Z + 0.9, -Z + 1.4, '#9fb0bd'); for (const [z, d] of [[0, 0.4], [3.6, 0.3]]) { glow.box(x, H - 0.1, z, 7, 0.05, d, C('#fff8e6')); const o = ceiling(7, d, H - 0.11, z, '#fff8e6'); o.position.x = x; root.add(o) } }
  for (const s of [-1, 1]) b(s > 0 ? X + 0.3 : -L, s > 0 ? L : -X - 0.3, -1, H + 0.2, Z - 0.1, Z + 0.1, '#2b333b')
  let from = -X; for (const d of [...DOORS, null]) { const to = d === null ? X : d - DOOR / 2; b(from, to, 0, 0.5, Z + 0.1, Z + 0.3, '#5b6b77'); b(from, to, 2.5, 2.9, Z + 0.1, Z + 0.3, BLUE); for (let x = from; x <= to + 0.01; x += (to - from) / Math.max(1, Math.round((to - from) / 3))) b(x - 0.05, x + 0.05, 0.5, 2.5, Z + 0.1, Z + 0.3, '#5b6b77'); if (d !== null) { b(d - DOOR / 2, d + DOOR / 2, 2.5, 2.9, Z + 0.1, Z + 0.3, GOLD); from = d + DOOR / 2 } }
  b(GATE - 0.06, GATE + 0.06, 0, 1.15, -Z, -1, '#7c8b97'); b(GATE - 0.06, GATE + 0.06, 0, 1.15, 1, Z, '#7c8b97'); for (const z of [-1, 1]) b(GATE - 0.6, GATE + 0.6, 0, 1.1, z - 0.12, z + 0.12, '#33414d')
  b(MACHINE.x - 1.2, MACHINE.x + 1.2, 0, 2.1, -Z, -Z + 0.8, BLUE); for (const s of [-0.58, 0.58]) { b(MACHINE.x + s - 0.45, MACHINE.x + s + 0.45, 0.9, 1.7, -Z + 0.8, -Z + 0.83, '#0d1620'); glow.box(MACHINE.x + s, 1.0, -Z + 0.85, 0.76, 0.6, 0.02, C('#7fd0ff')) }
  for (let i = 0; i < 9; i++) b(-X + 0.02, -X + 0.5 - i * 0.05, i * 0.3, i * 0.3 + 0.15, -1.5, 1.5, i % 2 ? '#b9b2a4' : '#8f897d'); for (const x of [-4, 6, 20]) { b(x - 1.2, x + 1.2, 0.42, 0.5, -Z + 0.3, -Z + 0.8, '#a7794e'); for (const s of [-1, 1]) b(x + s - 0.06, x + s + 0.06, 0, 0.42, -Z + 0.35, -Z + 0.75, '#33414d') }
  root.add(ceiling(X * 2, Z * 2 + 0.6, H, 0, '#aebbc6'))
  const wing = new THREE.MeshBasicMaterial({ color: '#58c9f0', transparent: true, opacity: 0.55, side: THREE.DoubleSide }), gates = [-1, 1].map((s) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.8), wing); o.rotation.y = Math.PI / 2; o.position.set(GATE, 0.7, s * 0.5); root.add(o); return o })
  const plain = new THREE.MeshBasicMaterial({ vertexColors: true }); root.add(new THREE.Mesh(m.build(), paint), new THREE.Mesh(glow.build(), plain))
  const pane = new THREE.MeshBasicMaterial({ color: '#bfe0ee', transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }), glass = new THREE.Mesh(new THREE.PlaneGeometry(X * 2, 2), pane); glass.position.set(0, 1.5, Z + 0.2); root.add(glass)
  const spots: [THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>, () => string][] = [], words = { here: '', board: '' }
  const text = (say: () => string, w: number, h: number, x: number, y: number, z: number, ry = 0, bg = BLUE, fg = '#fff') => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial()); o.position.set(x, y, z); o.rotation.y = ry; o.userData = { w, h, bg, fg }; root.add(o); spots.push([o, say]) }
  for (const x of [-8, 4, 16]) { text(() => words.here, 5, 0.62, x, 2.35, -Z + 0.05); text(() => words.here, 4, 0.5, x + 2, 3.2, 8.95, Math.PI) } text(() => 'Tickets', 2.2, 0.42, MACHINE.x, 2.35, -Z + 0.82, 0, GOLD, '#0b2545'); text(() => 'Way out to the street', 2.9, 0.42, -X + 0.06, 3.15, 0, Math.PI / 2, '#1f7a4a')
  text(() => 'Tickets, please. Hold yours at the gate', 5, 0.45, GATE, 2.9, 0, -Math.PI / 2); text(() => 'Way out', 3, 0.45, GATE + 0.05, 2.9, 0, Math.PI / 2, '#1f7a4a'); text(() => words.board, 3.6, 0.6, 2, 3.35, 2.2, Math.PI, '#071019', '#ffb648'); text(() => words.board, 3.6, 0.6, 2, 3.35, 2.22, 0, '#071019', '#ffb648')
  const redraw = (o: (typeof spots)[number][0], t: string) => { const u = o.userData; if (u.t === t) return; u.t = t; o.material.map?.dispose(); o.material.map = textTexture(t, { w: 512, h: Math.round((512 * u.h) / u.w), bg: u.bg, fg: u.fg }); o.material.needsUpdate = true }
  const folk = [[-2, -3.2, 0.3], [5, -2.4, 1], [9, 1.5, 0.2], [17, -1, -0.5], [22, 2, 0]], M = new THREE.Matrix4(), people = (['female', 'male'] as const).map((b, i) => { const mine = folk.filter((_, k) => k % 2 === i), o = new THREE.InstancedMesh(citizenGeometry(b), paint, mine.length); mine.forEach(([x, z, a], k) => o.setMatrixAt(k, M.makeRotationY(a).setPosition(x, 0, z))); root.add(o); return o })
  return { root, people, name(here: string) { words.here = here; for (const [o, f] of spots) redraw(o, f()) }, board(t: string) { if (words.board === t) return; words.board = t; for (const [o, f] of spots) redraw(o, f()) }, gate(open: boolean) { gates.forEach((o, i) => { o.visible = !open; o.position.z = (i ? 1 : -1) * 0.5 }) } }
}
/** One long car with seats, rails, windows and three pairs of sliding doors. */
function train() {
  const root = new THREE.Group(), m = new Mesher(), { half: X, near, far } = TRAIN, b = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: string) => m.box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, C(c)), W = '#eef3f8', T = 2.75
  b(-X, X, -0.45, 0.005, near, far, '#4a5661'); b(-X, X, 0.005, 0.015, near + 0.1, far - 0.1, '#71808c'); b(-X, X, T, T + 0.22, near, far, W); b(-X, X, -0.45, 0.9, far - 0.12, far, W); b(-X, X, 2.1, T, far - 0.12, far, W); b(-X, X, 0.55, 0.72, far - 0.01, far + 0.01, GOLD)
  for (let x = -X; x <= X; x += 3) b(x - 0.1, x + 0.1, 0.9, 2.1, far - 0.12, far, W); for (const s of [-1, 1]) b(s > 0 ? X - 0.15 : -X, s > 0 ? X : -X + 0.15, -0.45, T, near, far, BLUE)
  let from = -X; for (const d of [...DOORS, null]) { const to = d === null ? X : d - DOOR / 2; b(from, to, -0.45, 0.9, near, near + 0.12, W); b(from, to, 2.1, T, near, near + 0.12, W); b(from, to, 0.5, 0.72, near - 0.01, near + 0.13, GOLD); for (const x of [from, (from + to) / 2, to]) b(x - 0.1, x + 0.1, 0.9, 2.1, near, near + 0.12, W); if (d !== null) { b(d - DOOR / 2, d + DOOR / 2, 2.35, T, near, near + 0.12, BLUE); from = d + DOOR / 2 } }
  for (let x = -18; x <= 18; x += 4) { b(x - 1.6, x + 1.6, 0.4, 0.5, 7.6, 8.15, '#1d5fd1'); b(x - 1.6, x + 1.6, 0.5, 1.05, 8.05, 8.17, '#1d5fd1') } b(-X + 0.4, X - 0.4, 2.15, 2.19, 6.78, 6.82, GOLD); for (const x of [-16, -6, 6, 16]) b(x - 0.03, x + 0.03, 0, T, 6.77, 6.83, GOLD)
  for (let x = -18; x <= 18; x += 4) { const o = ceiling(2.8, 0.3, T - 0.02, 6.8, '#fffbee'); o.position.x = x; root.add(o) } root.add(new THREE.Mesh(m.build(), paint))
  root.add(ceiling(X * 2, far - near, T - 0.005, (near + far) / 2, '#dfe7ee'))
  const face = new THREE.MeshLambertMaterial({ color: '#c9d6e2' }), leaves = DOORS.flatMap((d) => [-1, 1].map((s) => { const o = new THREE.Mesh(new THREE.BoxGeometry(DOOR / 2, 2.35, 0.06), face), x = d + (s * DOOR) / 4; o.position.set(x, 1.17, near + 0.06); root.add(o); return [o, x, s] as const }))
  const riders = [[-15, 0.1], [-7, 0.2], [3, -0.1], [10, 0], [17, 0.2]], M = new THREE.Matrix4(), people = (['female', 'male'] as const).map((g, i) => { const mine = riders.filter((_, k) => k % 2 === i), o = new THREE.InstancedMesh(citizenGeometry(g), paint, mine.length); mine.forEach(([x, a], k) => o.setMatrixAt(k, M.makeRotationY(Math.PI + a).setPosition(x, 0, 7.15))); root.add(o); return o })
  return { root, people, doors(k: number) { for (const [o, x, s] of leaves) o.position.x = x + s * k * (DOOR / 2 - 0.04) } }
}
function tunnel() {
  const root = new THREE.Group(), m = new Mesher(), L = 300, wall = new Mesher(), lamps = new Mesher(), GAP = 12
  m.box(0, -1.1, 7, L * 2, 0.1, 5.6, C('#2a2724')); for (const z of [6.1, 7.5]) m.box(0, -1, z, L * 2, 0.16, 0.09, C('#9aa5ac')); m.box(0, -1, 9.2, L * 2, H + 1.2, 0.3, C('#333d46')); m.box(0, H, 7, L * 2, 0.2, 5, C('#262e35')); wall.box(0, -1, 4.9, L * 2, H + 1.2, 0.2, C('#2b333b'))
  root.add(ceiling(L * 2, 4.6, H - 0.01, 7.1, '#1d242a'))
  for (let x = -96; x <= 96; x += GAP) { lamps.box(x, 2.3, 9, 1.6, 0.16, 0.06, C('#ffe9b0')); lamps.box(x + 6, 0, 9, 0.5, H, 0.08, C('#46525d')) }
  const side = new THREE.Mesh(wall.build(), paint), lights = new THREE.Mesh(lamps.build(), new THREE.MeshBasicMaterial({ vertexColors: true })); root.add(new THREE.Mesh(m.build(), paint), side, lights); return { root, side, at(d: number) { lights.position.x = -(d % GAP) } }
}

/** The underground, made the first time someone goes down. "hide" takes the city away while the User is below. */
export function subway(hide: (on: boolean) => void) {
  const root = new THREE.Group(); root.visible = false; let kit: null | { h: ReturnType<typeof hall>; t: ReturnType<typeof train>; w: ReturnType<typeof tunnel> } = null
  let here: null | { at: Station; me: PlayerState; outside: PlayerState; line: Line; to: Station | null; wasOpen: boolean } = null; const areas = [{ x: 0, z: 0, r: 200 }]
  const ticket = () => { const t = get().ticket; return !!here && t?.from === here.at.id }
  const show = (s: Station) => { root.position.set(s.x, 0, s.z); kit!.h.name(s.name) }
  const drop = () => { if (!here) return; here = null; root.visible = false; hide(false); set({ under: null }) }
  const enter = (id: string) => {
    const s = stationOf(id); if (!s || live.ride || here) return
    if (!kit) { kit = { h: hall(), t: train(), w: tunnel() }; root.add(kit.h.root, kit.t.root, kit.w.root) }
    here = { at: s, me: spawn(START.x, START.z, Math.PI / 2), outside: live.player, line: newLine(), to: null, wasOpen: false }; show(s); root.visible = true; hide(true); live.yaw = -Math.PI / 2; live.pitch = 0.12; live.keys.clear()
    set({ under: { id: s.id, name: s.name, say: '', spot: null, riding: false }, panel: null, near: null, door: null, stage: null, station: null })
  }
  const leave = () => { if (!here || here.line.phase === 'ride') return; const s = here.at; drop(); live.player = spawn(s.x, s.z + 3.4, 0); live.yaw = Math.PI; live.pitch = 0.16; set({ panel: null }) }
  const act = () => { const u = get().under; if (u?.spot === 'exit') leave(); else if (u?.spot === 'tickets') set({ panel: 'subway' }) }
  const eye = new THREE.Vector3()
  return {
    root, enter, leave, drop, act, get on() { return !!here },
    /** Skips the rest of a ride. */ skip() { if (here?.line.phase === 'ride') here.line = { ...here.line, t: Math.max(here.line.t, here.line.time - 2.5) } },
    /** For the browser test. */ where: () => here && { station: here.at.id, x: here.me.x, z: here.me.z, phase: here.line.phase }, put(x: number, z: number) { if (here) here.me = spawn(x, z) },
    tick(raw: number, input: Input, cam: THREE.PerspectiveCamera) {
      const h = here!, k = kit!; if (live.player !== h.outside) { drop(); return null }
      const on = aboard(h.me.x, h.me.z), was = h.line.phase, t = get().ticket; h.line = stepLine(h.line, Math.min(raw, 0.1), on, ticket(), inDoorway(h.me.x, h.me.z), t ? stopsBetween(h.at.id, t.to) : 0)
      if (was === 'open' && h.line.phase === 'ride') h.to = stationOf(t!.to)!
      if (was === 'ride' && h.line.phase === 'open') { const moved = { ...h.me }; h.at = h.to!; h.to = null; h.me = moved; show(h.at); set({ ticket: null, under: { id: h.at.id, name: h.at.name, say: '', spot: null, riding: false } }); toast(`Welcome to ${h.at.name}. Mind the gap`) }
      const l = h.line, open = doorsOpen(l), walls = hallSolids(l.phase === 'open' && open > 0.5, ticket() || h.me.x > GATE - 0.1)
      for (let left = Math.min(raw, 0.5); left > 1e-4; left -= 0.05) h.me = stepPlayer(h.me, { ...input, run: false }, live.yaw, Math.min(left, 0.05), walls, areas)
      // The train stands still and the world slides past it while the User rides.
      const x = trainX(l), go = l.phase === 'ride' ? travelled(l) : null; k.t.root.visible = x !== null; k.t.root.position.x = x ?? 0; k.t.doors(open); k.w.at(go?.done ?? 0)
      const far = go ? (go.done < 150 ? -go.done : go.left < 150 ? go.left : null) : 0; k.h.root.visible = far !== null; k.h.root.position.x = far ?? 0; k.w.side.visible = far === null; if (go && go.left < 150) k.h.name(h.to!.name); k.h.gate(ticket() || h.me.x > GATE - 0.1)
      const s = Math.ceil(wait(l)), say = l.phase === 'ride' ? `Next stop ${h.to!.name}, ${s} s` : l.phase === 'open' ? (on && !ticket() ? 'You need a ticket to ride' : on ? 'The doors are closing soon' : 'The train is here') : l.phase === 'out' ? 'The train is leaving' : `Next train in ${s} s`
      if (l.phase !== 'ride') k.h.board(l.phase === 'open' ? 'Train at the platform' : say)
      const spot = l.phase === 'ride' ? null : Math.hypot(h.me.x - STAIRS.x, h.me.z - STAIRS.z) < 2.2 ? 'exit' : Math.hypot(h.me.x - MACHINE.x, h.me.z - MACHINE.z) < 2 ? 'tickets' : null, u = get().under; if (u && (u.say !== say || u.spot !== spot || u.riding !== (l.phase === 'ride'))) set({ under: { ...u, say, spot, riding: l.phase === 'ride' } })
      const m = h.me, view = live.cam, c = viewCamera(view, m, live.yaw, live.pitch, view === 'top' ? Math.min(2.4, live.zoom) : Math.min(on ? 3 : 4.4, live.zoom), walls, 0.08), gap = Math.hypot(c.eye[0] - m.x, c.eye[2] - m.z), y = view === 'eye' || view === 'top' ? c.eye[1] : Math.min(gap < 2 ? 2.1 : 2.5, c.eye[1])
      cam.position.copy(eye.set(root.position.x + c.eye[0], y, root.position.z + c.eye[2])); cam.lookAt(root.position.x + c.look[0], view === 'eye' ? c.look[1] : m.y + 1.5, root.position.z + c.look[2])
      return { x: root.position.x + m.x, y: m.y, z: root.position.z + m.z, heading: m.heading, speed: Math.hypot(m.vx, m.vz), air: m.y > 0.05, seen: view === 'eye' ? false : view === 'top' || gap > (view === 'front' ? 0.7 : 1.1) }
    },
    dispose() { drop(); root.traverse((o) => { if (o instanceof THREE.Mesh && o.material !== paint) { o.geometry.dispose(); const q = o.material as THREE.MeshBasicMaterial; q.map?.dispose(); q.dispose() } }) },
  }
}
