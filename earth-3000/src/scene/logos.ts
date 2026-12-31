import * as THREE from 'three'

/** Draws the Deon "D" or the Pruden "P" from the owner's blueprints, in a box of the given size centred on x, y. */
export function drawLogo(c: CanvasRenderingContext2D, kind: 'D' | 'P', x: number, y: number, size: number, o: { ring?: boolean; color?: string } = {}) {
  const orbit = (from: number, to: number) => { c.save(); c.translate(x, y); c.rotate(-0.36); c.scale(size, size); c.strokeStyle = '#f0b429'; c.lineWidth = 0.055; c.beginPath(); c.ellipse(0, 0.02, 0.52, 0.2, 0, from, to); c.stroke(); c.restore() }
  if (o.ring) orbit(Math.PI, Math.PI * 2)
  c.save(); c.translate(x, y); const k = o.ring ? size * 0.72 : size; c.transform(k, 0, -0.26 * k, k, 0, 0)
  c.strokeStyle = o.color ?? '#fff'; c.lineWidth = 0.17; c.lineJoin = 'miter'; c.beginPath()
  if (kind === 'D') { c.moveTo(-0.4, -0.36); c.lineTo(0.02, -0.36); c.bezierCurveTo(0.5, -0.36, 0.5, 0.36, 0.02, 0.36); c.lineTo(-0.17, 0.36); c.lineTo(-0.17, -0.12) }
  else { c.moveTo(-0.38, -0.36); c.lineTo(0.14, -0.36); c.bezierCurveTo(0.5, -0.36, 0.5, 0.12, 0.14, 0.12); c.lineTo(-0.02, 0.12); c.moveTo(-0.17, -0.14); c.lineTo(-0.17, 0.48) }
  c.stroke(); c.restore()
  if (o.ring) orbit(0, Math.PI)
}
export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const e = document.createElement('canvas'); e.width = w; e.height = h; draw(e.getContext('2d')!)
  const t = new THREE.CanvasTexture(e); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t
}
export const logoTexture = (kind: 'D' | 'P', ring = false, bg?: string) => canvasTexture(256, 256, (c) => { if (bg) { c.fillStyle = bg; c.fillRect(0, 0, 256, 256) } drawLogo(c, kind, 128, 128, 225, { ring }) })
