import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { clampPitch, nextView, viewCamera, VIEWS } from '../src/city/camera'
import { SolidGrid } from '../src/city/collision'
import { parseCity } from '../src/city/data'
import { doorOf, floorSolids, interiorOf, officeId, planFloor, streetFinder } from '../src/city/interior'
import { callLift, newLift, sendLift, stepLift, tripAt, tripTime, walkable } from '../src/city/lift'
import { spawn, stepPlayer } from '../src/city/player'

const city = parseCity(JSON.parse(readFileSync('public/city/district.json', 'utf8'))), solids = new SolidGrid(city.buildings), street = streetFinder(city)
const all = city.buildings.filter((b) => b.central).flatMap((b) => { const d = doorOf(b, street, solids), i = d && interiorOf(b, d); return i ? [i] : [] })
const run = (l: ReturnType<typeof newLift>, s: number, blocked = false, near = true) => { let arrive = 0; for (let t = 0; t < s; t += 0.05) { const r = stepLift(l, 0.05, blocked, near); l = r.lift; arrive += +r.arrive } return { l, arrive } }

describe('the lift', () => {
  it('comes when called, opens, closes, travels, and opens again on the new floor', () => {
    let { l } = run(callLift(newLift()), 2.5); expect(l.phase).toBe('open'); expect(walkable(l)).toBe(true)
    l = sendLift(l, 0, 12); expect(l.phase).toBe('closing'); l = run(l, 1.1).l; expect(l.phase).toBe('moving'); expect(l.open).toBe(0)
    let was = 0; for (let t = 0; t < 2; t += 0.1) { l = run(l, 0.1).l; expect(tripAt(l)).toBeGreaterThanOrEqual(was); was = tripAt(l) }
    const end = run(l, tripTime(12)); expect(end.arrive).toBe(1); expect(end.l.phase).toBe('open'); expect(end.l.arrived).toBe(true); expect(end.l.from).toBe(12)
  })
  it('never shuts on someone in the doorway, and shuts by itself when left alone', () => {
    const open = run(callLift(newLift()), 2.5).l, held = run(sendLift(open, 0, 3), 5, true); expect(held.l.phase).toBe('open'); expect(held.arrive).toBe(0)
    const left = run(open, 8, false, false); expect(left.l.phase).toBe('shut'); expect(left.arrive).toBe(0)
  })
  it('never keeps anyone waiting more than ten seconds', () => { for (let n = 1; n <= 100; n++) expect(tripTime(n)).toBeLessThanOrEqual(10); expect(tripTime(1)).toBeLessThan(4) })
  it('can be walked into and out of on every kind of floor, but only when open', () => {
    const go = (open: boolean, out: boolean, p: ReturnType<typeof planFloor>) => { const s = floorSolids(p, open); let me = spawn(p.lift!.x, p.lift!.z + (out ? -1.4 : 1.3)); for (let t = 0; t < 60; t++) me = stepPlayer(me, { forward: 1, right: 0, run: false, jump: false }, out ? Math.PI : 0, 0.05, s, [{ x: 0, z: 0, r: 500 }]); return me.z - p.lift!.z }
    let n = 0; for (const i of all.filter((_, k) => k % 7 === 0)) for (const f of [i.floors[0], i.floors[i.floors.length - 1]]) { const p = planFloor(f, i.floors.length); if (!p.lift) continue; n++; expect(go(true, false, p), i.id).toBeLessThan(-1); expect(go(false, false, p), i.id).toBeGreaterThan(0); expect(go(true, true, p), i.id).toBeGreaterThan(0.5); expect(go(false, true, p), i.id).toBeLessThan(0) }
    console.log('lift floors walked', n); expect(n).toBeGreaterThan(40)
  })
})
describe('offices to rent', () => {
  it('are most of the rooms above the ground floor, each with its own number', () => {
    let rent = 0, rooms = 0; for (const i of all) for (const f of i.floors.slice(1)) { const p = planFloor(f, i.floors.length).rooms.filter((r) => !['Lift', 'Stairs'].includes(r.name) && r.kind !== 'lounge'), ids = p.flatMap((r) => officeId(r.name) ?? []); rooms += p.length; rent += ids.length; expect(new Set(ids).size).toBe(ids.length); for (const id of ids) expect(id.split('-')[0]).toBe(String(f.n)) }
    console.log('offices', rent, 'of', rooms, 'rooms upstairs'); expect(rent / rooms).toBeGreaterThan(0.7); expect(officeId('Meeting room 3')).toBeNull()
  })
})
describe('camera views', () => {
  const none = new SolidGrid([]), p = { x: 10, y: 0, z: 20 }
  it('go round in a circle', () => { let v = VIEWS[0] as (typeof VIEWS)[number]; const seen = VIEWS.map(() => (v = nextView(v))); expect(new Set(seen).size).toBe(4); expect(v).toBe('back') })
  it('look from behind, from the eyes, from the front and from above', () => {
    const c = (v: (typeof VIEWS)[number]) => viewCamera(v, p, 0, 0.16, 6.5, none) // facing -z
    expect(c('back').eye[2]).toBeGreaterThan(p.z + 4); expect(c('front').eye[2]).toBeLessThan(p.z - 4); expect(c('front').seen).toBe(true)
    const e = c('eye'); expect(e.eye).toEqual([10, 1.62, 20]); expect(e.look[2]).toBeLessThan(p.z - 9); expect(e.look[1]).toBeCloseTo(1.62); expect(e.seen).toBe(false)
    const t = c('top'); expect(t.eye[1]).toBeGreaterThan(20); expect(Math.hypot(t.eye[0] - 10, t.eye[2] - 20)).toBeLessThan(t.eye[1] * 0.2); expect(clampPitch(-1, 'eye')).toBe(-1); expect(clampPitch(-1)).toBe(-0.25)
  })
})
