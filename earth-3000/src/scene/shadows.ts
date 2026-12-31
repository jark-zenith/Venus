// Sun shadows in two steps: a sharp area round the player and a wide one for the towers. See air.ts for how they are blended.
import * as THREE from 'three'
import type { Quality } from '../city/quality'

const BACK = 1500
export function buildShadows(sun: THREE.DirectionalLight, gl: THREE.WebGLRenderer, q: Quality) {
  const wide = new THREE.DirectionalLight('#000000', 1), root = new THREE.Group(), pair = [sun, wide]; root.add(wide, wide.target)
  const at = [0, 1].map(() => new THREE.Vector3(Infinity, 0, 0)), way = new THREE.Vector3(), last = [new THREE.Vector3(), new THREE.Vector3()], turn = new THREE.Quaternion(), back = new THREE.Quaternion(), m = new THREE.Matrix4(), v = new THREE.Vector3(), O = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)
  let frame = 0, on = q.shadows[0] > 0
  gl.shadowMap.enabled = on; gl.shadowMap.type = THREE.PCFShadowMap
  pair.forEach((l, i) => {
    l.castShadow = on; if (!on) return; const c = l.shadow.camera, r = q.reach[i]; c.left = c.bottom = -r; c.right = c.top = r; c.near = 10; c.far = BACK * 2.2; c.updateProjectionMatrix()
    l.shadow.mapSize.set(q.shadows[i], q.shadows[i]); l.shadow.autoUpdate = false; l.shadow.bias = i ? -0.0009 : -0.0003; l.shadow.normalBias = i ? 0.7 : 0.05; l.shadow.radius = i ? 1.6 : 2.2
  })
  wide.visible = on
  return {
    root, get on() { return on },
    /** Marks what throws and catches shadows. Flat ground only catches; glowing and see-through things do neither. */
    mark(o: THREE.Object3D) { if (on) o.traverse((n) => { if (!(n instanceof THREE.Mesh) || n.userData.noShadow) return; const f = n.material as THREE.Material; if (f instanceof THREE.MeshBasicMaterial || f instanceof THREE.ShaderMaterial || f.transparent) return; n.receiveShadow = true; n.castShadow = f.depthWrite && !n.userData.flat }) },
    off() { if (!on) return; on = false; for (const l of pair) { l.castShadow = false; l.shadow.dispose() } wide.visible = false; gl.shadowMap.enabled = false },
    /** Follows the player in whole shadow pixels, which stops edges from shimmering. Redraws only when something changed. */
    follow(x: number, y: number, z: number, dir: THREE.Vector3) {
      if (!on) return; way.copy(dir).normalize(); frame++
      pair.forEach((l, i) => {
        const r = q.reach[i], turned = last[i].dot(way) < 0.99999, far = Math.hypot(x - at[i].x, z - at[i].z)
        // Near: every second frame, for people and cars. Wide: after walking a while or when the sun has moved.
        if (i ? !(turned || !(far < r * 0.12)) : frame % 2 && !turned && far < 4) return
        last[i].copy(way); at[i].set(x, y, z); turn.setFromRotationMatrix(m.lookAt(way, O, UP)); back.copy(turn).invert()
        const px = (2 * r) / q.shadows[i]; v.set(x, y, z).applyQuaternion(back); v.x = Math.round(v.x / px) * px; v.y = Math.round(v.y / px) * px; v.applyQuaternion(turn)
        l.target.position.copy(v); l.position.copy(v).addScaledVector(way, BACK); l.target.updateMatrixWorld(); l.updateMatrixWorld(); l.shadow.needsUpdate = true
      })
    },
  }
}
