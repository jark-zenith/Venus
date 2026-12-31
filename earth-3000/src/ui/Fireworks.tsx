import { useEffect, useRef } from 'react'

const COLOURS = ['255,196,120', '143,195,247', '232,130,96', '190,160,255', '150,235,215', '255,240,214']
interface Spark { x: number; y: number; px: number; py: number; vx: number; vy: number; life: number; age: number; c: string; w: number }
interface Rocket { x: number; y: number; vy: number; top: number; c: string; size: number }

/** Distant fireworks on one 2D canvas. It draws less when the device is slow, and stops while the tab is hidden or after it is removed. */
export function Fireworks({ still }: { still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!, g = el.getContext('2d'); if (!g) return
    const small = matchMedia('(max-width:700px),(pointer:coarse)').matches, gap = small ? 1000 / 30 : 1000 / 60
    let W = 0, H = 0, id = 0, last = 0, wait = 0, share = small ? 0.5 : 1, slow = 0, sparks: Spark[] = [], rockets: Rocket[] = []
    const burst = (x: number, y: number, c: string, size: number) => {
      const n = Math.round((50 + Math.random() * 40) * share), ring = Math.random() < 0.3, second = COLOURS[Math.floor(Math.random() * COLOURS.length)]
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + Math.random() * 0.1, v = size * (ring ? 1 : Math.sqrt(Math.random())); sparks.push({ x, y, px: x, py: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.3 + Math.random() * 1.1, age: 0, c: i % 4 ? c : second, w: 0.8 + Math.random() * 1.1 }) }
    }
    const launch = () => rockets.push({ x: W * (0.06 + Math.random() * 0.88), y: H, vy: -H * (0.5 + Math.random() * 0.2), top: H * (0.1 + Math.random() * 0.36), c: COLOURS[Math.floor(Math.random() * COLOURS.length)], size: Math.min(W, H) * (0.14 + Math.random() * 0.2) })
    const step = (dt: number) => {
      // Fade what is there instead of clearing it, which leaves the light trails.
      g.globalCompositeOperation = 'destination-out'; g.fillStyle = `rgba(0,0,0,${1 - Math.exp(-dt * 5)})`; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'lighter'
      wait -= dt; if (wait <= 0) { launch(); if (Math.random() < 0.3) launch(); wait = (0.5 + Math.random() * 0.9) / share }
      rockets = rockets.filter((r) => { const y = r.y; r.y += r.vy * dt; g.strokeStyle = `rgba(${r.c},.55)`; g.lineWidth = 1.4; g.beginPath(); g.moveTo(r.x, y); g.lineTo(r.x, r.y); g.stroke(); if (r.y > r.top) return true; burst(r.x, r.y, r.c, r.size); return false })
      const drag = Math.exp(-dt * 1.3)
      sparks = sparks.filter((s) => {
        s.age += dt; if (s.age >= s.life) return false
        s.px = s.x; s.py = s.y; s.vx *= drag; s.vy = s.vy * drag + 34 * dt; s.x += s.vx * dt; s.y += s.vy * dt
        const k = 1 - s.age / s.life, a = k * (k < 0.4 ? 0.55 + Math.random() * 0.45 : 1)
        g.strokeStyle = `rgba(${s.c},${a.toFixed(2)})`; g.lineWidth = s.w; g.beginPath(); g.moveTo(s.px, s.py); g.lineTo(s.x + 0.1, s.y); g.stroke(); return true
      })
    }
    const picture = () => { g.clearRect(0, 0, W, H); g.globalCompositeOperation = 'lighter'; for (const [x, y, c, r] of [[0.16, 0.24, 0, 0.17], [0.83, 0.2, 1, 0.21], [0.6, 0.11, 2, 0.1], [0.33, 0.12, 3, 0.09]]) for (let i = 0; i < 46; i++) { const a = (i / 46) * Math.PI * 2, R = Math.min(W, H) * r * (0.7 + ((i * 7) % 10) / 30); g.strokeStyle = `rgba(${COLOURS[c]},.5)`; g.lineWidth = 1.1; g.beginPath(); g.moveTo(W * x + Math.cos(a) * R * 0.45, H * y + Math.sin(a) * R * 0.45); g.lineTo(W * x + Math.cos(a) * R, H * y + Math.sin(a) * R); g.stroke() } }
    const size = () => { const d = Math.min(devicePixelRatio || 1, small ? 1 : 1.5); W = innerWidth; H = innerHeight; el.width = W * d; el.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); g.lineCap = 'round'; if (still || share < 0.2) picture() }
    const frame = (t: number) => {
      id = requestAnimationFrame(frame); const ms = t - last; if (ms < gap - 4) return; last = t
      if (ms < 500) slow = slow * 0.96 + (ms > gap * 1.8 ? 0.04 : 0)
      if (slow > 0.6) { share *= 0.6; slow = 0; if (share < 0.2) { stop(); picture(); return } } // too slow even with few sparks: keep a still picture
      step(Math.min(ms / 1000, 0.05))
    }
    const stop = () => { cancelAnimationFrame(id); id = 0 }
    const show = () => { stop(); if (!still && share >= 0.2 && !document.hidden) { last = performance.now(); id = requestAnimationFrame(frame) } }
    size(); show(); addEventListener('resize', size); document.addEventListener('visibilitychange', show)
    return () => { stop(); removeEventListener('resize', size); document.removeEventListener('visibilitychange', show) }
  }, [still])
  return <canvas ref={ref} className="fireworks" aria-hidden="true" />
}
