// Going inside: walking a floor, using doors, lifts and stairs, and placing the camera indoors.
import * as THREE from 'three'
import { followCamera } from '../city/camera'
import type { SolidGrid } from '../city/collision'
import { type Door, doorOf, type FloorPlan, floorSolids, type Interior, interiorOf, landmarkInterior, planFloor, type Spot, streetFinder, toCity } from '../city/interior'
import { type Input, type PlayerState, spawn, stepPlayer } from '../city/player'
import type { City } from '../city/types'
import { get, live, set, toast } from '../lib/store'
import { LANDMARK_NAMES } from './landmarks'
import { drawFloor, type DrawnFloor } from './rooms'

export type Doors = Map<string, Door>
export function findDoors(city: City, solids: SolidGrid): Doors {
  const street = streetFinder(city), out: Doors = new Map()
  for (const b of city.buildings) if (b.central) { const d = doorOf(b, street, solids); if (d) out.set(b.id, d) }
  for (const l of city.landmarks) { const i = landmarkInterior(l, solids); if (i) out.set(l.id, i.door) }
  return out
}
interface Here { place: Interior; at: number; plan: FloorPlan; solids: SolidGrid; me: PlayerState; drawn: DrawnFloor; outside: PlayerState }

export function indoors(city: City, solids: SolidGrid, doors: Doors, landmarks: THREE.Object3D) {
  const root = new THREE.Group(), areas = [{ x: 0, z: 0, r: 500 }]; let here: Here | null = null
  const shell = (id: string, on: boolean) => { const o = landmarks.getObjectByName(id); if (o) o.visible = on }
  const nameOf = (id: string) => LANDMARK_NAMES[id] ?? get().deeds[id]?.display_name ?? 'Unnamed building'
  const show = (place: Interior, at: number, arrive: boolean) => {
    const f = place.floors[at], plan = planFloor(f, place.floors.length, place.host), outside = here?.outside ?? live.player
    if (here) { root.remove(here.drawn.root); here.drawn.dispose() }
    const drawn = drawFloor(place, f, plan), [x, z] = arrive ? plan.landing : plan.start; root.add(drawn.root)
    here = { place, at, plan, solids: floorSolids(plan), me: spawn(x, z, arrive ? 0 : Math.PI), drawn, outside }
    live.yaw = place.turn + (arrive && x < 0 ? -Math.PI / 2 : 0); live.pitch = 0.12; live.keys.clear(); shell(place.id, false)
    set({ inside: { id: place.id, name: nameOf(place.id), at, floors: place.floors.map((q) => ({ label: q.label, name: q.name })) }, near: null, door: null, spot: null, room: '', panel: null })
  }
  const drop = () => { if (!here) return; root.remove(here.drawn.root); here.drawn.dispose(); shell(here.place.id, true); here = null; set({ inside: null, spot: null, room: '' }) }
  const leave = () => { if (!here) return; const { door } = here.place; drop(); live.player = spawn(door.x + door.nx * 2, door.z + door.nz * 2, Math.atan2(door.nx, door.nz)); live.yaw = Math.atan2(door.nx, door.nz) + Math.PI; live.pitch = 0.16; set({ panel: null }) }
  const enter = (id: string) => {
    if (live.ride) return
    const s = get(); if ((s.shut.includes(id) || s.deeds[id]?.locked) && !s.me?.isAdmin) { toast('This building is locked by the city'); return }
    const door = doors.get(id), mark = city.landmarks.find((l) => l.id === id), b = mark ? undefined : city.buildings.find((q) => q.id === id), place: Interior | null = mark ? landmarkInterior(mark, solids) : b && door ? interiorOf(b, door) : null
    if (!place) { toast('This building has no rooms open yet'); return }
    drop(); live.player = spawn(place.door.x + place.door.nx * 2, place.door.z + place.door.nz * 2); show(place, 0, false)
  }
  const go = (at: number) => { if (here && here.place.floors[at]) show(here.place, at, true) }
  const act = (down = false) => {
    const s = get().spot; if (!here || !s) return
    if (s.kind === 'exit') leave()
    else if (s.kind === 'lift') set({ panel: 'lift' })
    else if (s.kind === 'host') set({ panel: 'talk', talk: here.place.host })
    else if (s.kind === 'closed') toast(`${s.label} is closed`)
    else go(here.at + (down || here.at === here.place.floors.length - 1 ? -1 : 1))
  }
  const eye = new THREE.Vector3(), look = new THREE.Vector3()
  return {
    root, enter, leave, drop, go, act, get on() { return !!here },
    /** The door within reach of someone in the street. */
    doorAt(x: number, z: number): string | null { let best: string | null = null, d = 3.6; for (const [id, q] of doors) { const e = (LANDMARK_NAMES[id] ? 0.5 : 1) * Math.hypot(q.x + q.nx - x, q.z + q.nz - z); if (e < d) { d = e; best = id } } return best },
    /** One frame indoors. Returns where the User stands in the city, for the figure. */
    tick(raw: number, input: Input, cam: THREE.PerspectiveCamera) {
      const h = here!; if (live.player !== h.outside) { drop(); return null } // moved somewhere else in the city
      const { place } = h, f = place.floors[h.at], yaw = live.yaw - place.turn
      for (let left = Math.min(raw, 0.5); left > 1e-4; left -= 0.05) h.me = stepPlayer(h.me, { ...input, run: false }, yaw, Math.min(left, 0.05), h.solids, areas)
      const m = h.me, c = followCamera(m.x, m.y, m.z, yaw, live.pitch, Math.min(4.4, live.zoom), h.solids, 0.08), gap = Math.hypot(c[0] - m.x, c[2] - m.z), y = Math.min(gap < 2 ? 2.15 : 2.9, c[1])
      let tx = m.x, tz = m.z; if (gap < 1.4) { const k = 1 - gap / 1.4; tx -= Math.sin(yaw) * 8 * k; tz -= Math.cos(yaw) * 8 * k }
      const out = (v: THREE.Vector3, x: number, h2: number, z: number) => { const [a, b] = toCity(place, f.cx + x, f.cz + z); return v.set(a, f.y + h2, b) }
      cam.position.copy(out(eye, c[0], y, c[2])); cam.lookAt(out(look, tx, m.y + 1.5, tz)); h.drawn.tick(Math.min(raw, 0.05))
      const [x, z] = toCity(place, f.cx + m.x, f.cz + m.z); return { x, y: f.y + m.y, z, heading: m.heading + place.turn, speed: Math.hypot(m.vx, m.vz), air: m.y > 0.05, seen: gap > 1.1 }
    },
    /** A few times a second: what can be used here, and which room this is. */
    check() {
      const h = here!, s = get(); let best: Spot | null = null, d = Infinity; for (const q of h.plan.spots) { const e = Math.hypot(q.x - h.me.x, q.z - h.me.z); if (e < q.r && e < d) { d = e; best = q } }
      if (best !== s.spot) set({ spot: best }); const room = h.plan.rooms.find((r) => h.me.x > r.x0 && h.me.x < r.x1 && h.me.z > r.z0 && h.me.z < r.z1)?.name ?? 'Corridor'; if (room !== s.room) set({ room })
    },
    dispose: drop,
  }
}
