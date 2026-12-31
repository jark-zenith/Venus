// The lift as pure timing: doors, waiting, moving. The scene draws it and the walls follow it.
export type LiftPhase = 'shut' | 'coming' | 'opening' | 'open' | 'closing' | 'moving'
export interface LiftState { phase: LiftPhase; /** 0 shut, 1 fully open. */ open: number; t: number; from: number; to: number; /** Seconds the trip takes. */ time: number; /** Stays true from arriving until the User has stepped out, so the floor list does not pop up again. */ arrived: boolean }
export const DOOR_TIME = 0.9, WAIT = 1.1, LINGER = 5
export const newLift = (): LiftState => ({ phase: 'shut', open: 0, t: 0, from: 0, to: 0, time: 0, arrived: false })
/** Taller trips take longer, but nobody waits more than ten seconds. */
export const tripTime = (floors: number) => Math.min(10, 1.8 + 0.9 * Math.sqrt(Math.abs(floors)) + 0.03 * Math.abs(floors))
export const walkable = (l: LiftState) => l.open > 0.8
export const callLift = (l: LiftState): LiftState => (l.phase === 'shut' ? { ...l, phase: 'coming', t: 0 } : l.phase === 'closing' ? { ...l, phase: 'opening' } : l)
export const sendLift = (l: LiftState, from: number, to: number): LiftState => (from === to || l.phase === 'moving' ? l : { ...l, phase: 'closing', from, to, t: 0, time: tripTime(to - from), arrived: false })
const going = (l: LiftState) => l.from !== l.to
/** Share of the trip done: pulls away and stops gently. */
export const tripAt = (l: LiftState) => { const k = l.phase === 'moving' ? Math.min(1, l.t / l.time) : 0; return k * k * (3 - 2 * k) }
/** One step. "blocked" is someone in the doorway, "near" is someone in or beside the lift. "arrive" means the new floor must be shown now. */
export function stepLift(l: LiftState, dt: number, blocked: boolean, near: boolean): { lift: LiftState; arrive: boolean } {
  const n = { ...l, t: l.t + dt }
  switch (l.phase) {
    case 'coming': if (n.t >= WAIT) { n.phase = 'opening'; n.t = 0 } break
    case 'opening': n.open = Math.min(1, l.open + dt / DOOR_TIME); if (n.open === 1) { n.phase = 'open'; n.t = 0 } break
    case 'open': if (near || blocked) n.t = 0; else if (n.t > LINGER) { n.phase = 'closing'; n.from = n.to } break
    case 'closing': if (blocked) { n.phase = 'opening'; n.from = n.to; break } n.open = Math.max(0, l.open - dt / DOOR_TIME); if (n.open === 0) { n.t = 0; n.phase = going(l) ? 'moving' : 'shut' } break
    case 'moving': if (n.t >= l.time) return { lift: { ...n, phase: 'opening', t: 0, from: l.to, arrived: true }, arrive: true }
  }
  return { lift: n, arrive: false }
}
