// Police drones of Venus City. Most patrol above the main roads; when the owner closes a road, some hover over it with their lights flashing.
import * as THREE from 'three'
import type { Car } from '../city/traffic'
import type { Pt } from '../city/types'
import { painted, textTexture } from './geometry'
import { light, paint } from './materials'

export const PATROLS = 8, HEIGHT = 15
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z)
/** Height of drone i, always above the traffic lights. */
export const droneHeight = (i: number, t: number) => HEIGHT + (i % 3) * 3 + Math.sin(t * 0.9 + i * 1.7) * 0.5

export function buildDrones() {
  const root = new THREE.Group(), n = PATROLS, arms = [[1.15, 1.15], [-1.15, 1.15], [1.15, -1.15], [-1.15, -1.15]]
  const body = painted([[at(new THREE.BoxGeometry(1, 0.42, 1.9), 0, 0, 0), '#f3f6f9'], [at(new THREE.BoxGeometry(1.03, 0.16, 1.93), 0, -0.05, 0), '#12367a'], [at(new THREE.BoxGeometry(0.7, 0.24, 0.6), 0, 0.28, 0.35), '#16202c'], [at(new THREE.BoxGeometry(0.72, 0.1, 0.16), 0, 0.28, -0.42), '#2a3440'],
    ...arms.flatMap(([x, z]): [THREE.BufferGeometry, string][] => { const arm = new THREE.BoxGeometry(0.13, 0.1, 1.5); arm.rotateY(Math.atan2(x, z)); return [[at(arm, x * 0.62, 0.08, z * 0.62), '#39434e'], [at(new THREE.CylinderGeometry(0.12, 0.14, 0.26, 8), x, 0.16, z), '#1b232c'], [at(new THREE.TorusGeometry(0.62, 0.04, 5, 18).rotateX(Math.PI / 2), x, 0.22, z), '#39434e']] }),
    [at(new THREE.SphereGeometry(0.2, 10, 8), 0, -0.3, 0.62), '#0b1016'], [at(new THREE.BoxGeometry(0.07, 0.4, 1.3), 0.45, -0.42, 0), '#39434e'], [at(new THREE.BoxGeometry(0.07, 0.4, 1.3), -0.45, -0.42, 0), '#39434e']])
  const rotor = painted(arms.map(([x, z]): [THREE.BufferGeometry, string] => [at(new THREE.CircleGeometry(0.58, 14).rotateX(-Math.PI / 2), x, 0.3, z), '#dfe8f0'])), lamp = (x: number) => painted([[at(new THREE.BoxGeometry(0.3, 0.15, 0.2), x, 0.42, -0.42), '#ffffff'], [at(new THREE.SphereGeometry(0.09, 6, 5), x * 2.2, -0.12, 0.8), '#ffffff']])
  const glowing = (o = 1) => new THREE.MeshBasicMaterial({ transparent: o < 1, opacity: o, depthWrite: o === 1 }), blur = glowing(0.22); blur.side = THREE.DoubleSide
  const cone = new THREE.ConeGeometry(3.6, HEIGHT, 20, 1, true); cone.translate(0, -HEIGHT / 2 - 0.4, 0.6); const beam = new THREE.MeshBasicMaterial({ color: '#cfe4ff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })
  const word = new THREE.PlaneGeometry(1.3, 0.24), left = word.clone().rotateY(-Math.PI / 2).translate(-0.53, 0.03, 0), right = word.clone().rotateY(Math.PI / 2).translate(0.53, 0.03, 0), ink = new THREE.MeshBasicMaterial({ map: textTexture('POLICE', { w: 256, h: 48, bg: '#12367a' }) })
  const make = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.InstancedMesh(g, m, n); o.frustumCulled = false; if (m !== paint) o.userData.noShadow = true; root.add(o); return o }
  const red = make(lamp(-0.24), glowing()), blue = make(lamp(0.24), glowing()), rest = [make(body, paint), make(rotor, blur), make(left, ink), make(right, ink)], shine = make(cone, beam), all = [red, blue, ...rest, shine]
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p = new THREE.Vector3(), s = new THREE.Vector3(1.25, 1.25, 1.25), c = new THREE.Color(), RED = new THREE.Color('#ff2a22'), BLUE = new THREE.Color('#2f6bff'); let t = 0
  return {
    root,
    /** "cars" are the patrol routes; "posts" are closed roads to watch. */
    tick(dt: number, cars: Car[], posts: Pt[]) {
      t += dt; const night = 1 - light.day.value; beam.opacity = 0.09 * Math.max(0, night - 0.2); shine.visible = beam.opacity > 0.001
      for (let i = 0; i < n; i++) {
        const post = posts.length && i < Math.min(4, posts.length * 2) ? posts[i % posts.length] : null, car = cars[i % Math.max(1, cars.length)]; if (!post && !car) { root.visible = false; return }
        if (post) { const a = t * 0.35 + i * Math.PI; p.set(post[0] + Math.cos(a) * 5, droneHeight(i, t) - 4, post[1] + Math.sin(a) * 5); e.set(0.06, -a, 0.1) } else { p.set(car.x, droneHeight(i, t), car.z); e.set(0.03 * car.v, car.a, -Math.max(-0.3, Math.min(0.3, car.off * 0.5))) }
        m.compose(p, q.setFromEuler(e), s); for (const o of all) o.setMatrixAt(i, m)
        // A calm blink on patrol, about one flash a second in total; a quicker one at a closed road, still under three a second.
        const beat = (t * (post ? 2.2 : 0.9) + i * 0.37) % 1; red.setColorAt(i, c.copy(RED).multiplyScalar(beat < 0.4 ? 1.6 : 0.18)); blue.setColorAt(i, c.copy(BLUE).multiplyScalar(beat > 0.5 && beat < 0.9 ? 1.6 : 0.18))
      }
      root.visible = true; for (const o of all) o.instanceMatrix.needsUpdate = true; red.instanceColor!.needsUpdate = blue.instanceColor!.needsUpdate = true
    },
    dispose() { for (const o of all) { o.geometry.dispose(); o.dispose() } ink.map?.dispose(); ink.dispose() },
  }
}
