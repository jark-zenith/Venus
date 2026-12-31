// Earth from orbit, hand-drawn: simplified land outlines, clouds and the ten Pruden satellites.
import * as THREE from 'three'
import { rng } from './geometry'
import { buildFleet } from './satellite'

// Rough [longitude, latitude] outlines, drawn for this project.
const LAND: number[][][] = [
  [[-17, 15], [-16, 24], [-9, 32], [-5, 36], [10, 37], [11, 33], [20, 32], [32, 31], [35, 27], [38, 20], [43, 12], [51, 12], [47, 4], [41, -2], [39, -7], [41, -15], [35, -21], [33, -27], [27, -34], [18, -34], [12, -18], [13, -8], [9, 1], [9, 4], [4, 6], [-8, 4], [-13, 9]],
  [[-9, 37], [-9, 43], [-2, 44], [-2, 48], [4, 51], [9, 54], [11, 58], [6, 59], [6, 62], [15, 69], [26, 71], [41, 67], [60, 69], [72, 73], [105, 78], [140, 73], [170, 70], [180, 68], [178, 63], [163, 60], [157, 52], [155, 58], [142, 59], [136, 54], [141, 50], [131, 43], [127, 38], [122, 39], [119, 35], [121, 29], [115, 22], [108, 21], [109, 13], [105, 9], [101, 13], [104, 1], [99, 8], [97, 17], [90, 22], [80, 14], [77, 8], [73, 18], [68, 24], [57, 26], [51, 28], [57, 23], [52, 16], [43, 13], [39, 21], [35, 29], [35, 36], [27, 37], [26, 41], [21, 37], [19, 42], [13, 46], [18, 40], [15, 38], [9, 44], [3, 42], [-1, 37]],
  [[-168, 66], [-155, 71], [-125, 70], [-95, 72], [-82, 68], [-95, 60], [-80, 52], [-78, 60], [-65, 59], [-56, 52], [-66, 45], [-74, 40], [-81, 31], [-80, 25], [-84, 30], [-97, 27], [-97, 20], [-90, 21], [-87, 16], [-83, 10], [-78, 8], [-85, 11], [-105, 20], [-112, 30], [-122, 37], [-124, 48], [-135, 58], [-152, 59], [-165, 55]],
  [[-78, 8], [-72, 12], [-60, 9], [-50, 1], [-35, -6], [-39, -17], [-48, -27], [-57, -36], [-65, -42], [-68, -53], [-74, -50], [-72, -30], [-70, -18], [-81, -5]],
  [[114, -22], [122, -18], [130, -12], [136, -12], [140, -17], [143, -11], [153, -26], [150, -37], [140, -38], [131, -31], [116, -35]],
  [[-55, 60], [-43, 60], [-22, 70], [-20, 80], [-45, 83], [-68, 77]], [[44, -25], [50, -15], [49, -12], [44, -17]], [[131, 32], [140, 36], [142, 44], [138, 37]], [[-5, 50], [1, 52], [-3, 58], [-6, 56]],
  [[96, 5], [106, -6], [103, -4]], [[109, 1], [118, 6], [116, -4]], [[131, -1], [150, -10], [141, -9]], [[173, -35], [178, -38], [168, -47]], [[-180, -78], [-120, -74], [-60, -66], [0, -70], [60, -67], [120, -66], [180, -72], [180, -90], [-180, -90]],
]
export const CITY_LON = 47, CITY_LAT = -4 // the fictional island sits off the East African coast

