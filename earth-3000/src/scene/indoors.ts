// Going inside: walking a floor, using doors, lifts and stairs, and placing the camera indoors.
import * as THREE from 'three'
import { viewCamera } from '../city/camera'
import type { SolidGrid } from '../city/collision'
import { CAR, type Door, doorOf, type FloorPlan, floorSolids, type Interior, interiorOf, landmarkInterior, officeId, planFloor, type Spot, streetFinder, toCity } from '../city/interior'
import { callLift, type LiftState, newLift, sendLift, stepLift, tripAt, walkable } from '../city/lift'
import { type Input, type PlayerState, spawn, stepPlayer } from '../city/player'
import type { City } from '../city/types'
import { get, live, set, toast } from '../lib/store'
import { play } from '../lib/sound'
import { LANDMARK_NAMES } from './landmarks'
import { drawFloor, type DrawnFloor } from './rooms'

export type Doors = Map<string, Door>
export function findDoors(city: City, solids: SolidGrid): Doors {
  const street = streetFinder(city), out: Doors = new Map()
  for (const b of city.buildings) if (b.central) { const d = doorOf(b, street, solids); if (d) out.set(b.id, d) }
  for (const l of city.landmarks) { const i = landmarkInterior(l, solids); if (i) out.set(l.id, i.door) }
  return out
}
interface Here { place: Interior; at: number; plan: FloorPlan; solids: SolidGrid; /** The same floor with the lift doors open. */ through: SolidGrid; lift: LiftState; me: PlayerState; drawn: DrawnFloor; outside: PlayerState }

