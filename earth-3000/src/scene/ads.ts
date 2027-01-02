// Billboards and street posters. Approved adverts play as silent video; until there are some, the boards show the city's own posters.
import * as THREE from 'three'
import type { Board } from '../city/ads'
import { Mesher } from './geometry'
import { paint } from './materials'

const C = (s: string) => new THREE.Color(s), FONT = '"Trebuchet MS", system-ui, sans-serif'
type Art = { bg: [string, string]; fg: string; mark: string; name: string; line: string; draw: (x: CanvasRenderingContext2D) => void }
const ring = (x: CanvasRenderingContext2D, a: number, b: number, r: number, c: string, w = 10) => { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.arc(a, b, r, 0, 7); x.stroke() }
/** Our own businesses only, drawn here. */
const ART: Art[] = [
  { bg: ['#ffffff', '#fff3a8'], fg: '#0f6b35', mark: '#ffd21f', name: 'ATIR Network', line: 'Connect, Browse, Enjoy', draw: (x) => { for (const [i, r] of [44, 84, 124].entries()) { x.strokeStyle = i % 2 ? '#ffd21f' : '#16a34a'; x.lineWidth = 20; x.beginPath(); x.arc(840, 330, r, -2.5, -0.64); x.stroke() } x.fillStyle = '#16a34a'; x.beginPath(); x.arc(840, 325, 20, 0, 7); x.fill() } },
  { bg: ['#0b2f73', '#2f7de0'], fg: '#ffffff', mark: '#ffc93c', name: 'Venus Work', line: 'Hire Kenyan freelancers. venuswork.co.ke', draw: (x) => { x.strokeStyle = '#ffc93c'; x.lineWidth = 30; x.beginPath(); x.moveTo(740, 140); x.lineTo(840, 340); x.lineTo(940, 140); x.stroke() } },
  { bg: ['#eaf3ff', '#bcd8fb'], fg: '#0b2545', mark: '#1d5fd1', name: 'Deon Cubs', line: 'Self-driving rides across the city', draw: (x) => { x.fillStyle = '#fff'; x.beginPath(); x.roundRect(700, 210, 270, 110, 50); x.fill(); x.fillStyle = '#17324a'; x.beginPath(); x.roundRect(740, 228, 190, 44, 20); x.fill(); for (const a of [760, 910]) { x.fillStyle = '#111'; x.beginPath(); x.arc(a, 322, 32, 0, 7); x.fill(); ring(x, a, 322, 16, '#54c7ff', 6) } } },
  { bg: ['#10182f', '#4a2f8f'], fg: '#ffffff', mark: '#58e0c0', name: 'Jasvo AI', line: 'The first AI release from Teravex Labs', draw: (x) => { for (const r of [46, 86, 126]) ring(x, 840, 245, r, r === 86 ? '#58e0c0' : '#8f7bff', 8); x.fillStyle = '#fff'; x.beginPath(); x.arc(840, 245, 22, 0, 7); x.fill() } },
  { bg: ['#5a1220', '#8f1d2c'], fg: '#ffe9b0', mark: '#ffc93c', name: 'Venus Cinema', line: 'Free films for all ages', draw: (x) => { x.fillStyle = '#10182f'; x.fillRect(700, 150, 270, 170); x.fillStyle = '#ffc93c'; x.beginPath(); x.moveTo(800, 190); x.lineTo(800, 280); x.lineTo(880, 235); x.fill() } },
]
function art(a: Art) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, 1024, 512); g.addColorStop(0, a.bg[0]); g.addColorStop(1, a.bg[1]); x.fillStyle = g; x.fillRect(0, 0, 1024, 512); a.draw(x)
  x.fillStyle = a.mark; x.fillRect(56, 120, 90, 14); x.fillStyle = a.fg; x.textBaseline = 'alphabetic'; x.font = `800 92px ${FONT}`; x.fillText(a.name, 52, 246, 620); x.font = `600 42px ${FONT}`; const words = a.line.split(' '); let line = '', y = 322; for (const w of words) { if (x.measureText(`${line} ${w}`).width > 600) { x.fillText(line, 56, y); y += 54; line = w } else line = line ? `${line} ${w}` : w } x.fillText(line, 56, y)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t
}

