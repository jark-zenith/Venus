// Rain: streaks in a box that stays around the camera and leans with the wind.
import * as THREE from 'three'
import type { Sky } from '../city/weather'
import { light } from './materials'

export function buildRain(n: number) {
  const pos = new Float32Array(n * 6), end = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const p = [Math.random(), Math.random(), Math.random()]; pos.set([...p, ...p], i * 6); end[i * 2 + 1] = 1 }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('tip', new THREE.BufferAttribute(end, 1))
  const u = { t: light.t, day: light.day, me: { value: new THREE.Vector3() }, wind: { value: new THREE.Vector2() }, rain: { value: 0 } }, root = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false,
    vertexShader: `attribute float tip; uniform float t, rain; uniform vec3 me; uniform vec2 wind; varying float a;
      void main() { const float W = 44., H = 24.; float fall = 11. + position.x * 4., y = fract(position.y - t * fall / H) * H; vec3 v = vec3(wind.x, -fall, wind.y);
        vec3 p = vec3(position.x * W + wind.x * (H - y) / fall, 0., position.z * W + wind.y * (H - y) / fall); p.xz = mod(p.xz - me.xz, W) - W * .5 + me.xz; p.y = max(me.y - 9., 0.) + y; p -= v * tip * .045;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); a = step(fract(position.z * 91.7 + position.x * 37.3), rain) * (1. - tip * .8) * smoothstep(.6, 2.5, distance(p, me)); }`,
    fragmentShader: 'uniform float day; varying float a; void main() { if (a < .01) discard; gl_FragColor = vec4(mix(vec3(.34,.38,.46), vec3(.74,.8,.86), day), a * .42); }' }))
  root.frustumCulled = false; root.visible = false; root.renderOrder = 7
  return { root, tick(cam: THREE.Vector3, s: Sky, under: boolean) { root.visible = !under && s.rain > 0.02; u.me.value.copy(cam); u.wind.value.set(s.x, s.z); u.rain.value = Math.min(1, 0.15 + s.rain * 0.85) }, dispose() { g.dispose(); root.material.dispose() } }
}
