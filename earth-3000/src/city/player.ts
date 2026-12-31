import type { SolidGrid } from './collision'
import type { Area } from './types'

export interface Input { forward: number; right: number; run: boolean; jump: boolean }
export interface PlayerState { x: number; y: number; z: number; heading: number; vx: number; vz: number; vy: number }
export const PLAYER_RADIUS = 0.45, WALK = 5, RUN = 13, GRAVITY = 22, JUMP = 7.5

export const spawn = (x: number, z: number, heading = 0): PlayerState => ({ x, y: 0, z, heading, vx: 0, vz: 0, vy: 0 })

/** One simulation step. yaw is the camera direction; movement is relative to it. */
export function stepPlayer(p: PlayerState, input: Input, yaw: number, dt: number, solids: SolidGrid, areas: Area[]): PlayerState {
  const n = { ...p }, len = Math.hypot(input.forward, input.right)
  let tx = 0, tz = 0
  if (len > 0) {
    const speed = input.run ? RUN : WALK, f = input.forward / Math.max(1, len), r = input.right / Math.max(1, len)
    tx = (-Math.sin(yaw) * f + Math.cos(yaw) * r) * speed; tz = (-Math.cos(yaw) * f - Math.sin(yaw) * r) * speed
    const want = Math.atan2(tx, tz), turn = Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading))
    n.heading = p.heading + turn * Math.min(1, dt * 12)
  }
  const ease = Math.min(1, dt * 10)
  n.vx += (tx - n.vx) * ease; n.vz += (tz - n.vz) * ease
  // Small sub-steps stop a fast runner passing through thin walls.
  const parts = Math.max(1, Math.ceil((Math.hypot(n.vx, n.vz) * dt) / 0.3))
  for (let i = 0; i < parts; i++) [n.x, n.z] = solids.resolve(n.x + (n.vx * dt) / parts, n.z + (n.vz * dt) / parts, PLAYER_RADIUS)
  const past = areas.map((a) => Math.hypot(n.x - a.x, n.z - a.z) - a.r), over = Math.min(...past)
  if (over > 0) { const a = areas[past.indexOf(over)], k = a.r / (a.r + over); n.x = a.x + (n.x - a.x) * k; n.z = a.z + (n.z - a.z) * k; [n.x, n.z] = solids.resolve(n.x, n.z, PLAYER_RADIUS) }
  if (input.jump && p.y <= 0) n.vy = JUMP
  n.vy -= GRAVITY * dt; n.y += n.vy * dt
  if (n.y <= 0) { n.y = 0; n.vy = 0 }
  return n
}
