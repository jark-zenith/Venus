import { describe, expect, it } from 'vitest'
import { SolidGrid } from '../src/city/collision'
import { spawn, stepPlayer } from '../src/city/player'
import { startQuality, stickFrom } from '../src/city/stick'
describe('touch', () => {
  it('walks forward when pushed up, ignores a resting thumb and keeps the knob in its ring', () => {
    expect(stickFrom(0, -60, 50)).toMatchObject({ x: 0, y: 1, dy: -50 }); expect(stickFrom(3, 3, 50)).toMatchObject({ x: 0, y: 0 }); const s = stickFrom(80, 80, 50); expect(Math.hypot(s.x, s.y)).toBeCloseTo(1); expect(Math.hypot(s.dx, s.dy)).toBeCloseTo(50)
  })
  it('walks slowly on a gentle push, and never faster than the keyboard', () => {
    const go = (f: number, r = 0) => { let p = spawn(0, 0); for (let i = 0; i < 40; i++) p = stepPlayer(p, { forward: f, right: r, run: false, jump: false }, 0, 0.05, new SolidGrid([]), [{ x: 0, z: 0, r: 999 }]); return Math.hypot(p.x, p.z) }
    expect(go(0.5) / go(1)).toBeCloseTo(0.5, 1); expect(go(1, 1)).toBeCloseTo(go(1), 1)
  })
  it('starts weak devices on lighter graphics', () => { const q = (o: object) => startQuality({ touch: false, small: 1080, ...o }); expect(q({})).toBe('high'); expect(q({ touch: true, small: 390 })).toBe('medium'); expect(q({ touch: true, memory: 2 })).toBe('low'); expect(q({ asked: 'high', memory: 2 })).toBe('high') })
})
