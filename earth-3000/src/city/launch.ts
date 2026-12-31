/** What the server says about opening: its own time, the opening time (both in milliseconds) and whether the public may enter now. */
export interface Launch { now: number; opens_at: number; open: boolean }
/** Server time, carried forward by a steady timer that changing the device's clock does not move. */
export interface ServerClock { server: number; steady: number }

/** The answer left the server about half a round trip ago. */
export const syncClock = (serverNow: number, sent: number, received: number): ServerClock => ({ server: serverNow + (received - sent) / 2, steady: received })
export const serverTime = (c: ServerClock, steady: number) => c.server + (steady - c.steady)

export interface Left { days: number; hours: number; minutes: number; seconds: number; done: boolean }
/** Rounds up, so the last second shows 1 and zero means the time has come. */
export function timeLeft(opensAt: number, now: number): Left {
  const s = Math.max(0, Math.ceil((opensAt - now) / 1000))
  return { days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60, done: s === 0 }
}
/** How long to wait before asking the server again. Random parts keep everyone's browser from asking at the same instant. */
export function nextCheck(msLeft: number, tries: number, random = Math.random()): number {
  if (msLeft > 0) return Math.min(msLeft + 100 + random * 1500, 60_000 + random * 30_000)
  return Math.min(1000 * 1.5 ** tries, 8000) * (0.75 + random * 0.5)
}
