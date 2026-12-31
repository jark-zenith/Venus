import * as THREE from 'three'

// New Year fireworks, "2027" written in the sky, and confetti. The graphics card moves every spark, so the page does almost no work per frame.
const FONT: Record<string, string[]> = { 2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'], 0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], 7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'] }
/** Points that draw a number, about 1 unit from the centre to each side. */
export function dots(text: string): [number, number][] {
  const w = text.length * 6 - 1, out: [number, number][] = []
  ;[...text].forEach((c, i) => FONT[c].forEach((row, y) => [...row].forEach((on, x) => { if (on === '1') for (const [a, b] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]) out.push([((i * 6 + x + a + 0.25) / w) * 2 - 1, ((3.5 - y - b - 0.25) / w) * 2]) })))
  return out
}
const COLOURS = ['#ffc478', '#8fc3f7', '#ff8a64', '#c3a4ff', '#8ff0d8', '#fff0d6', '#ff7fae'].map((c) => new THREE.Color(c))
const pick = () => COLOURS[Math.floor(Math.random() * COLOURS.length)]
const TRAIL = 5

const sparkMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { t: { value: 99 }, life: { value: 3 }, reach: { value: 100 }, fall: { value: 7 }, one: { value: new THREE.Color() }, two: { value: new THREE.Color() } },
  vertexShader: `attribute vec2 info; uniform float t, life, reach, fall; varying float glow; varying float mixer;
    void main() { float s = max(0., t - info.x * .07); vec3 p = position * reach * (1. - exp(-2.4 * s)); p.y -= fall * s * s;
      vec4 m = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * m; mixer = info.y;
      glow = (1. - smoothstep(life * .45, life, t)) * (1. - info.x / ${TRAIL}.) * smoothstep(0., .08, t); gl_PointSize = clamp(5200. / -m.z, 2., 11.) * (1. - info.x * .12); }`,
  fragmentShader: `uniform vec3 one, two; varying float glow; varying float mixer; void main() { float d = length(gl_PointCoord - .5) * 2.; if (d > 1. || glow < .01) discard; gl_FragColor = vec4(mix(one, two, step(.72, mixer)), (1. - d * d) * glow);
    #include <colorspace_fragment>
  }`,
})
function sparks(at: THREE.Vector3[], trail: number) {
  const p: number[] = [], info: number[] = []; for (const v of at) { const c = Math.random(); for (let i = 0; i < trail; i++) { p.push(v.x, v.y, v.z); info.push(i, c) } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('info', new THREE.Float32BufferAttribute(info, 2)); return g
}
const ball = (n: number, ring: boolean) => Array.from({ length: n }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996; return ring ? new THREE.Vector3(Math.cos((i / n) * 6.2832), Math.sin((i / n) * 6.2832) * 0.35, Math.sin((i / n) * 6.2832)) : new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a)).multiplyScalar(0.75 + Math.random() * 0.25) })

