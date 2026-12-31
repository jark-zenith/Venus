import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SolidGrid } from '../src/city/collision'
import { parseCity } from '../src/city/data'
import { rideSpeed, rideTime } from '../src/city/routes'
import { BAYS, findStages, onStage } from '../src/city/stages'
import { LIMIT, mainRoads, makeRank, roadCells, startCars, stepCars, STAGE_LIMIT } from '../src/city/traffic'

const city = parseCity(JSON.parse(readFileSync('public/city/district.json', 'utf8'))), solids = new SolidGrid(city.buildings), stages = findStages(city, solids)
const dice = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647

describe('Deon Cub stages', () => {
  it('are spread over the city, off the road and clear of walls', () => {
    console.log(stages.map((s) => `${s.id} ${s.name} ${Math.round(s.x)},${Math.round(s.z)}`).join('\n')); expect(stages.length).toBeGreaterThanOrEqual(8); expect(new Set(stages.map((s) => s.id)).size).toBe(stages.length)
    const roads = roadCells(city, 0); for (const s of stages) { expect(roads.inside(s.x, s.z), s.id).toBe(false); expect(solids.inside(s.x, s.z)).toBe(false); expect(solids.inside(...s.wait)).toBe(false); expect(onStage(stages, ...s.wait)).toBe(true) }
    expect(findStages(city, solids)).toEqual(stages); for (const l of city.landmarks) console.log(l.id, Math.round(Math.min(...stages.map((s) => Math.hypot(s.x - l.x, s.z - l.z)))), 'm to a stage')
  })
  it('Cubs pull in, wait and drive on, one to a bay, and never break the limit', () => {
    const nodes = mainRoads(city, solids), rnd = dice(7), cars = startCars(nodes, 110, rnd), rank = makeRank(stages), called = new Set<string>(); let fast = 0, jump = 0, astray = 0, visits = 0, crash = 0, walls = 0, samples = 0, stuck = 0; const long = cars.map(() => 0)
    for (let t = 0; t < 4800; t++) {
      const was = cars.map((c) => ({ x: c.x, z: c.z, s: c.call?.state })); stepCars(cars, nodes, 0.05, rnd, () => null, [], rank)
      cars.forEach((c, i) => {
        fast = Math.max(fast, c.v); if (c.call && c.call.state === 'in') { if (was[i].s === 'coming') { visits++; called.add(c.call.stage.id); const s = c.call.stage, o = -(c.x - s.x) * s.dz + (c.z - s.z) * s.dx; astray = Math.max(astray, Math.abs(o)) } }
        jump = Math.max(jump, Math.hypot(c.x - was[i].x, c.z - was[i].z)); long[i] = c.v < 0.05 ? long[i] + 1 : 0; if (long[i] === 1600) stuck++
        if (t % 20 === 0) { samples++; if (solids.inside(c.x, c.z)) walls++; if (c.call?.state === 'in') for (let j = 0; j < cars.length; j++) if (j !== i && Math.hypot(cars[j].x - c.x, cars[j].z - c.z) < 2) crash++ }
      })
    }
    console.log('stops in 4 minutes', visits, 'at', called.size, 'of', stages.length, 'stages; overlaps', crash, 'walls', walls, 'of', samples, 'stuck', stuck)
    expect(fast).toBeLessThanOrEqual(LIMIT); expect(jump).toBeLessThan(1.8); expect(astray).toBeLessThan(0.6); for (const b of rank.bays.values()) expect(b.length).toBe(BAYS)
    expect(visits).toBeGreaterThan(20); expect(called.size).toBeGreaterThan(stages.length / 2); expect(crash).toBeLessThan(3); expect(walls / samples).toBeLessThan(0.002); expect(stuck).toBeLessThan(3); expect(STAGE_LIMIT).toBeLessThan(LIMIT)
  }, 60000)
  it('drives passengers at the speed limit too', () => { for (const m of [300, 1200, 2600]) { let top = 0; for (let t = 0.1; t < rideTime(m); t += 0.5) top = Math.max(top, rideSpeed(m, t)); expect(top).toBeLessThanOrEqual(LIMIT * 1.001); expect(top).toBeGreaterThan(m > 300 ? LIMIT * 0.98 : 5) } })
})
