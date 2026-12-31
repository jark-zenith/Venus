import type { SolidGrid } from './collision'
export const MIN_CAMERA_HEIGHT = 0.6
/** The four ways to see the city: over the shoulder, through your own eyes, facing yourself, and from above. */
export const VIEWS = ['back', 'eye', 'front', 'top'] as const
export type View = (typeof VIEWS)[number]
export const VIEW_NAMES: Record<View, string> = { back: 'Back view', eye: 'Eye view', front: 'Front view', top: 'Top view' }
export const nextView = (v: View): View => VIEWS[(VIEWS.indexOf(v) + 1) % VIEWS.length]
/** How far the camera may tilt. Through your own eyes you can also look up. */
export const clampPitch = (p: number, v: View = 'back') => Math.max(v === 'eye' ? -1.2 : -0.25, Math.min(1.3, p))

/** Third-person camera: pulls in when a wall is in the way and never drops below the ground. */
export function followCamera(px: number, py: number, pz: number, yaw: number, pitch: number, distance: number, solids: SolidGrid, step = 0.25): [number, number, number] {
  const hy = py + 1.7, ch = Math.cos(pitch), dx = Math.sin(yaw) * ch, dz = Math.cos(yaw) * ch
  let d = distance
  for (let t = 0.4; t <= distance; t += step) if (solids.inside(px + dx * t, pz + dz * t, hy + Math.sin(pitch) * t)) { d = Math.max(0.4, t - 0.4); break }
  const lift = Math.max(0, Math.min(distance, 2.6) - d) * 0.4 // with a wall close behind, look over the shoulder from above
  return [px + dx * d, Math.max(MIN_CAMERA_HEIGHT, hy + Math.sin(pitch) * d + lift), pz + dz * d]
}

/** Where the camera stands and what it looks at, in any view. "seen" is false when the figure should be hidden. */
export function viewCamera(view: View, p: { x: number; y: number; z: number }, yaw: number, pitch: number, zoom: number, solids: SolidGrid, step = 0.25): { eye: [number, number, number]; look: [number, number, number]; seen: boolean } {
  const { x, y, z } = p
  if (view === 'eye') { const a = pitch - 0.16, c = Math.cos(a); return { eye: [x, y + 1.62, z], look: [x - Math.sin(yaw) * c * 10, y + 1.62 - Math.sin(a) * 10, z - Math.cos(yaw) * c * 10], seen: false } }
  if (view === 'top') { const h = 8 + zoom * 2.4; return { eye: [x + Math.sin(yaw) * h * 0.12, y + h, z + Math.cos(yaw) * h * 0.12], look: [x, y, z], seen: true } } // a slight lean keeps "ahead" at the top of the screen
  const way = view === 'front' ? yaw + Math.PI : yaw, eye = followCamera(x, y, z, way, view === 'front' ? Math.min(pitch, 0.6) : pitch, view === 'front' ? Math.min(zoom, 8) : zoom, solids, step), gap = Math.hypot(eye[0] - x, eye[2] - z), look: [number, number, number] = [x, y + 1.65, z]
  if (gap < 1.4 && view === 'back') { const f = 1 - gap / 1.4; look[0] -= Math.sin(yaw) * 8 * f; look[2] -= Math.cos(yaw) * 8 * f } // back to a wall: look ahead
  return { eye, look, seen: gap > (view === 'front' ? 0.7 : 1.4) }
}
