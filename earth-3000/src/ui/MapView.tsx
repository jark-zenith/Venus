import { useEffect, useRef } from 'react'
import { inPolygon } from '../city/island'
import { live, use } from '../lib/store'
import { LANDMARK_NAMES } from '../scene/landmarks'

export const MAP = { sale: '#8fc3f7', owned: '#1d5fd1', mine: '#e0a100', held: '#a9b6c6', locked: '#e5484d' }
export interface Pick { building?: string; road?: string }
/** The city from above. With onPick, buildings and roads can be chosen. */
export function MapView({ mine, onPick, chosen }: { mine?: string[]; onPick?: (p: Pick) => void; chosen?: Pick }) {
  const ref = useRef<HTMLCanvasElement>(null), city = use((s) => s.city), deeds = use((s) => s.deeds), closed = use((s) => s.closed), shut = use((s) => s.shut), S = 900
  const side = (q: 'x' | 'z') => [Math.min(...city!.areas.map((a) => a[q] - a.r)), Math.max(...city!.areas.map((a) => a[q] + a.r))]
  const frame = () => { const [x0, x1] = side('x'), [z0, z1] = side('z'), k = S / (Math.max(x1 - x0, z1 - z0) + 80); return { k, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 } }
  useEffect(() => {
    const c = ref.current?.getContext('2d'); if (!c || !city) return
    const { k, cx, cz } = frame(), X = (x: number) => S / 2 + (x - cx) * k, Y = (z: number) => S / 2 + (z - cz) * k, poly = (p: [number, number][]) => { c.beginPath(); p.forEach(([x, z], i) => (i ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z)))) }
    c.fillStyle = '#eef5fd'; c.fillRect(0, 0, S, S); c.fillStyle = '#cfe8d6'; for (const p of city.parks) { poly(p); c.fill() }
    for (const r of city.roads) { const off = closed.includes(r.id!); c.strokeStyle = chosen?.road === r.id ? '#e0a100' : off ? MAP.locked : '#fff'; poly(r.pts); c.lineWidth = Math.max(off || chosen?.road === r.id ? 3 : 1, r.w * k); c.stroke() }
    for (const b of city.buildings) if (b.central) { const d = deeds[b.id]; c.fillStyle = d?.locked ? MAP.locked : mine?.includes(b.id) ? MAP.mine : d?.status === 'owned' ? MAP.owned : d?.status === 'available' ? MAP.sale : MAP.held; poly(b.pts); c.fill(); if (chosen?.building === b.id) { c.closePath(); c.strokeStyle = '#0b2545'; c.lineWidth = 3; c.stroke() } }
    c.font = '600 18px "Trebuchet MS", system-ui'; c.textAlign = 'center'; for (const l of city.landmarks) { c.fillStyle = shut.includes(l.id) ? MAP.locked : '#0b2545'; c.beginPath(); c.arc(X(l.x), Y(l.z), 8, 0, 7); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 4; c.strokeText(LANDMARK_NAMES[l.id], X(l.x), Y(l.z) - 14); c.fillText(LANDMARK_NAMES[l.id], X(l.x), Y(l.z) - 14) }
    const p = live.player; c.save(); c.translate(X(p.x), Y(p.z)); c.rotate(-p.heading); c.fillStyle = '#e5484d'; c.beginPath(); c.moveTo(0, 16); c.lineTo(10, -10); c.lineTo(-10, -10); c.fill(); c.restore()
  })
  const tap = (e: React.MouseEvent) => {
    if (!onPick || !city) return; const box = ref.current!.getBoundingClientRect(), { k, cx, cz } = frame(), x = ((e.clientX - box.left) / box.width * S - S / 2) / k + cx, z = ((e.clientY - box.top) / box.height * S - S / 2) / k + cz
    const mark = city.landmarks.find((l) => Math.hypot(l.x - x, l.z - z) < 14 / k), b = city.buildings.find((q) => q.central && Math.hypot(q.x - x, q.z - z) <= q.r && inPolygon(x, z, q.pts)); if (mark || b) { onPick({ building: mark?.id ?? b!.id }); return }
    let best = 12 / k, id: string | undefined; for (const r of city.roads) for (let i = 1; i < r.pts.length; i++) { const [ax, az] = r.pts[i - 1], dx = r.pts[i][0] - ax, dz = r.pts[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r.w / 2; if (d < best) { best = d; id = r.id } }
    if (id) onPick({ road: id })
  }
  return city && <canvas ref={ref} width={S} height={S} onClick={tap} style={onPick && { cursor: 'pointer' }} role="img" aria-label="Map of the central district" />
}
