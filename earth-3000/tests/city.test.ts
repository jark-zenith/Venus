import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { followCamera, MIN_CAMERA_HEIGHT } from '../src/city/camera'
import { circleSolid, SolidGrid } from '../src/city/collision'
import { junctions, streetName } from '../src/scene/streets'
import { parseCity } from '../src/city/data'
import { creditsForUsd, deonCubFare } from '../src/city/economy'
import { cloudCover, INTRO_LENGTH, introAt } from '../src/city/intro'
import { groundHeight, inland, inPolygon } from '../src/city/island'
import { buildNetwork, planRide, poseAt, rideProgress } from '../src/city/routes'
import { spawn, stepPlayer } from '../src/city/player'
import { FLEET, orbitAt, ORBITS } from '../src/scene/satellite'

const raw = readFileSync('public/city/district.json', 'utf8'), city = parseCity(JSON.parse(raw))
const solids = new SolidGrid(city.buildings)

describe('city data', () => {
  it('has unique building IDs, no names, and the map credit', () => {
    expect(new Set(city.buildings.map((b) => b.id)).size).toBe(city.buildings.length)
    expect(raw).not.toMatch(/"n":/); expect(city.attribution).toContain('OpenStreetMap')
    expect(city.buildings.filter((b) => b.central).length).toBeGreaterThan(500)
  })
  it('keeps every building on land and clear of the landmarks', () => {
    for (const b of city.buildings) expect(inland(b.x, b.z, city.coast)).toBeGreaterThan(0)
    for (const l of city.landmarks) expect(solids.inside(l.x, l.z)).toBe(false)
  })
  it('has level city ground, hills to the north-east and sea around it', () => {
    expect(groundHeight(0, 0, city.coast)).toBeCloseTo(0)
    expect(groundHeight(9000, 0, city.coast)).toBeLessThan(0)
    let top = 0
    for (let x = 0; x < 5000; x += 200) for (let z = -5000; z < 0; z += 200) top = Math.max(top, groundHeight(x, z, city.coast))
    expect(top).toBeGreaterThan(250)
  })
})

describe('walking', () => {
  it('never enters a building or leaves the district on a long random walk', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const v = city.landmarks[0]
    let p = spawn(v.x, v.z + v.r + 8), yaw = 0, far = 0
    for (let i = 0; i < 40000; i++) {
      if (i % 90 === 0) yaw = rnd() * 6.28
      p = stepPlayer(p, { forward: 1, right: 0, run: true, jump: i % 200 === 0 }, yaw, 1 / 30, solids, city.areas)
      if (solids.inside(p.x, p.z)) throw new Error(`inside a building at ${p.x},${p.z}`)
      expect(Math.min(...city.areas.map((a) => Math.hypot(p.x - a.x, p.z - a.z) - a.r))).toBeLessThan(2); expect(p.y).toBeGreaterThanOrEqual(0)
      far = Math.max(far, Math.hypot(p.x - v.x, p.z - v.z))
      const c = followCamera(p.x, p.y, p.z, yaw, -0.25 + rnd() * 1.5, 7, solids)
      expect(c[1]).toBeGreaterThanOrEqual(MIN_CAMERA_HEIGHT)
    }
    expect(far).toBeGreaterThan(150)
  })
  it('slides along a round wall instead of sticking', () => {
    const g = new SolidGrid([circleSolid('a', 0, 0, 10)])
    let p = spawn(3, 20)
    for (let i = 0; i < 300; i++) p = stepPlayer(p, { forward: 1, right: 0, run: false, jump: false }, 0, 1 / 30, g, [{ x: 0, z: 0, r: 500 }])
    expect(p.z).toBeLessThan(-5)
  })
})

describe('Deon Cub rides', () => {
  const net = buildNetwork(city.roads, solids), stops = city.landmarks.map((l) => ({ id: l.id, x: l.x, z: l.z + l.r + 4 }))
  it('has a street route between every pair of stops that keeps out of buildings', () => {
    const cuts: string[] = []
    for (const a of stops) for (const b of stops) if (a.id < b.id) {
      const r = planRide(net, solids, a, b)!; expect(r, `${a.id} to ${b.id}`).not.toBeNull()
      expect(r.length).toBeGreaterThanOrEqual(Math.hypot(r.pts[0][0] - r.pts.at(-1)![0], r.pts[0][1] - r.pts.at(-1)![1]) - 1)
      for (const [p, s] of [[r.pts[0], a], [r.pts.at(-1)!, b]] as const) if (Math.hypot(p[0] - s.x, p[1] - s.z) > 1) cuts.push(`${s.id} joins ${Math.round(Math.hypot(p[0] - s.x, p[1] - s.z))} m away`)
      let bad = 0; for (let d = 0; d < r.length; d += 2) { const p = poseAt(r, d); expect(Number.isFinite(p.heading)).toBe(true); if (solids.inside(p.x, p.z)) bad++ }
      if (bad) cuts.push(`${a.id} to ${b.id}: ${bad * 2} m of ${Math.round(r.length)} m inside a building`)
    }
    expect(cuts).toEqual([])
  })
  it('starts and ends gently and never goes backwards', () => {
    expect([rideProgress(0), rideProgress(1)]).toEqual([0, 1]); let last = 0
    for (let k = 0; k <= 1; k += 0.01) { expect(rideProgress(k)).toBeGreaterThanOrEqual(last); last = rideProgress(k) }
    expect(rideProgress(0.5)).toBeCloseTo(0.5)
  })
})

