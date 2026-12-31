// Display-only mirror of the server's rules. The database decides every real charge.
export const CREDITS_PER_USD = 1000
export function creditsForUsd(usd: number): number {
  if (!Number.isInteger(usd) || usd < 1 || usd > 500) throw new RangeError('Top-ups are whole dollars from $1 to $500')
  return usd * CREDITS_PER_USD
}
export const formatCredits = (n: number) => `${Math.round(n).toLocaleString('en-US')} credits`
export const deonCubFare = (a: { x: number; z: number }, b: { x: number; z: number }) => 50 + 10 * Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 100)
