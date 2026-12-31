import type { SolidGrid } from './collision'
export const MIN_CAMERA_HEIGHT = 0.6
export const clampPitch = (p: number) => Math.max(-0.25, Math.min(1.3, p))

/** Third-person camera: pulls in when a wall is in the way and never drops below the ground. */
export function followCamera(px: number, py: number, pz: number, yaw: number, pitch: number, distance: number, solids: SolidGrid, step = 0.25): [number, number, number] {
  const hy = py + 1.7, ch = Math.cos(pitch), dx = Math.sin(yaw) * ch, dz = Math.cos(yaw) * ch
  let d = distance
  for (let t = 0.4; t <= distance; t += step) if (solids.inside(px + dx * t, pz + dz * t, hy + Math.sin(pitch) * t)) { d = Math.max(0.4, t - 0.4); break }
  const lift = Math.max(0, Math.min(distance, 2.6) - d) * 0.4 // with a wall close behind, look over the shoulder from above
  return [px + dx * d, Math.max(MIN_CAMERA_HEIGHT, hy + Math.sin(pitch) * d + lift), pz + dz * d]
}
