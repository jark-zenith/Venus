import { describe, expect, it, vi } from 'vitest'
import { nextCheck, serverTime, syncClock, timeLeft } from '../src/city/launch'

const OPENS = Date.UTC(2026, 11, 31, 21) // 00:00 on 1 January 2027 in Nairobi
describe('countdown', () => {
  it('targets midnight in Nairobi whatever the visitor\'s timezone', () => {
    expect(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', dateStyle: 'short', timeStyle: 'medium' }).format(OPENS)).toBe('01/01/2027, 00:00:00')
  })
  it('shows the right time left', () => {
    expect(timeLeft(OPENS, OPENS - (2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000)).toEqual({ days: 2, hours: 3, minutes: 4, seconds: 5, done: false })
    expect(timeLeft(OPENS, OPENS - 1)).toMatchObject({ seconds: 1, done: false })
    for (const late of [0, 1, 9e9]) expect(timeLeft(OPENS, OPENS + late)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0, done: true })
  })
  it('follows the server clock when the device clock is wrong or changed', () => {
    const c = syncClock(OPENS - 60_000, 1000, 1200); vi.useFakeTimers()
    try { vi.setSystemTime(OPENS + 9e9); expect(serverTime(c, 1200)).toBe(OPENS - 59_900); expect(timeLeft(OPENS, serverTime(c, 11_200)).seconds).toBe(50) } finally { vi.useRealTimers() }
  })
  it('checks soon after midnight, spreads visitors out and backs off', () => {
    for (const r of [0, 1]) { expect(nextCheck(5000, 0, r)).toBeGreaterThan(5000); expect(nextCheck(5000, 0, r)).toBeLessThanOrEqual(6600) }
    expect(nextCheck(9e9, 0, 1)).toBeLessThanOrEqual(90_000); expect(nextCheck(0, 0, 0)).toBeGreaterThanOrEqual(750); expect(nextCheck(-1, 50, 1)).toBeLessThanOrEqual(10_000)
  })
})
