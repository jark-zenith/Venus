import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { celebrating } from '../src/city/launch'
import { buildParty, dots } from '../src/scene/party'

describe('New Year celebrations', () => {
  it('runs from midnight on 1 January to the end of 2 January in Nairobi, then stops by itself', () => {
    for (const [t, on] of [['2026-12-31T20:59:59Z', false], ['2026-12-31T21:00:00Z', true], ['2027-01-02T20:59:59Z', true], ['2027-01-02T21:00:00Z', false]] as const) expect(celebrating(Date.parse(t)), t).toBe(on)
  })
  it('writes 2027 inside its frame', () => { const d = dots('2027'); expect(d.length).toBeGreaterThan(150); for (const [x, y] of d) { expect(Math.abs(x)).toBeLessThanOrEqual(1); expect(Math.abs(y)).toBeLessThan(0.4) } })
  it('keeps bursts away from the player, at most two a second, and hides everything indoors', () => {
    const p = buildParty(false, false), me = { x: -645, z: 655 }, seen = new Set<string>()
    for (let i = 0; i < 600; i++) { p.tick(1 / 30, me, 0, false); for (const o of p.root.children as THREE.Points[]) { const u = (o.material as THREE.ShaderMaterial).uniforms; if (!u.reach || !o.visible) continue; seen.add(o.position.toArray().join()); expect(Math.hypot(o.position.x - me.x, o.position.z - me.z)).toBeGreaterThan(400); expect(Number.isFinite(u.t.value)).toBe(true) } }
    expect(seen.size).toBeGreaterThan(10); expect(seen.size).toBeLessThan(40); p.tick(0.1, me, 0, true); expect(p.root.visible).toBe(false); p.dispose()
  })
  it('shows only a still 2027 with reduced motion', () => { const p = buildParty(true, false); for (let i = 0; i < 900; i++) p.tick(0.05, { x: 0, z: 0 }, 0, false); expect(p.root.children.filter((o) => o.visible)).toHaveLength(1) })
})
