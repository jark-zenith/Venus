// The arrival, as pure timing: orbit -> dive to Earth -> clouds -> island approach -> city.
export type Stage = 'orbit' | 'dive' | 'clouds' | 'approach' | 'done'
export const STAGES: [Stage, number][] = [['orbit', 8], ['dive', 5], ['clouds', 2], ['approach', 11]]
export const INTRO_LENGTH = STAGES.reduce((s, [, t]) => s + t, 0)
export function introAt(t: number): { stage: Stage; k: number } {
  for (const [stage, len] of STAGES) { if (t < len) return { stage, k: Math.max(0, t) / len }; t -= len }
  return { stage: 'done', k: 1 }
}
/** White cloud cover, 0 to 1. Hides the cut from space to the city. */
export function cloudCover(t: number): number {
  const { stage, k } = introAt(t)
  if (stage === 'dive') return Math.max(0, (k - 0.8) / 0.2)
  if (stage === 'clouds') return 1
  if (stage === 'approach') return Math.max(0, 1 - k / 0.12)
  return 0
}
/** Speed ramping for the flight in: quick over the sea, slow past the landmarks, quick again, and a soft landing. Never goes backwards. */
export function ramp(k: number): number {
  const c = Math.max(0, Math.min(1, k)), e = c * c * (3 - 2 * c)
  return e + 0.09 * Math.sin(2 * Math.PI * e)
}
/** How fast the ramp is moving, about 0 to 1. Used for motion blur. */
export const rampSpeed = (k: number) => Math.max(0, Math.min(1, (ramp(k + 0.01) - ramp(k - 0.01)) / 0.02 / 2))
