// Display-only mirror of the server's rules. The database decides every real charge.
export const CREDITS_PER_USD = 1000
export function creditsForUsd(usd: number): number {
  if (!Number.isInteger(usd) || usd < 1 || usd > 500) throw new RangeError('Top-ups are whole dollars from $1 to $500')
  return usd * CREDITS_PER_USD
}
export const formatCredits = (n: number) => `${Math.round(n).toLocaleString('en-US')} Venus Coin${Math.round(n) === 1 ? '' : 's'}`
/** The owner's pass covers every price. */
export const canPay = (me: { unlimited: boolean; balance: number } | null, price: number) => !!me && (me.unlimited || me.balance >= price)
export const purse = (me: { unlimited: boolean; balance: number }) => (me.unlimited ? 'Unlimited' : formatCredits(me.balance))
/** The owner sets both numbers in the control room. */
export const deonCubFare = (a: { x: number; z: number }, b: { x: number; z: number }, base = 50, per100 = 10) => base + per100 * Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 100)
