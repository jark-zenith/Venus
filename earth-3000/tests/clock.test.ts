import { describe, expect, it } from 'vitest'
import { cityTime, lightNow, partOfDay, sunAt } from '../src/city/clock'
const at = (t: string) => Date.parse(`${t}+03:00`)
/** Minute of the day when the sun crosses the horizon, allowing for its size and the bending of light. */
const cross = (day: string, from: number, up: boolean) => { for (let m = from; m < from + 240; m++) { const h = (sunAt(at(`${day}T00:00:00`) + m * 6e4).height * 180) / Math.PI; if (up ? h > -0.833 : h < -0.833) return m } return -1 }
describe('real time', () => {
  it('rises and sets when the sun does in Nairobi', () => { // published times: 31 Dec 06:30 and 18:39, 21 Mar 06:35 and 18:42
    for (const [d, rise, set] of [['2026-12-31', 390, 1119], ['2026-03-21', 395, 1122]] as const) { expect(Math.abs(cross(d, 300, true) - rise)).toBeLessThan(5); expect(Math.abs(cross(d, 1020, false) - set)).toBeLessThan(5) }
  })
  it('puts the morning sun in the east and the evening sun in the west', () => { expect(lightNow(at('2026-12-31T08:00:00')).sun[0]).toBeGreaterThan(0.5); expect(lightNow(at('2026-12-31T17:30:00')).sun[0]).toBeLessThan(-0.5); expect(sunAt(at('2026-12-31T12:35:00')).height).toBeGreaterThan(1.1) })
  it('is dark at midnight, bright at noon and warm at sunset, on a 24-hour clock', () => {
    expect(lightNow(at('2026-12-31T23:30:00'))).toMatchObject({ day: 0, dusk: 0 }); expect(lightNow(at('2026-12-31T12:00:00'))).toMatchObject({ day: 1, dusk: 0 }); expect(lightNow(at('2026-12-31T18:35:00')).dusk).toBeGreaterThan(0.8)
    expect(cityTime(at('2026-12-31T18:05:00'))).toBe('18:05'); expect(cityTime(at('2027-01-01T00:07:00'))).toBe('00:07'); expect(['06:35', '12:00', '18:35', '23:00'].map((t) => partOfDay(at(`2026-12-31T${t}:00`)))).toEqual(['Sunrise', 'Day', 'Sunset', 'Night'])
  })
})
