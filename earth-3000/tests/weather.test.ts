import { describe, expect, it } from 'vitest'
import { drift, FAIR, valid, type Weather, words } from '../src/city/weather'

const w = (p: Partial<Weather> = {}): Weather => ({ temp: 20, cloud: 0.4, rain: 0, mist: 0, thunder: false, wind: 4, from: 90, at: '2027-01-01T03:00:00Z', observed: true, ...p })
const run = (to: Weather | null, s = FAIR, seconds = 60) => { for (let t = 0; t < seconds; t += 0.1) s = drift(s, to, 0.1); return s }
describe('the weather', () => {
  it('changes gradually and reaches the real weather', () => { const one = drift(FAIR, w({ rain: 1, cloud: 1 }), 0.1); expect(one.rain).toBeLessThan(0.05); const s = run(w({ rain: 1, cloud: 1 })); expect(s.rain).toBeGreaterThan(0.99); expect(s.cloud).toBeGreaterThan(0.99); expect(s.wet).toBe(1) })
  it('blows the way the wind goes: an east wind moves things west, a north wind south', () => { const e = run(w({ from: 90 })); expect(e.x).toBeCloseTo(-4, 1); expect(e.z).toBeCloseTo(0, 1); const n = run(w({ from: 0 })); expect(n.z).toBeCloseTo(4, 1) })
  it('dries the ground slowly after rain', () => { const s = run(w(), run(w({ rain: 1 })), 120); expect(s.rain).toBeLessThan(0.02); expect(s.wet).toBeGreaterThan(0.6); expect(run(w(), s, 900).wet).toBe(0) })
  it('is described in plain words', () => { expect(words(w({ rain: 0.3 }), true)).toBe('Light rain'); expect(words(w({ rain: 1 }), true)).toBe('Heavy rain'); expect(words(w({ cloud: 0 }), true)).toBe('Sunny'); expect(words(w({ cloud: 0 }), false)).toBe('Clear'); expect(words(w({ cloud: 1 }), true)).toBe('Overcast') })
  it('keeps fair weather without a report and ignores a broken one', () => { expect(run(null).rain).toBe(0); expect(valid({ temp: 'hot' })).toBe(false); expect(valid(null)).toBe(false); expect(valid(w())).toBe(true) })
})
