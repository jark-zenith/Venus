import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CINEMA, FILMS, player } from '../src/city/cinema'
import { SolidGrid } from '../src/city/collision'
import { parseCity } from '../src/city/data'
import { doorOf, floorSolids, type FloorInfo, interiorOf, type Interior, landmarkInterior, planFloor, streetFinder, toCity, toPlan } from '../src/city/interior'
import { inPolygon } from '../src/city/island'
import { mainRoads, pavements, startCars, stepCars, type Lights } from '../src/city/traffic'
import { crossings } from '../src/scene/streets'

const city = parseCity(JSON.parse(readFileSync('public/city/district.json', 'utf8'))), solids = new SolidGrid(city.buildings)
const street = streetFinder(city), central = city.buildings.filter((b) => b.central)
const doors = central.map((b) => ({ b, door: doorOf(b, street, solids) })), places = doors.flatMap(({ b, door }) => { const i = door && interiorOf(b, door); return i ? [{ b, i }] : [] })

/** Walks a floor from the lift or front door and returns the rooms and spots nobody can get to. */
function lost(i: Interior, f: FloorInfo) {
  const p = planFloor(f, i.floors.length, i.host), s = floorSolids(p, true), S = 0.2, nx = Math.ceil(p.w / S), nz = Math.ceil(p.d / S), seen = new Uint8Array(nx * nz), from = f.n ? p.landing : p.start
  const free = (a: number, b: number) => { const x = a * S - p.w / 2, z = b * S - p.d / 2; return !s.inside(x, z) && !s.nearest(x, z, 0.44) }, cell = (x: number, z: number) => [Math.round((x + p.w / 2) / S), Math.round((z + p.d / 2) / S)]
  const [a, b] = cell(...from); if (!free(a, b)) return [`${i.id} ${f.name}: start blocked`]
  const todo = [[a, b]]; seen[b * nx + a] = 1
  while (todo.length) { const [u, v] = todo.pop()!; for (const [c, d] of [[u + 1, v], [u - 1, v], [u, v + 1], [u, v - 1]]) if (c > 0 && d > 0 && c < nx && d < nz && !seen[d * nx + c] && free(c, d)) { seen[d * nx + c] = 1; todo.push([c, d]) } }
  const near = (x: number, z: number, r: number, ok = (_x: number, _z: number) => true) => { for (let v = 0; v < nz; v++) for (let u = 0; u < nx; u++) if (seen[v * nx + u]) { const X = u * S - p.w / 2, Z = v * S - p.d / 2; if (Math.hypot(X - x, Z - z) < r && ok(X, Z)) return true } return false }
  return [...p.rooms.filter((r) => r.kind !== 'closed' && !near((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, 99, (x, z) => x > r.x0 + 0.5 && x < r.x1 - 0.5 && z > r.z0 + 0.5 && z < r.z1 - 0.5)).map((r) => `${i.id} ${f.name}: ${r.name}`), ...p.spots.filter((q) => !near(q.x, q.z, q.r)).map((q) => `${i.id} ${f.name}: ${q.kind} ${q.label}`)]
}

describe('inside the buildings', () => {
  it('gives nearly every building a street door and somewhere to go', () => {
    console.log('central', central.length, 'doors', doors.filter((d) => d.door).length, 'interiors', places.length)
    expect(places.length / central.length).toBeGreaterThan(0.9)
    for (const { door } of doors) if (door) expect(solids.inside(door.x + door.nx * 0.9, door.z + door.nz * 0.9)).toBe(false)
  })
  it('has a cinema you can walk through, with a host and a spot to watch each film', () => {
    const i = places.find((p) => p.b.id === CINEMA)!.i, plan = planFloor(i.floors[0], 1, i.host); expect(lost(i, i.floors[0])).toEqual([]); expect(plan.host?.id).toBe('venus-cinema'); expect(plan.spots.filter((s) => s.kind === 'screen').map((s) => s.label)).toEqual(FILMS.map((f) => f.screen))
    expect(plan.furniture.filter((f) => f.look === 'seat').length).toBeGreaterThan(40); expect(plan.furniture.filter((f) => f.look === 'film')).toHaveLength(2); for (const f of FILMS) expect(player(f.video)).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}\?/)
  })
  it('keeps every floor inside its own walls', () => {
    for (const { b, i } of places) for (const f of [i.floors[0], i.floors[i.floors.length - 1]]) for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const [X, Z] = toCity(i, f.cx + (x * f.w) / 2, f.cz + (z * f.d) / 2); expect(inPolygon(X, Z, b.pts), b.id).toBe(true) }
    const i = places[5].i, [x, z] = toPlan(i, ...toCity(i, 3, 4)); expect(x).toBeCloseTo(3); expect(z).toBeCloseTo(4)
  })
  it('lets you walk to every room, lift and stair in the seven landmarks', () => {
    const all = city.landmarks.flatMap((l) => { const i = landmarkInterior(l, solids); return i ? [i] : [] }); expect(all.length).toBe(7)
    expect(all.flatMap((i) => i.floors.flatMap((f) => lost(i, f)))).toEqual([])
    const v = all.find((i) => i.id === 'venus-tower')!, names = v.floors.map((f) => f.name), top = v.floors[v.floors.length - 2]
    expect(names.slice(0, 5)).toEqual(['Reception', 'Service centre', 'Meeting rooms', 'Ads office', 'Staff offices']); expect(top.rooms[0][0]).toBe("Owner's office"); expect(new Set(v.floors.map((f) => f.label)).size).toBe(v.floors.length)
    const laid = v.floors.map((f) => planFloor(f, v.floors.length, v.host)); v.floors.forEach((f, k) => { for (const [n] of f.rooms) expect(laid[k].rooms.map((r) => r.name), f.name).toContain(n) })
  })
  it('lets you walk to every room in ordinary buildings', () => {
    const bad = places.filter((_, k) => k % 9 === 0).flatMap(({ i }) => [...new Set([0, 1, i.floors.length - 1])].filter((k) => i.floors[k]).flatMap((k) => lost(i, i.floors[k])))
    expect(bad).toEqual([])
  }, 120000)
})