/** Follows the player, always keeping its distance. With reduced motion only a still "2027" is shown. */
export function buildParty(calm: boolean, low: boolean) {
  const root = new THREE.Group(), shapes = calm ? [] : [sparks(ball(low ? 60 : 130, false), TRAIL), sparks(ball(low ? 40 : 70, true), TRAIL)]
  const make = (g: THREE.BufferGeometry) => { const o = new THREE.Points(g, sparkMaterial()); o.frustumCulled = false; o.visible = false; o.renderOrder = 6; root.add(o); return o }
  const shells = shapes.length ? Array.from({ length: low ? 4 : 7 }, (_, i) => make(shapes[i % 3 === 2 ? 1 : 0])) : []
  const year = make(sparks(dots('2027').map(([x, y]) => new THREE.Vector3(x, y, 0)), 1))
  const N = low ? 90 : 220, bits = new Float32Array(N * 3), tint = new Float32Array(N * 3); for (let i = 0; i < N; i++) { bits.set([Math.random(), Math.random(), Math.random()], i * 3); pick().toArray(tint, i * 3) }
  const paper = new THREE.BufferGeometry(); paper.setAttribute('position', new THREE.BufferAttribute(bits, 3)); paper.setAttribute('tint', new THREE.BufferAttribute(tint, 3))
  // Each piece drifts down inside a box around the player and comes back in at the top.
  const confetti = new THREE.Points(paper, new THREE.ShaderMaterial({ uniforms: { t: { value: 0 }, me: { value: new THREE.Vector3() } }, transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 tint; uniform float t; uniform vec3 me; varying vec3 c; varying float turn; varying float a;
      void main() { vec3 q = position; float k = fract(q.y - t * (.035 + q.x * .03)); vec3 w = vec3(q.x * 44. + sin(t * .7 + q.z * 40.) * 1.2, 0., q.z * 44. + cos(t * .6 + q.x * 40.) * 1.2);
        w.xz = mod(w.xz - me.xz, 44.) - 22. + me.xz; w.y = k * 18.; vec4 m = viewMatrix * vec4(w, 1.); gl_Position = projectionMatrix * m; c = tint; turn = sin(t * (2. + q.x * 3.) + q.z * 30.);
        a = smoothstep(0., .08, k) * (1. - smoothstep(.85, 1., k)) * smoothstep(1.2, 3., -m.z); gl_PointSize = clamp(110. / -m.z, 2., 16.); }`,
    fragmentShader: `varying vec3 c; varying float turn; varying float a; void main() { vec2 p = abs(gl_PointCoord - .5); if (p.x > .42 || p.y > .08 + .3 * abs(turn) || a < .02) discard; gl_FragColor = vec4(c * (.75 + .25 * turn), a);
      #include <colorspace_fragment>
    }` }))
  confetti.frustumCulled = false; confetti.renderOrder = 5; if (!calm) root.add(confetti)
  const age = new Map(shells.map((o) => [o, 99])); let wait = 0.5, write = 3, shown = 99, clock = 0, next = 0
  const place = (o: THREE.Points, me: { x: number; z: number }, angle: number, far: number, high: number) => o.position.set(me.x - Math.sin(angle) * far, high, me.z - Math.cos(angle) * far)
  const set = (o: THREE.Points, v: Record<string, unknown>) => { const u = (o.material as THREE.ShaderMaterial).uniforms; for (const k in v) u[k].value = v[k] }
  return {
    root,
    tick(dt: number, me: { x: number; z: number }, yaw: number, inside: boolean) {
      root.visible = !inside; if (inside) return
      clock += dt; set(confetti, { t: clock }); (confetti.material as THREE.ShaderMaterial).uniforms.me.value.set(me.x, 0, me.z)
      // About one burst a second, mostly in front of the player.
      wait -= dt
      if (shells.length && wait <= 0) {
        wait = 0.75 + Math.random() * 0.9; const o = shells[next++ % shells.length], far = 420 + Math.random() * 700
        place(o, me, yaw + (Math.random() - 0.5) * (Math.random() < 0.7 ? 1.3 : 6), far, far * (0.2 + Math.random() * 0.22) + 40); o.rotation.set(Math.random() - 0.5, Math.random() * 6, Math.random() - 0.5)
        set(o, { reach: 70 + Math.random() * 90, life: 2.4 + Math.random(), one: pick(), two: pick() }); age.set(o, 0)
      }
      for (const o of shells) { const t = age.get(o)! + dt; age.set(o, t); set(o, { t }); o.visible = t < 3.5 }
      write -= dt; shown += dt
      if (write <= 0) { write = calm ? 1e9 : 22; shown = 0; place(year, me, yaw, 760, 250); year.rotation.y = yaw; set(year, { reach: 230, fall: calm ? 0 : 0.5, life: calm ? 1e9 : 9, one: COLOURS[5], two: COLOURS[0] }) }
      set(year, { t: shown }); year.visible = calm ? shown < 1e6 && write > 1e6 : shown < 9
    },
    dispose() { for (const s of shapes) s.dispose(); root.traverse((o) => { if (o instanceof THREE.Points) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } }) },
  }
}
