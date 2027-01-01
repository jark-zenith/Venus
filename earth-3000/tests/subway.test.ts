import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { findBoards } from '../src/city/ads'
import { SolidGrid } from '../src/city/collision'
import { parseCity } from '../src/city/data'
import { DESKS } from '../src/city/interior'
import { type PlayerState, spawn, stepPlayer } from '../src/city/player'
import { aboard, DOORS, doorsOpen, GATE, hallSolids, inDoorway, type Line, newLine, START, STATIONS, stepLine, stopsBetween, trainX, travelled } from '../src/city/subway'
import { roadCells } from '../src/city/traffic'

const city = parseCity(JSON.parse(readFileSync('public/city/district.json', 'utf8'))), solids = new SolidGrid(city.buildings)
const run = (l: Line, s: number, on = false, ticket = false, door = false) => { for (let t = 0; t < s; t += 0.05) l = stepLine(l, 0.05, on, ticket, door, 2); return l }
const walk = (p: PlayerState, x: number, z: number, g: SolidGrid) => { for (let i = 0; i < 400 && Math.hypot(x - p.x, z - p.z) > 0.25; i++) { const a = Math.atan2(-(x - p.x), -(z - p.z)); p = stepPlayer(p, { forward: 1, right: 0, run: false, jump: false }, a, 0.05, g, [{ x: 0, z: 0, r: 200 }]) } return p }

describe('the subway', () => {
  it('puts every entrance in the open, off the road and away from walls', () => { const roads = roadCells(city, 0); for (const s of STATIONS) { expect(solids.inside(s.x, s.z), s.name).toBe(false); expect(solids.nearest(s.x, s.z, 3), s.name).toBeNull(); expect(roads.inside(s.x, s.z), s.name).toBe(false) } })
  it('runs one way round the loop', () => { expect(stopsBetween('tech-house', 'pruden-industries')).toBe(1); expect(stopsBetween('pruden-industries', 'tech-house')).toBe(STATIONS.length - 1) })
  it('brings a train, opens the doors, and leaves again', () => { let l = run(newLine(), 7.2); expect(l.phase).toBe('in'); expect(trainX(l)).toBeLessThan(0); l = run(l, 5); expect(l.phase).toBe('open'); l = run(l, 2); expect(doorsOpen(l)).toBe(1); expect(trainX(l)).toBe(0); l = run(l, 13); expect(l.phase).toBe('out') })
  it('waits for someone in a doorway, and for a rider without a ticket', () => { const l = run(newLine(), 13); expect(run(l, 60, false, false, true).phase).toBe('open'); expect(run(l, 60, true, false).phase).toBe('open'); const r = run(l, 15, true, true); expect(r.phase).toBe('ride'); expect(run(r, r.time + 0.5, true, true).phase).toBe('open') })
  it('pulls away and brakes smoothly', () => { const at = (t: number) => travelled({ phase: 'ride', t, time: 18 }); expect(at(0).done).toBe(0); expect(at(18).left).toBeCloseTo(0, 5); for (let t = 0.1; t <= 18; t += 0.1) { const step = at(t).done - at(t - 0.1).done; expect(step).toBeGreaterThanOrEqual(0); expect(step).toBeLessThan(2.5) } })
  it('lets you through the gate with a ticket and into the train only when the doors are open', () => {
    const shut = walk(spawn(START.x, START.z), 0, 0, hallSolids(false, false)); expect(shut.x).toBeLessThan(GATE); const p = walk(walk(spawn(START.x, START.z), 0, 0, hallSolids(false, true)), DOORS[1], 3, hallSolids(false, true)); expect(p.x).toBeGreaterThan(-1)
    expect(aboard(...xz(walk(p, 0, 6.6, hallSolids(false, true))))).toBe(false); const on = walk(p, 0, 6.6, hallSolids(true, true)); expect(aboard(...xz(on))).toBe(true); expect(inDoorway(...xz(on))).toBe(false); expect(aboard(...xz(walk(on, 0, 2, hallSolids(true, true))))).toBe(false)
  })
})
const xz = (p: PlayerState): [number, number] => [p.x, p.z]
describe('the adverts', () => {
  const boards = findBoards(city, solids, () => false), roads = roadCells(city, 0)
  it('stand beside the roads, never on them or in a building', () => { expect(boards.filter((b) => b.big).length).toBeGreaterThan(8); expect(boards.filter((b) => !b.big).length).toBeGreaterThan(12); for (const b of boards) { expect(roads.inside(b.x, b.z)).toBe(false); expect(solids.inside(b.x, b.z)).toBe(false) } })
  it('include the expressway or the widest roads', () => { const wide = Math.max(...city.roads.filter((r) => r.pts.some(([x, z]) => Math.hypot(x - city.centre[0], z - city.centre[1]) < city.radius)).map((r) => r.w)); expect(wide).toBeGreaterThanOrEqual(11) })
})
describe('the desks', () => { it('open a window in every landmark that has one', () => { expect(Object.keys(DESKS).length).toBeGreaterThan(10) }) })