export function indoors(city: City, solids: SolidGrid, doors: Doors, landmarks: THREE.Object3D) {
  const root = new THREE.Group(), areas = [{ x: 0, z: 0, r: 500 }]; let here: Here | null = null
  const shell = (id: string, on: boolean) => { const o = landmarks.getObjectByName(id); if (o) o.visible = on }
  const nameOf = (id: string) => LANDMARK_NAMES[id] ?? get().deeds[id]?.display_name ?? 'Unnamed building'
  /** Names on the office doors: the tenant, or that it is free. */
  const plate = (id: string) => (room: string) => { const o = officeId(room), b = get().board; if (!o || b?.id !== id) return { text: room }; const t = b.offices.find((q) => q.office === o); return t ? { text: `${o} · ${t.name}`, bg: t.mine ? '#8a6200' : '#17324a' } : b.letting ? { text: `${room} · To let`, bg: '#1f7a4a' } : { text: room } }
  /** "how" is the way in: the front door, the stairs, or standing in the lift, where the User keeps the same place in the car. */
  const show = (place: Interior, at: number, how: 'door' | 'stairs' | 'lift') => {
    const f = place.floors[at], plan = planFloor(f, place.floors.length, place.host), outside = here?.outside ?? live.player, was = here
    if (here) { root.remove(here.drawn.root); here.drawn.dispose() }
    const drawn = drawFloor(place, f, plan, plate(place.id)), [x, z] = how === 'door' ? plan.start : plan.landing, ride = how === 'lift' && was?.plan.lift && plan.lift; root.add(drawn.root)
    const me = ride ? { ...was!.me, x: was!.me.x - was!.plan.lift!.x + plan.lift!.x, z: was!.me.z - was!.plan.lift!.z + plan.lift!.z } : spawn(x, z, how === 'door' ? Math.PI : 0)
    here = { place, at, plan, solids: floorSolids(plan), through: floorSolids(plan, true), lift: ride ? was!.lift : newLift(), me, drawn, outside }
    if (!ride) { live.yaw = place.turn + (how === 'stairs' && x < 0 ? -Math.PI / 2 : 0); live.pitch = 0.12; live.keys.clear() } shell(place.id, false)
    set({ inside: { id: place.id, name: nameOf(place.id), at, floors: place.floors.map((q) => ({ label: q.label, name: q.name })), smooth: !!ride }, near: null, door: null, spot: null, room: '', going: '', panel: null })
  }
  /** Draws the same floor again, when the names on the doors have changed. */
  const repaint = (id: string) => { if (here?.place.id !== id) return; const f = here.place.floors[here.at], drawn = drawFloor(here.place, f, here.plan, plate(id)); root.remove(here.drawn.root); here.drawn.dispose(); root.add(drawn.root); here.drawn = drawn }
  const drop = () => { if (!here) return; root.remove(here.drawn.root); here.drawn.dispose(); shell(here.place.id, true); here = null; set({ inside: null, spot: null, room: '', going: '', board: null }) }
  const leave = () => { if (!here) return; const { door } = here.place; drop(); play('door'); live.player = spawn(door.x + door.nx * 2, door.z + door.nz * 2, Math.atan2(door.nx, door.nz)); live.yaw = Math.atan2(door.nx, door.nz) + Math.PI; live.pitch = 0.16; set({ panel: null }) }
  const enter = (id: string) => {
    if (live.ride) return
    const s = get(); if ((s.shut.includes(id) || s.deeds[id]?.locked) && !s.me?.isAdmin) { toast('This building is locked by the city'); return }
    const door = doors.get(id), mark = city.landmarks.find((l) => l.id === id), b = mark ? undefined : city.buildings.find((q) => q.id === id), place: Interior | null = mark ? landmarkInterior(mark, solids) : b && door ? interiorOf(b, door) : null
    if (!place) { toast('This building has no rooms open yet'); return }
    drop(); live.player = spawn(place.door.x + place.door.nx * 2, place.door.z + place.door.nz * 2); show(place, 0, 'door'); play('door'); if (!mark) live.readBoard(id)
  }
  const go = (at: number) => { if (here && here.place.floors[at]) show(here.place, at, 'stairs') }
  /** A floor picked in the lift: the doors close and it sets off. */
  const ride = (at: number) => { if (!here?.place.floors[at] || at === here.at) return; if (!inCar(here)) { toast('Step into the lift first'); return } here.lift = sendLift(here.lift, here.at, at); set({ panel: null }) }
  const inCar = (h: Here) => !!h.plan.lift && h.me.z < h.plan.lift.z - 0.62 && h.me.z > h.plan.lift.z - CAR.d && Math.abs(h.me.x - h.plan.lift.x) < CAR.w / 2
  const act = (down = false) => {
    const s = get().spot; if (!here) return
    if (!s) { if (officeId(get().room) && !LANDMARK_NAMES[here.place.id]) set({ panel: 'office' }); return }
    if (s.kind === 'exit') leave()
    else if (s.kind === 'lift') here.lift = callLift(here.lift)
    else if (s.kind === 'cab') { if (here.lift.phase === 'open' || here.lift.phase === 'shut') set({ panel: 'lift' }) }
    else if (s.kind === 'host') set({ panel: 'talk', talk: here.place.host })
    else if (s.kind === 'screen') set({ panel: 'cinema' })
    else if (s.kind === 'desk') { if (s.opens === 'owner' && !get().me?.isAdmin) toast('This room is for the city owner'); else set({ panel: s.opens! }) }
    else if (s.kind === 'closed') toast(`${s.label} is closed`)
    else go(here.at + (down || here.at === here.place.floors.length - 1 ? -1 : 1))
  }
  const eye = new THREE.Vector3(), look = new THREE.Vector3()
  return {
    root, enter, leave, drop, go, ride, act, repaint, get on() { return !!here }, /** For the browser test. */ where: () => here && { x: here.me.x, z: here.me.z, floor: here.at, lift: here.lift.phase, open: here.lift.open, door: here.plan.lift ?? null, turn: here.place.turn, height: here.drawn.root.position.y },
    /** The door within reach of someone in the street. */
    doorAt(x: number, z: number): string | null { let best: string | null = null, d = 3.6; for (const [id, q] of doors) { const e = (LANDMARK_NAMES[id] ? 0.5 : 1) * Math.hypot(q.x + q.nx - x, q.z + q.nz - z); if (e < d) { d = e; best = id } } return best },
    /** One frame indoors. Returns where the User stands in the city, for the figure. */
    tick(raw: number, input: Input, cam: THREE.PerspectiveCamera): { x: number; y: number; z: number; heading: number; speed: number; air: boolean; seen: boolean } | null {
      const h = here!; if (live.player !== h.outside) { drop(); return null } // moved somewhere else in the city
      const { place } = h, L = h.plan.lift
      if (L) { // doors, waiting and moving
        const dx = Math.abs(h.me.x - L.x), dz = h.me.z - L.z, car = inCar(h), was = h.lift.phase, r = stepLift(h.lift, Math.min(raw, 0.1), dx < CAR.door / 2 + 0.4 && Math.abs(dz) < 0.62, car || (dx < 1.8 && dz > 0 && dz < 2.6)); h.lift = r.lift
        if (r.arrive) { show(place, h.lift.to, 'lift'); play('lift'); return this.tick(0, input, cam) }
        if (!car) h.lift.arrived = false; else if (h.lift.phase === 'open' && !h.lift.arrived && !get().panel && was !== 'opening') { h.lift.arrived = true; set({ panel: 'lift' }) }
        const n = h.lift.phase === 'moving' ? Math.round(h.lift.from + (h.lift.to - h.lift.from) * tripAt(h.lift)) : h.at, up = h.lift.to > h.lift.from, label = place.floors[n].label; h.drawn.doors(h.lift.open); h.drawn.display(h.lift.phase === 'moving' ? `${up ? '▲' : '▼'} ${label}` : h.lift.phase === 'coming' ? '· · ·' : label)
        const going = h.lift.phase === 'moving' ? `${up ? 'Going up' : 'Going down'}, floor ${label}` : h.lift.phase === 'coming' ? 'The lift is coming' : ''; if (going !== get().going) set({ going })
      }
      // While the lift moves, the whole car rises or sinks past the city outside its glass wall.
      const f = place.floors[h.at], base = f.y + (h.lift.phase === 'moving' ? (place.floors[h.lift.to].y - f.y) * tripAt(h.lift) : 0), yaw = live.yaw - place.turn, walls = walkable(h.lift) ? h.through : h.solids; h.drawn.root.position.y = base
      for (let left = Math.min(raw, 0.5); left > 1e-4; left -= 0.05) h.me = stepPlayer(h.me, { ...input, run: false }, yaw, Math.min(left, 0.05), walls, areas)
      const m = h.me, view = live.cam, c = viewCamera(view, m, yaw, live.pitch, view === 'top' ? Math.min(2.4, live.zoom) : Math.min(4.4, live.zoom), walls, 0.08), gap = Math.hypot(c.eye[0] - m.x, c.eye[2] - m.z), y = view === 'eye' || view === 'top' ? c.eye[1] : Math.min(gap < 2 ? 2.15 : 2.9, c.eye[1])
      const out = (v: THREE.Vector3, x: number, h2: number, z: number) => { const [a, b] = toCity(place, f.cx + x, f.cz + z); return v.set(a, base + h2, b) }
      cam.position.copy(out(eye, c.eye[0], y, c.eye[2])); cam.lookAt(out(look, c.look[0], view === 'eye' ? c.look[1] : m.y + 1.5, c.look[2])); h.drawn.tick(Math.min(raw, 0.05))
      const [x, z] = toCity(place, f.cx + m.x, f.cz + m.z); return { x, y: base + m.y, z, heading: m.heading + place.turn, speed: Math.hypot(m.vx, m.vz), air: m.y > 0.05, seen: view === 'eye' ? false : view === 'top' || gap > (view === 'front' ? 0.7 : 1.1) }
    },
    /** A few times a second: what can be used here, and which room this is. */
    check() {
      const h = here!, s = get(); let best: Spot | null = null, d = Infinity; for (const q of h.plan.spots) { const e = Math.hypot(q.x - h.me.x, q.z - h.me.z); if (e < q.r && e < d) { d = e; best = q } }
      if (best !== s.spot) set({ spot: best }); const room = h.plan.rooms.find((r) => h.me.x > r.x0 && h.me.x < r.x1 && h.me.z > r.z0 && h.me.z < r.z1)?.name ?? 'Corridor'; if (room !== s.room) set({ room })
    },
    dispose: drop,
  }
}