describe('satellites', () => {
  it('has ten, most of them in view at any time and none in the way of the descent', () => {
    expect(FLEET).toBe(10); const eye = [58, 26, 262]
    for (let t = 0; t < 600; t += 5) {
      const at = ORBITS.map((o) => orbitAt(o, t)), seen = at.filter((p) => { const d = [p.x - eye[0], p.y - eye[1], p.z - eye[2]], l = Math.hypot(...d), b = -(d[0] * eye[0] + d[1] * eye[1] + d[2] * eye[2]) / l; return p.z > 0 || Math.sqrt(Math.max(0, Math.hypot(...eye) ** 2 - b * b)) > 100 })
      expect(seen.length).toBeGreaterThanOrEqual(5)
      for (const p of at) { expect(p.length()).toBeGreaterThan(108); for (let k = 0; k <= 1; k += 0.05) expect(Math.hypot(p.x - 32 * (1 - k), p.y - 18 + 24.5 * k, p.z - 248 + 144 * k)).toBeGreaterThan(9) }
    }
  })
})

describe('arrival and money', () => {
  it('runs the arrival in order with clouds hiding the cut', () => {
    expect([1, 10, 14, 20, INTRO_LENGTH].map((t) => introAt(t).stage)).toEqual(['orbit', 'dive', 'clouds', 'approach', 'done'])
    expect(cloudCover(13)).toBe(1); expect(cloudCover(1)).toBe(0); expect(cloudCover(INTRO_LENGTH)).toBe(0)
  })
  it('converts $1 to 1,000 credits and rejects odd amounts', () => {
    expect(creditsForUsd(1)).toBe(1000); expect(creditsForUsd(25)).toBe(25000)
    for (const bad of [0, -1, 1.5, 501, NaN]) expect(() => creditsForUsd(bad)).toThrow()
    expect(deonCubFare({ x: 0, z: 0 }, { x: 101, z: 0 })).toBe(70)
  })
})

describe('skyscrapers and streets', () => {
  it('stand clear of every existing building, street and landmark', () => {
    const towers = city.buildings.filter((b) => b.style !== undefined), old = city.buildings.filter((b) => b.style === undefined && Math.hypot(b.x - city.centre[0], b.z - city.centre[1]) < 1100); expect(towers.length).toBeGreaterThan(100)
    const gap = (p: number[], a: number[], b: number[]) => { const x = b[0] - a[0], z = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * z) / (x * x + z * z || 1))); return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - z * t) }
    for (const t of towers) {
      for (const l of city.landmarks) expect(Math.hypot(t.x - l.x, t.z - l.z)).toBeGreaterThan(l.r + 10)
      for (const o of [...old, ...towers]) if (o !== t && Math.hypot(o.x - t.x, o.z - t.z) < o.r + t.r + 3) { for (const p of o.pts) expect(inPolygon(p[0], p[1], t.pts)).toBe(false); for (const p of t.pts) { expect(inPolygon(p[0], p[1], o.pts)).toBe(false); o.pts.forEach((a, i) => expect(gap(p, a, o.pts[(i + 1) % o.pts.length])).toBeGreaterThan(2)) } }
      for (const r of city.roads) for (let i = 1; i < r.pts.length; i++) if (Math.hypot(r.pts[i][0] - t.x, r.pts[i][1] - t.z) < 400) for (const p of t.pts) expect(gap(p, r.pts[i - 1], r.pts[i])).toBeGreaterThan(r.w / 2 + 2)
    }
  })
  it('gives every street sign a readable name', () => { expect([0, 1, 10, 20, 41].map(streetName)).toEqual(['1st Avenue', '2nd Avenue', '11th Avenue', '1st Street', '22nd Street']); const j = junctions(city.roads, () => true); expect(j.filter((x) => x.big).length).toBeGreaterThan(40) })
})
