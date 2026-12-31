/** What the server says about opening: its own time, the opening time (both in milliseconds) and whether the public may enter now. */
export interface Launch { now: number; opens_at: number; open: boolean }

/** New Year celebrations in the city: from midnight on 1 January 2027 to the end of 2 January, Nairobi time. */
export const celebrating = (ms: number) => ms >= Date.UTC(2026, 11, 31, 21) && ms < Date.UTC(2027, 0, 2, 21)
