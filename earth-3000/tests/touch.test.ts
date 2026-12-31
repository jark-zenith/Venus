import { describe, expect, it } from 'vitest'
import { SolidGrid } from '../src/city/collision'
import { spawn, stepPlayer } from '../src/city/player'
import { nextFocus, readPad } from '../src/city/pad'
import { startQuality, stickFrom } from '../src/city/stick'
describe('touch', () => {
  it('walks forward when pushed up, ignores a resting thumb and keeps the knob in its ring', () => {
    expect(stickFrom(0, -60, 50)).toMatchObject({ x: 0, y: 1, dy: -50 }); expect(stickFrom(3, 3, 50)).toMatchObject({ x: 0, y: 0 }); const s = stickFrom(80, 80, 50); expect(Math.hypot(s.x, s.y)).toBeCloseTo(1); expect(Math.hypot(s.dx, s.dy)).toBeCloseTo(50)
  })
  it('walks slowly on a gentle push, and never faster than the keyboard', () => {
    const go = (f: number, r = 0) => { let p = spawn(0, 0); for (let i = 0; i < 40; i++) p = stepPlayer(p, { forward: f, right: r, run: false, jump: false }, 0, 0.05, new SolidGrid([]), [{ x: 0, z: 0, r: 999 }]); return Math.hypot(p.x, p.z) }
    expect(go(0.5) / go(1)).toBeCloseTo(0.5, 1); expect(go(1, 1)).toBeCloseTo(go(1), 1)
  })
  it('reads a PlayStation controller: sticks, runs, and counts each press once', () => {
    const pad = (axes: number[], ...down: number[]) => ({ axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: +down.includes(i) })) }), a = readPad(pad([0, -1, 1, 0], 0, 7))
    expect(a).toMatchObject({ x: 0, y: 1, lookX: 1, run: true, pressed: ['jump'] }); expect(a.lookY).toBeCloseTo(0); expect(readPad(pad([0, 0, 0, 0], 0, 2), a.held).pressed).toEqual(['use']); expect(readPad(pad([0.05, -0.08, 0.1, 0]))).toMatchObject({ x: 0, y: 0, lookX: 0, pressed: [] })
    expect([nextFocus(-1, 3, 1), nextFocus(2, 3, 1), nextFocus(0, 3, -1), nextFocus(-1, 0, 1)]).toEqual([0, 0, 2, -1])
  })
  it('starts weak devices on lighter graphics', () => { const q = (o: object) => startQuality({ touch: false, small: 1080, ...o }); expect(q({})).toBe('high'); expect(q({ touch: true, small: 390 })).toBe('medium'); expect(q({ touch: true, memory: 2 })).toBe('low'); expect(q({ asked: 'high', memory: 2 })).toBe('high') })
})
