// The front of Venus Cinema. All of the art is our own, drawn here.
import * as THREE from 'three'
import { CINEMA, FILMS } from '../city/cinema'
import type { Door } from '../city/interior'
import { Mesher, textTexture } from './geometry'
import { paint } from './materials'

const FONT = '"Trebuchet MS", system-ui, sans-serif'
/** The poster: the city at dusk under a big moon, with a Deon Cub on the way in. */
export function poster(w = 1024, h = 512, line = 'Now showing') {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d')!, sky = x.createLinearGradient(0, 0, 0, h), u = h / 512
  sky.addColorStop(0, '#0a1840'); sky.addColorStop(0.55, '#7a3f8f'); sky.addColorStop(0.85, '#ff9a5a'); x.fillStyle = sky; x.fillRect(0, 0, w, h)
  x.fillStyle = '#ffffffcc'; for (let i = 0; i < 70; i++) x.fillRect((i * 197.3) % w, (i * 71.7) % (h * 0.45), 2 * u, 2 * u)
  x.fillStyle = '#ffe9c4'; x.beginPath(); x.arc(w * 0.76, h * 0.42, 118 * u, 0, 7); x.fill(); x.fillStyle = '#f3d3a0'; for (const [a, b, r] of [[-40, -30, 22], [35, 20, 30], [-15, 55, 16]]) { x.beginPath(); x.arc(w * 0.76 + a * u, h * 0.42 + b * u, r * u, 0, 7); x.fill() }
  for (let i = 0; i < 26; i++) { const bw = (26 + ((i * 37) % 30)) * u, bh = (80 + ((i * 83) % 170)) * u, bx = (i / 25) * (w + 40 * u) - 40 * u, by = h * 0.86 - bh; x.fillStyle = i % 2 ? '#141c3d' : '#1d2850'; x.fillRect(bx, by, bw, bh); x.fillStyle = '#ffd98a'; for (let k = 0; k < bh / (18 * u) - 1; k++) for (let j = 0; j < 3; j++) if ((i * 7 + k * 5 + j * 3) % 4 === 0) x.fillRect(bx + (5 + j * 8) * u, by + (8 + k * 18) * u, 4 * u, 7 * u) }
  x.fillStyle = '#10204a'; x.beginPath(); x.moveTo(w * 0.7, h * 0.86); x.quadraticCurveTo(w * 0.735, h * 0.4, w * 0.75, h * 0.1); x.quadraticCurveTo(w * 0.765, h * 0.4, w * 0.8, h * 0.86); x.fill(); x.fillStyle = '#0b1230'; x.fillRect(0, h * 0.86, w, h)
  x.fillStyle = '#fff'; x.beginPath(); x.roundRect(w * 0.52, h * 0.86, 92 * u, 32 * u, 14 * u); x.fill(); x.fillStyle = '#54c7ff'; x.fillRect(w * 0.52 + 16 * u, h * 0.86 + 6 * u, 56 * u, 11 * u); x.fillStyle = '#111'; for (const a of [20, 72]) { x.beginPath(); x.arc(w * 0.52 + a * u, h * 0.86 + 32 * u, 9 * u, 0, 7); x.fill() }
  x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillStyle = '#ffc93c'; x.font = `700 ${34 * u}px ${FONT}`; x.fillText(line.toUpperCase(), 44 * u, 84 * u); x.fillStyle = '#fff'; x.shadowColor = '#0a1840'; x.shadowBlur = 18 * u; x.font = `800 ${92 * u}px ${FONT}`; x.fillText('One night', 40 * u, 184 * u); x.fillText('in Venus City', 40 * u, 276 * u, w * 0.58); x.shadowBlur = 0
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t
}
/** Name, billboard, canopy and film titles over the door. Named after the building, so it is hidden while you are inside. */
export function cinemaFront(door: Door) {
  const g = new THREE.Group(), m = new Mesher(), C = (s: string) => new THREE.Color(s), glow = (map: THREE.Texture, w: number, h: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map })); o.position.set(0, y, z); g.add(o) }
  g.name = CINEMA; g.position.set(door.x, 0, door.z); g.rotation.y = Math.atan2(door.nx, door.nz)
  m.box(0, 4, 1.6, 18, 0.9, 3.2, C('#8f1d2c')); m.box(0, 3.94, 1.6, 18.2, 0.08, 3.4, C('#ffc93c')); m.box(0, 5.8, 0.3, 21, 10.8, 0.5, C('#10182f')); m.box(0, 17.4, 0.3, 21, 2.9, 0.5, C('#8f1d2c')); for (const s of [-1, 1]) m.box(s * 10.3, 5.8, 0.62, 0.3, 14.5, 0.16, C('#ffc93c'))
  g.add(new THREE.Mesh(m.build(), paint)); glow(poster(), 19.8, 9.9, 11.2, 0.58); glow(textTexture('VENUS CINEMA', { w: 1024, h: 128, bg: '#8f1d2c', fg: '#ffe9b0' }), 19.6, 2.45, 18.85, 0.58)
  glow(textTexture(FILMS.map((f) => f.title).join('  ·  '), { w: 1024, h: 48, bg: '#fff6dd', fg: '#5a1220' }), 17.4, 0.75, 4.45, 3.22)
  return g
}
