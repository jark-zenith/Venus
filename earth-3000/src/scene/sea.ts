// The sea: Gerstner waves on a surface that follows the camera, shallow and foamy at the beach, mirroring the real sky.
import * as THREE from 'three'
import { inland } from '../city/island'
import type { Pt } from '../city/types'
import { HAZE, light, SKY, SUNLIT } from './materials'

/** Direction, height in metres and length in metres. Speed follows from the length, as it does for real deep water. */
export const WAVES = [[0.82, 0.57, 0.34, 64], [0.35, 0.94, 0.2, 39], [0.98, -0.2, 0.12, 23], [-0.4, 0.92, 0.06, 12]] as const
export const STEEP = 0.7
const LEVEL = -2.2, SPAN = 8000, CELLS = 192, REACH = 400
/** Metres to the beach, stored as a small picture: 0 far out at sea, 1 well inland, about a half at the waterline. */
export function shoreMap(coast: Pt[], n = CELLS): Uint8Array {
  const px = new Uint8Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) px[j * n + i] = 255 * Math.max(0, Math.min(1, 0.5 + inland(((i + 0.5) / n - 0.5) * 2 * SPAN, ((j + 0.5) / n - 0.5) * 2 * SPAN, coast) / (2 * REACH)))
  return px
}
/** Fine near the middle and coarse far away. */
export function seaGeometry(rings: number, sides: number): THREE.BufferGeometry {
  const pos = [0, 0, 0], idx: number[] = [], grow = Math.log(17000 / 3) / (rings - 1)
  for (let i = 0; i < rings; i++) { const r = 3 * Math.exp(grow * i); for (let j = 0; j < sides; j++) { const a = (j / sides) * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r) } }
  for (let j = 0; j < sides; j++) { const k = (j + 1) % sides; idx.push(0, 1 + k, 1 + j); for (let i = 0; i < rings - 1; i++) { const a = 1 + i * sides + j, b = 1 + i * sides + k, c = a + sides, d = b + sides; idx.push(a, b, c, b, d, c) } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g
}
const each = (f: (x: number, z: number, h: number, l: number) => string) => WAVES.map(([x, z, h, l]) => f(x, z, h, l)).join('\n')
const F = (n: number) => n.toFixed(5), K = (l: number) => (2 * Math.PI) / l
const phase = (x: number, z: number, l: number) => `(dot(vec2(${F(x)},${F(z)}), b) * ${F(K(l))} - t * ${F(Math.sqrt(9.81 * K(l)))})`

export function buildSea(coast: Pt[], [rings, sides]: [number, number]) {
  const map = new THREE.DataTexture(shoreMap(coast), CELLS, CELLS, THREE.RedFormat); map.minFilter = map.magFilter = THREE.LinearFilter; map.unpackAlignment = 1; map.needsUpdate = true
  const m = new THREE.ShaderMaterial({
    uniforms: { ...SUNLIT, t: light.t, haze: light.haze, veil: light.veil, shore: { value: map } },
    vertexShader: `uniform float t; uniform sampler2D shore; varying vec3 w; varying vec2 b; varying float calm;
      void main(){ vec3 p = (modelMatrix * vec4(position, 1.)).xyz; b = p.xz; float land = (texture2D(shore, b / ${F(2 * SPAN)} + .5).r - .5) * ${F(2 * REACH)};
        calm = mix(.22, 1., smoothstep(0., 170., -land)) / (1. + distance(p, cameraPosition) * .0009);
        ${each((x, z, h, l) => `{ float a = ${phase(x, z, l)}; p.xz += vec2(${F(x)},${F(z)}) * cos(a) * ${F(STEEP * h)} * calm; p.y += sin(a) * ${F(h)} * calm; }`)}
        if (land > 70.) p.y -= 40.; // tucked under the island
        w = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform vec3 sun, haze; uniform float day, dusk, t, veil; uniform sampler2D shore, grain; varying vec3 w; varying vec2 b; varying float calm;\n${SKY}\n${HAZE}
      void main(){ vec3 way = w - cameraPosition; float d = length(way); vec3 v = -way / d; float foot = d * .0016 / max(v.y, .03);
        float out_ = -(texture2D(shore, b / ${F(2 * SPAN)} + .5).r - .5) * ${F(2 * REACH)}, crest = 0.; vec2 s = vec2(0.);
        ${each((x, z, h, l) => `{ float a = ${phase(x, z, l)}, k = clamp(1.4 - foot * ${F(5 / l)}, 0., 1.) * calm; s += vec2(${F(x)},${F(z)}) * cos(a) * ${F(h * K(l))} * k; crest += sin(a) * ${F(STEEP * h * K(l))} * k; }`)}
        vec4 g1 = texture2D(grain, b * .021 + t * vec2(.011,.006)), g2 = texture2D(grain, b * .057 - t * vec2(.013,-.009)); float close = 1. / (1. + d * .004);
        vec3 n = normalize(vec3(-s.x, 1. - crest, -s.y) + vec3(g1.r + g2.r - 1., 0., g1.g + g2.g - 1.) * .32 * close);
        float f = .02 + .98 * pow(1. - max(dot(n, v), 0.), 5.); f *= mix(1., .62, smoothstep(300., 4000., d));
        vec3 m = reflect(-v, n), sea = mix(vec3(.05,.33,.34), vec3(.008,.075,.13), smoothstep(0., 230., out_)); sea = mix(vec3(.42,.38,.27), sea, smoothstep(-6., 34., out_)); sea += vec3(.02,.12,.1) * clamp(crest * 6., 0., 1.);
        vec3 c = mix(sea * mix(.06, 1., day) * mix(vec3(1.), vec3(1.1,.8,.75), dusk), skyTone(vec3(m.x, abs(m.y), m.z), sun, day, dusk), f);
        vec3 lamp = sun.y > -.04 ? sun : normalize(vec3(.35,.5,-.6)), h = normalize(v + lamp); c += mix(vec3(.3,.36,.5), mix(vec3(1.,.88,.7), vec3(1.,.5,.2), dusk), max(day, dusk)) * pow(max(dot(n, h), 0.), 260.) * 2.2;
        // Lines of foam roll up the beach; the steepest crests break into white.
        float swash = sin(out_ * .13 + t * .8 + g1.b * 5.), foam = smoothstep(.35, .95, swash) * (1. - smoothstep(18., 95., out_)) * smoothstep(.3, .62, g2.b) + (1. - smoothstep(0., 9., out_)) * .7 + smoothstep(.05, .08, crest) * smoothstep(.45, .7, g2.b) * .6;
        c = mix(c, vec3(.92,.95,.96) * mix(.09, 1., max(day, dusk * .7)), clamp(foam, 0., 1.) * .85 * (1. - smoothstep(900., 3200., d)));
        float a = atan(sun.x, -sun.z); gl_FragColor = vec4(mix(c, hazeTone(way, haze, a, veil), hazeAmount(way, cameraPosition.y, veil)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const o = new THREE.Mesh(seaGeometry(rings, sides), m); o.renderOrder = -30; o.frustumCulled = false; o.position.y = LEVEL
  /** Moves in whole steps so the waves never slide with the camera. */
  return { mesh: o, follow(x: number, z: number) { o.position.set(Math.round(x / 8) * 8, LEVEL, Math.round(z / 8) * 8) } }
}
