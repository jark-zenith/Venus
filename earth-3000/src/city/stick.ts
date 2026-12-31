/** Turns a thumb position into a direction. A small dead zone stops drift; the knob never leaves its ring. */
export function stickFrom(dx: number, dy: number, reach: number): { x: number; y: number; dx: number; dy: number } {
  const l = Math.hypot(dx, dy), k = l > reach ? reach / l : 1, m = Math.min(1, l / reach), v = m < 0.14 ? 0 : (m - 0.14) / 0.86
  return { x: l ? (dx / l) * v : 0, y: l ? (-dy / l) * v || 0 : 0, dx: dx * k, dy: dy * k }
}
/** How hard the graphics should try at the start; the city then adjusts to the measured frame rate. */
export function startQuality(o: { asked?: string | null; touch: boolean; memory?: number; cores?: number; small: number }): 'low' | 'medium' | 'high' {
  if (o.asked === 'balanced') return 'medium'
  if (o.asked === 'low' || o.asked === 'medium' || o.asked === 'high') return o.asked
  if ((o.memory ?? 8) <= 3 || (o.cores ?? 8) <= 3) return 'low'
  return o.touch || o.small < 600 || (o.memory ?? 8) <= 4 || (o.cores ?? 8) <= 4 ? 'medium' : 'high'
}
