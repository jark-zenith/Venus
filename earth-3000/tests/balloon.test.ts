import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ALTITUDE, BALLOON, fovFor, newFlight, PAD, planTour, stepFlight, tourAt } from '../src/city/balloon'
import { circleSolid, SolidGrid } from '../src/city/collision'
import { parseCity } from '../src/city/data'
import { forecourtSolids } from '../src/city/forecourt'
import { findStages, onStage } from '../src/city/stages'
import { roadCells } from '../src/city/traffic'

const city = parseCity(JSON.parse(readFileSync('public/city/district.json', 'utf8'))), marks = city.landmarks.map((l) => circleSolid(l.id, l.x, l.z, l.id === 'venus-tower' ? 58.4 : l.r)), all = [...city.buildings, ...marks], tour = planTour(city, all), near = (x: number, z: number) => Math.hypot(x - PAD.x, z - PAD.z)
describe('the balloon tour', () => {
  it('takes off from open ground, clear of roads, buildings and Cub stages', () => { const grid = new SolidGrid([...all, ...forecourtSolids()]), roads = roadCells(city, 0), stages = findStages(city, new SolidGrid(city.buildings)); expect(grid.nearest(PAD.x, PAD.z, BALLOON.r + 1)).toBeNull(); for (let a = 0; a < 6.28; a += 0.3) { const x = PAD.x + Math.cos(a) * PAD.r, z = PAD.z + Math.sin(a) * PAD.r; expect(roads.inside(x, z)).toBe(false); expect(onStage(stages, x, z)).toBe(false) } })
  it('starts and ends over the pad', () => { expect(near(...tour.pts[0])).toBeLessThan(0.5); expect(near(...tour.pts[tour.pts.length - 1])).toBeLessThan(0.5) })
  it('never touches a tower', () => { const tall = new SolidGrid(all.filter((s) => ((s as any).h ?? Infinity) > ALTITUDE - 2)); for (let s = 0; s < tour.length; s += 3) { const p = tourAt(tour, s), at = `${Math.round(p.x)}, ${Math.round(p.z)}`; expect(tall.inside(p.x, p.z), at).toBe(false); expect(tall.nearest(p.x, p.z, BALLOON.r + 1), at).toBeNull() } })
  it('moves smoothly and passes close to the landmarks', () => { for (let s = 3; s < tour.length; s += 3) { const a = tourAt(tour, s - 3), b = tourAt(tour, s); expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(6) } for (const l of city.landmarks) expect(Math.min(...tour.pts.map(([x, z]) => Math.hypot(x - l.x, z - l.z))) - l.r, l.id).toBeLessThan(200) })
  const fly = (push: number, hover = false, most = 1500) => { let f = { ...newFlight(), hover }, t = 0, top = 0, jump = 0; while (f.phase !== 'done' && t < most) { const g = stepFlight(f, 0.05, push, tour.length); jump = Math.max(jump, Math.abs(g.y - f.y)); top = Math.max(top, g.v); f = g; t += 0.05 } return { f, t, top, jump } }
  it('rises, flies round in 5 to 9 minutes and lands', () => { const r = fly(0); console.log('minutes', r.t / 60, 'metres', tour.length); expect(r.f.phase).toBe('done'); expect(r.f.y).toBe(0); expect(r.t / 60).toBeGreaterThan(5); expect(r.t / 60).toBeLessThan(9); expect(r.jump).toBeLessThan(1) })
  it('goes faster when pushed, and hovers for as long as the User likes', () => { expect(fly(1).t).toBeLessThan(fly(0).t); const h = fly(0, true, 120); expect(h.f.phase).toBe('fly'); expect(h.f.s).toBe(0) })
  it('zooms from the whole district down to a street corner', () => { expect(fovFor(40)).toBeCloseTo(72, 5); expect(fovFor(2.2)).toBeCloseTo(7, 5); expect(2 * ALTITUDE * Math.tan((fovFor(2.2) * Math.PI) / 360)).toBeLessThan(25) })
})