describe('streets', () => {
  const nodes = mainRoads(city, solids)
  it('keeps people on the pavement', () => {
    const t = performance.now(), runs = pavements(city, solids); console.log('pavement runs', runs.length, runs.reduce((s, r) => s + r.length, 0), 'm in', Math.round(performance.now() - t), 'ms'); expect(runs.length).toBeGreaterThan(60)
    const on = (x: number, z: number) => city.roads.some((r) => r.pts.some((b, i) => { if (!i) return false; const a = r.pts[i - 1], dx = b[0] - a[0], dz = b[1] - a[1], k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - dx * k, z - a[1] - dz * k) < r.w / 2 }))
    for (const run of runs) for (let i = 0; i < run.length; i += 9) { expect(on(...run[i])).toBe(false); expect(solids.inside(...run[i])).toBe(false) }
  })
  it('keeps cars moving on main roads, apart, and out of buildings', () => {
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, cars = startCars(nodes, 64, rnd), none: Lights = () => null, went = cars.map(() => 0); expect(cars.length).toBe(64)
    let hits = 0, n = 0
    for (let t = 0; t < 1800; t++) { const was = cars.map((c) => [c.x, c.z]); stepCars(cars, nodes, 0.05, rnd, none); cars.forEach((c, i) => { const d = Math.hypot(c.x - was[i][0], c.z - was[i][1]); went[i] += d; expect(d).toBeLessThan(1.8); if (t % 20 === 0) { n++; if (solids.inside(c.x, c.z)) hits++ } }) }
    console.log('car metres in 90 s: least', Math.round(Math.min(...went)), 'average', Math.round(went.reduce((a, b) => a + b) / 64), 'inside buildings', hits, 'of', n)
    expect(hits / n).toBeLessThan(0.002); expect(went.filter((d) => d > 150).length).toBeGreaterThan(55)
  })
  it('stops cars at a red light and lets them go on green', () => {
    const line = [{ x: 0, z: 0, to: [{ n: 1, w: 12 }] }, { x: 0, z: 100, to: [{ n: 0, w: 12 }, { n: 2, w: 12 }] }, { x: 0, z: 400, to: [{ n: 1, w: 12 }] }]; let red = true
    const cars = startCars(line, 1, () => 0), L: Lights = (q) => (q.z === 100 ? { back: 10, red } : null); for (let t = 0; t < 600; t++) stepCars(cars, line, 0.05, () => 0, L)
    expect(cars[0].z).toBeGreaterThan(80); expect(cars[0].z).toBeLessThan(90); expect(cars[0].v).toBeLessThan(0.3); red = false; for (let t = 0; t < 200; t++) stepCars(cars, line, 0.05, () => 0, L); expect(cars[0].z).toBeGreaterThan(120)
  })
  it('has lit crossings on the main roads', () => expect(crossings(city).filter((c) => c.a.road.w >= 9).length).toBeGreaterThan(40))
})