export function buildAds(boards: Board[]) {
  const root = new THREE.Group(), m = new Mesher(), posters = ART.map((a) => new THREE.MeshBasicMaterial({ map: art(a) })), faces: { o: THREE.Mesh; home: THREE.Material; big: boolean; x: number; z: number }[] = []
  for (const [i, b] of boards.entries()) {
    const [w, h, y] = b.big ? [11, 5.5, 5] : [3.4, 1.7, 1.1], box = (u: number, y0: number, l: number, t: number, d: number, c: string) => m.box(b.x + Math.cos(b.a) * u, y0, b.z - Math.sin(b.a) * u, l, t, d, C(c), -b.a)
    for (const s of b.big ? [-0.32, 0.32] : [-0.42, 0.42]) box(s * w, 0, b.big ? 0.45 : 0.12, y + 0.3, b.big ? 0.45 : 0.12, '#3b4752'); box(0, y - 0.15, w + 0.4, h + 0.3, b.big ? 0.5 : 0.16, '#1b2530'); if (b.big) box(0, y - 0.6, w + 0.4, 0.12, 1.5, '#55636f')
    for (const s of [0, 1]) { const home = posters[(i + s * 2) % posters.length], o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), home), d = (b.big ? 0.27 : 0.1) * (s ? -1 : 1); o.position.set(b.x + Math.sin(b.a) * d, y + h / 2, b.z + Math.cos(b.a) * d); o.rotation.y = b.a + s * Math.PI; root.add(o); faces.push({ o, home, big: b.big, x: b.x, z: b.z }) }
  }
  root.add(new THREE.Mesh(m.build(), paint))
  let list: string[] = [], now = 0, bad = 0, video: HTMLVideoElement | null = null, film: THREE.MeshBasicMaterial | null = null, tick = 0, showing = false, ready = false
  const still = () => { if (showing) { showing = false; for (const f of faces) f.o.material = f.home } }
  const load = () => { if (!video || !list.length) return; still(); ready = false; video.pause(); video.src = list[now % list.length]; video.load(); video.play().catch(() => {}) }
  const stop = () => { still(); ready = false; video?.pause(); video?.removeAttribute('src'); video?.load() }
  return {
    root, boards,
    /** Addresses of the approved videos. One plays at a time, without sound, on every board nearby. */
    play(urls: string[]) {
      if (urls.join() === list.join()) return; list = urls; now = bad = 0; if (!urls.length) { stop(); return }
      if (!video) { video = document.createElement('video'); video.muted = true; video.playsInline = true; video.crossOrigin = 'anonymous'; video.preload = 'auto'; video.onloadeddata = () => { ready = video!.readyState >= 2 && video!.videoWidth > 0 && video!.videoHeight > 0; if (ready && film?.map) film.map.needsUpdate = true }; video.onended = () => { still(); ready = false; bad = 0; now++; load() }; video.onerror = () => { ready = false; if (!list.length) return; still(); now++; if (++bad < list.length) load() }; const t = new THREE.VideoTexture(video); t.colorSpace = THREE.SRGBColorSpace; film = new THREE.MeshBasicMaterial({ map: t }) }
      load()
    },
    /** Twice a second: the video runs only while a board is close enough to watch. */
    near(x: number, z: number, dt: number, away: boolean) {
      tick += dt; if (tick < 0.5 || !video || !list.length) return; tick = 0; const close = !away && boards.some((b) => Math.hypot(b.x - x, b.z - z) < 260)
      if (!close) { if (!video.paused) video.pause(); return } if (video.paused && bad < list.length) video.play().catch(() => {})
      if (!showing && ready && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 && bad < list.length) { showing = true; for (const f of faces) f.o.material = film! }
    },
    state: () => ({ playing: showing, list: list.length }),
    dispose() { list = []; if (video) { video.onerror = video.onended = video.onloadeddata = null; stop() } film?.map?.dispose(); film?.dispose() },
  }
}
