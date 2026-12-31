import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { SolidGrid } from '../src/city/collision'
import { parseCity } from '../src/city/data'
import { ramp, rampSpeed } from '../src/city/intro'
import { inland } from '../src/city/island'
import { QUALITY, relief, type Strain } from '../src/city/quality'
import { startQuality } from '../src/city/stick'
import { buildGrass, plantFor, PLANTS } from '../src/scene/flora'
import { grainPixels, GRAIN, tilingNoise } from '../src/scene/grain'
import { contact, facade, LAYERS, landMaterial, leaf, skin } from '../src/scene/materials'
import { seaGeometry, shoreMap, STEEP, WAVES } from '../src/scene/sea'

const city = parseCity(JSON.parse(readFileSync('public/city/district.json', 'utf8')))
const triangles = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3

describe('graphics levels', () => {
  it('cost more at every step up, and low turns the heavy parts off', () => {
    const { low, medium, high } = QUALITY
    for (const f of [(q: typeof low) => q.ratio, (q: typeof low) => q.shadows[0], (q: typeof low) => q.grass, (q: typeof low) => q.sea[0] * q.sea[1]]) { expect(f(low)).toBeLessThan(f(medium)); expect(f(medium)).toBeLessThan(f(high)) }
    expect(low).toMatchObject({ shadows: [0, 0], grass: 0, lens: 'off', polish: false, clouds: false })
  })
  it('keeps ?quality=low working and accepts "balanced"', () => { const o = { touch: false, small: 1080 }; expect(startQuality({ ...o, asked: 'low' })).toBe('low'); expect(startQuality({ ...o, asked: 'balanced' })).toBe('medium') })
  it('gives up lens effects first, then grass, then shadows', () => {
    const left = ([0, 1, 2, 3] as Strain[]).map((s) => relief(s)); expect(left[0]).toEqual({ lens: true, grass: true, shadows: true }); expect(left[1]).toEqual({ lens: false, grass: true, shadows: true })
    expect(left[2]).toEqual({ lens: false, grass: false, shadows: true }); expect(left[3]).toEqual({ lens: false, grass: false, shadows: false })
  })
})
describe('speed ramp', () => {
  it('starts and lands exactly, never goes backwards and lands softly', () => {
    expect(ramp(0)).toBe(0); expect(ramp(1)).toBeCloseTo(1, 10); for (let k = 0; k < 1; k += 0.005) expect(ramp(k + 0.005)).toBeGreaterThanOrEqual(ramp(k))
    expect(rampSpeed(1)).toBeLessThan(0.1); for (let k = 0; k <= 1; k += 0.05) { expect(rampSpeed(k)).toBeGreaterThanOrEqual(0); expect(rampSpeed(k)).toBeLessThanOrEqual(1) }
  })
})
describe('surfaces', () => {
  it('makes noise that repeats without a seam and is the same every time', () => {
    const n = 64, a = tilingNoise(n, 4); expect(tilingNoise(n, 4)).toEqual(a); let seam = 0, inner = 0
    for (let y = 0; y < n; y++) { seam = Math.max(seam, Math.abs(a[y * n] - a[y * n + n - 1])); for (let x = 1; x < n; x++) inner = Math.max(inner, Math.abs(a[y * n + x] - a[y * n + x - 1])) }
    expect(seam).toBeLessThanOrEqual(inner * 1.2); expect(grainPixels().length).toBe(GRAIN * GRAIN * 4)
  })
  // A patch that misses its line in three.js fails silently, so check that each one really lands.
  it('patches every material shader it means to change', () => {
    const seen = new Set<string>()
    for (const [name, m] of [['facade', facade], ['land', landMaterial], ['layer', LAYERS[0]], ['leaf', leaf], ['skin', skin(new THREE.MeshLambertMaterial())], ['contact', contact]] as [string, THREE.Material][]) {
      const lib = m instanceof THREE.MeshBasicMaterial ? THREE.ShaderLib.basic : THREE.ShaderLib.lambert, s = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }
      const real = String.prototype.replace, missed: string[] = []
      String.prototype.replace = function (this: string, a: any, b: any) { const out = real.call(this, a, b); if (typeof a === 'string' && a.startsWith('#include') && !this.includes(a)) missed.push(a); return out } as typeof real
      try { m.onBeforeCompile(s as never, null as never) } finally { String.prototype.replace = real }
      expect(missed, name).toEqual([]); if (name !== 'contact') { expect(s.vertexShader + s.fragmentShader, name).not.toBe(lib.vertexShader + lib.fragmentShader); seen.add(m.customProgramCacheKey()) }
    }
    expect(seen.size).toBeGreaterThanOrEqual(4)
  })
})
describe('sea', () => {
  it('knows the coast: water outside, land inside, waterline in the middle', () => {
    const n = 96, px = shoreMap(city.coast, n), at = (x: number, z: number) => px[Math.floor((z / 16000 + 0.5) * n) * n + Math.floor((x / 16000 + 0.5) * n)]
    expect(at(-700, 300)).toBe(255); expect(at(-7900, -7900)).toBe(0)
    for (let j = 0; j < n; j += 5) for (let i = 0; i < n; i += 5) { const d = inland(((i + 0.5) / n - 0.5) * 16000, ((j + 0.5) / n - 0.5) * 16000, city.coast); if (Math.abs(d) > 5) expect(px[j * n + i] >= 127).toBe(d > 0) }
  })
  it('has waves that never fold over themselves, on a surface facing up', () => {
    expect(WAVES.reduce((s, [, , h, l]) => s + STEEP * h * ((2 * Math.PI) / l), 0)).toBeLessThan(1)
    const g = seaGeometry(8, 12); g.computeVertexNormals(); for (let i = 0; i < g.attributes.normal.count; i++) expect(g.attributes.normal.getY(i)).toBeGreaterThan(0.99)
    expect(triangles(seaGeometry(...QUALITY.high.sea))).toBeLessThan(30_000)
  })
})
describe('plants', () => {
  it('stay small enough to repeat thousands of times, without broken numbers', () => { for (const [name, make] of Object.entries(PLANTS)) { const g = make(); expect(triangles(g), name).toBeLessThan(420); for (const v of g.attributes.position.array) expect(Number.isFinite(v)).toBe(true) } })
  it('puts palms on the coast only', () => { for (let r = 0; r < 1; r += 0.01) { expect(plantFor('street', r)).not.toBe('palm'); expect(plantFor('park', r)).not.toBe('palm') } expect(plantFor('coast', 0.2)).toBe('palm') })
  it('grows grass in parks only, the same each visit', () => {
    const box = (id: string, a: number, b: number) => ({ id, pts: [[a, a], [b, a], [b, b], [a, b]] as [number, number][], x: (a + b) / 2, z: (a + b) / 2, r: (b - a) * 0.75 }), none = new SolidGrid([]), greens = new SolidGrid([box('park', 0, 40)]), house = new SolidGrid([box('house', 10, 20)])
    const grow = (x: number, z: number) => { const g = buildGrass(city, house, greens, none, 1400); g.follow(x, z); return g.mesh }, a = grow(15, 25), b = grow(15, 25), m = new THREE.Matrix4(), p = new THREE.Vector3()
    expect(a.count).toBeGreaterThan(100); expect(a.count).toBe(b.count); expect(Array.from(a.instanceMatrix.array)).toEqual(Array.from(b.instanceMatrix.array))
    for (let i = 0; i < a.count; i++) { a.getMatrixAt(i, m); p.setFromMatrixPosition(m); expect(greens.inside(p.x, p.z)).toBe(true); expect(house.inside(p.x, p.z)).toBe(false) }
    expect(grow(500, 500).count).toBe(0)
  })
})