function earthMaps() {
  const W = 2048, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H
  const x = c.getContext('2d')!, X = (lon: number) => ((lon + 180) / 360) * W, Y = (lat: number) => ((90 - lat) / 180) * H, r = rng(4)
  const sea = x.createLinearGradient(0, 0, 0, H); sea.addColorStop(0, '#1c4468'); sea.addColorStop(0.5, '#0c4a80'); sea.addColorStop(1, '#15395c'); x.fillStyle = sea; x.fillRect(0, 0, W, H)
  // Fractal edges turn the rough outlines into believable coastlines.
  const rough = (p: number[][]) => { for (let n = 0, amp = 0.13; n < 4; n++, amp *= 0.95) p = p.flatMap((a, i) => { const b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], k = Math.hypot(dx, dy) > 100 ? 0 : (r() - 0.5) * 2 * amp; return [a, [(a[0] + b[0]) / 2 - dy * k, (a[1] + b[1]) / 2 + dx * k]] }); return p }
  const LANDS = LAND.map(rough)
  const path = (p: number[][]) => { x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(X(a), Y(b)) : x.moveTo(X(a), Y(b)))); x.closePath() }
  x.lineJoin = 'round'
  for (const p of LANDS) { path(p); x.strokeStyle = 'rgba(60,150,175,.16)'; for (const w of [22, 15, 9]) { x.lineWidth = w; x.stroke() } x.fillStyle = '#5d7a3e'; x.strokeStyle = '#5d7a3e'; x.lineWidth = 1.5; x.fill(); x.stroke() }
  x.save(); x.beginPath(); for (const p of LANDS) p.forEach(([a, b], i) => (i ? x.lineTo(X(a), Y(b)) : x.moveTo(X(a), Y(b)))); x.clip()
  const e = document.createElement('canvas'); e.width = 512; e.height = 256; const z = e.getContext('2d')!
  for (let i = 0; i < 5200; i++) { // deserts, forests and ice by latitude
    const lon = r() * 360 - 180, lat = r() * 180 - 90, a = Math.abs(lat), dry = a > 15 && a < 33 && r() < 0.8
    z.fillStyle = a > 66 ? 'rgba(235,242,246,.7)' : dry ? 'rgba(201,168,106,.33)' : a < 12 ? 'rgba(38,92,42,.35)' : 'rgba(96,120,66,.3)'
    z.beginPath(); z.ellipse(X(lon) / 4, Y(lat) / 4, 1.5 + r() * 6, 1 + r() * 3, r() * 3, 0, 7); z.fill()
  }
  x.filter = 'blur(5px)'; x.drawImage(e, 0, 0, W, H); x.filter = 'none'
  x.restore()
  const d = document.createElement('canvas'); d.width = 1024; d.height = 512; const y = d.getContext('2d')!
  for (let i = 0; i < 260; i++) { const cx = r() * 1024, cy = 40 + r() * 430, len = 30 + r() * 120, tilt = (r() - 0.5) * 0.8; for (let k = 0; k < 14; k++) { const u = (k / 14 - 0.5) * len; y.fillStyle = `rgba(255,255,255,${0.12 + r() * 0.2})`; y.beginPath(); y.ellipse(cx + u, cy + u * tilt + Math.sin(k) * 4, 5 + r() * 11, 2 + r() * 5, tilt, 0, 7); y.fill() } }
  const soft = document.createElement('canvas'); soft.width = 1024; soft.height = 512; const q = soft.getContext('2d')!; q.filter = 'blur(3px)'; q.drawImage(d, 0, 0)
  const t = [c, soft].map((k) => { const v = new THREE.CanvasTexture(k); v.colorSpace = THREE.SRGBColorSpace; v.anisotropy = 4; v.wrapS = THREE.RepeatWrapping; return v })
  return t
}

export function buildSpace() {
  const root = new THREE.Group(), [land, cloud] = earthMaps(), earth = new THREE.Group()
  const ball = new THREE.Mesh(new THREE.SphereGeometry(100, 72, 48), new THREE.MeshLambertMaterial({ map: land }))
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(101, 60, 40), new THREE.MeshLambertMaterial({ map: cloud, transparent: true, depthWrite: false }))
  const air = new THREE.Mesh(new THREE.SphereGeometry(107, 60, 40), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 n; varying vec3 v; void main(){ vec4 p = modelViewMatrix * vec4(position,1.); n = normalize(normalMatrix * normal); v = normalize(p.xyz); gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying vec3 n; varying vec3 v; void main(){ float f = pow(clamp(dot(n, v) * 2.4, 0., 1.), 2.2); gl_FragColor = vec4(.3,.62,1., f * .85); }' }))
  // Turn the globe so the city faces +z.
  earth.rotation.y = -Math.PI / 2 - (CITY_LON * Math.PI) / 180
  const lat = (CITY_LAT * Math.PI) / 180, lon = (CITY_LON * Math.PI) / 180
  const spot = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon))
  const pin = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 10), new THREE.MeshBasicMaterial({ color: '#7fd0ff' })); pin.position.copy(spot).multiplyScalar(100.6)
  const halo = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.9, 32), new THREE.MeshBasicMaterial({ color: '#7fd0ff', transparent: true, side: THREE.DoubleSide, depthWrite: false })); halo.position.copy(spot).multiplyScalar(101.4); halo.lookAt(spot.clone().multiplyScalar(300))
  earth.add(ball, pin, halo); root.add(earth, clouds, air)
  const r = rng(2), stars = new Float32Array(2400 * 3)
  for (let i = 0; i < 2400; i++) { const v = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(3000); stars.set(v.toArray(), i * 3) }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(stars, 3)); root.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: '#dfe9ff', size: 1.6, sizeAttenuation: false })))
  const fleet = buildFleet(); root.add(fleet.root)
  return { root, tick(t: number) { clouds.rotation.y = t * 0.006; halo.scale.setScalar(1 + (t % 2) * 0.9); (halo.material as THREE.MeshBasicMaterial).opacity = 1 - (t % 2) / 2; fleet.tick(t) } }
}
