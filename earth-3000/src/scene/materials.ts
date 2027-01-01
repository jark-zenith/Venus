import * as THREE from 'three'
import { HAZE, installAir, light, SKY } from './air'
import { grain } from './grain'
import { FAIR, type Sky } from '../city/weather'
export { light }

installAir()
const DAY = new THREE.Color().setRGB(0.6, 0.67, 0.74), DUSK = new THREE.Color().setRGB(0.6, 0.36, 0.27), NIGHT = new THREE.Color().setRGB(0.02, 0.029, 0.06)
const GREY = new THREE.Color()
export function setLight(l: { sun: [number, number, number]; day: number; dusk: number }, s: Sky = FAIR) { light.sun.value.set(...l.sun); light.day.value = l.day; light.dusk.value = l.dusk; light.haze.value.copy(NIGHT).lerp(DAY, l.day).lerp(DUSK, l.dusk * 0.6 * (1 - 0.6 * s.cloud)); const dull = Math.max(0, s.cloud - 0.5) * 1.5 + s.rain * 0.2; light.haze.value.lerp(GREY.setRGB(0.03 + 0.46 * l.day, 0.035 + 0.49 * l.day, 0.05 + 0.51 * l.day), Math.min(0.9, dull)); light.cloud.value = s.cloud; light.wet.value = s.wet; light.gust.value = Math.min(1.6, Math.hypot(s.x, s.z) / 5); light.veil.value = Math.min(0.99, l.dusk * (1 - 0.6 * s.cloud)) + 2 * Math.round(Math.min(1, s.mist + s.rain * 0.45) * 12); lampGlow.opacity = 0.55 * (1 - l.day); lampGlow.visible = l.day < 0.97 }
/** Pools of light under the street lamps. */
export const lampGlow = new THREE.MeshBasicMaterial({ color: '#ffcf85', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -30 })

/** Adds to a built-in shader. Each one gets its own key, because Three.js would otherwise share one program between them. */
export function extend<M extends THREE.Material>(m: M, key: string, edit: (s: { uniforms: Record<string, any>; vertexShader: string; fragmentShader: string }) => void): M { m.onBeforeCompile = edit as any; m.customProgramCacheKey = () => key; return m }
const SUNLIT = { sun: light.sun, day: light.day, dusk: light.dusk, cloud: light.cloud, wet: light.wet, gust: light.gust, grain }
const put = (s: string, at: string, code: string) => { if (!s.includes(at)) throw new Error(`Shader part missing: ${at}`); return s.replace(at, `${at}\n${code}`) }

/** Painted walls with windows drawn in the shader, so thousands of buildings need no textures. Glass mirrors the real sky, more at a shallow angle. */
export const facade = extend(new THREE.MeshLambertMaterial({ vertexColors: true }), 'facade', (s) => {
  Object.assign(s.uniforms, SUNLIT)
  s.vertexShader = put(put(s.vertexShader, '#include <common>', 'attribute vec3 aFac; varying vec2 vWall; flat varying float vSeed; varying vec3 vAt, vOut;'), '#include <begin_vertex>', 'vWall = aFac.xy; vSeed = aFac.z; vAt = (modelMatrix * vec4(position, 1.)).xyz; vOut = mat3(modelMatrix) * normal;')
  s.fragmentShader = put(s.fragmentShader, '#include <common>', `uniform vec3 sun; uniform float day, dusk; uniform sampler2D grain; varying vec2 vWall; flat varying float vSeed; varying vec3 vAt, vOut;\n${SKY}
    float vh(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }`)
  s.fragmentShader = put(s.fragmentShader, '#include <color_fragment>', `
      vec3 litWindow = vec3(0.); float pane = 0., curtain = 0., dim = 1.; vec2 tilt = vec2(0.);
      if (vSeed >= 0.) {
        vec3 vFac = vec3(vWall, vSeed);
        float style = fract(vFac.z * 7.31);
        vec2 size = vec2(mix(2.6, 4.2, fract(vFac.z * 3.7)), 3.5);
        vec2 g = vFac.xy / size, f = fract(g), id = floor(g);
        float shop = step(id.y, 0.5); curtain = step(style, .2);
        vec2 lo = style > .62 ? vec2(.03, .3) : vec2(.2, .28); if (style < .2) lo = vec2(.045, .06);
        lo = mix(lo, vec2(.05, .06), shop);
        vec2 aa = clamp(fwidth(g), .0, .5);
        vec2 e = smoothstep(lo - aa, lo + aa, f) * (1. - smoothstep(1. - lo * .6 - aa, 1. - lo * .6 + aa, f));
        float far = smoothstep(.35, 1.1, max(fwidth(g).x, fwidth(g).y));
        float w = mix(e.x * e.y, (1. - 1.6 * lo.x) * (1. - 1.6 * lo.y), far), r = mix(vh(id + vFac.z * 91.), .5, far);
        // Weathering on the wall, a shaded reveal at the top of each window, and tinted glass that differs a little pane by pane.
        vec4 wear = texture2D(grain, vFac.xy * .035); diffuseColor.rgb *= .9 + .2 * wear.b; diffuseColor.rgb *= .93 + .07 * step(.04, f.y);
        vec3 glass = mix(vec3(.035,.07,.11), vec3(.12,.21,.28), r * .7 + .3 * clamp(vFac.y / 90., 0., 1.));
        dim = 1. - .45 * smoothstep(.72, .97, f.y) * (1. - far);
        diffuseColor.rgb = mix(diffuseColor.rgb, glass * dim, w * .94);
        litWindow = vec3(1., .74, .42) * w * mix(step(mix(.64, .86, day), r) * mix(.8, .3, day), mix(.17, .05, day), far) + vec3(1., .8, .55) * w * shop * mix(.7, .2, day) * (1. - far);
        diffuseColor.rgb *= mix(.62, 1., smoothstep(0., 6., vFac.y)); // less light reaches the foot of a wall
        pane = w; tilt = (vec2(r, vh(id.yx + vFac.z * 17.)) - .5) * .035 * (1. - far);
      }`)
  s.fragmentShader = put(s.fragmentShader, '#include <emissivemap_fragment>', 'totalEmissiveRadiance += litWindow;')
  s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      if (pane > .01) {
        vec3 way = normalize(vAt - cameraPosition), n = normalize(vOut + vec3(tilt.x, tilt.y, -tilt.x)), m = reflect(way, n);
        float edge = pow(1. - clamp(-dot(way, n), 0., 1.), 5.), f0 = mix(.1, .3, curtain), mirror = (f0 + (1. - f0) * edge) * pane * dim;
        // Low glass sees the buildings opposite, high glass sees open sky.
        float roofs = (.1 + .3 * vh(vec2(floor(atan(m.z, m.x) * 9.), 3.))) * (1. - smoothstep(40., 260., vAt.y));
        vec3 street = mix(vec3(.016,.018,.028), vec3(.2,.2,.19), day), seen = mix(street, skyTone(vec3(m.x, abs(m.y), m.z), sun, day, dusk), smoothstep(roofs - .05, roofs + .05, m.y));
        seen += mix(vec3(1.,.85,.6), vec3(1.,.48,.16), dusk) * pow(max(dot(m, sun), 0.), 500.) * 7. * max(day, dusk) * step(roofs, m.y);
        outgoingLight = mix(outgoingLight, seen, mirror) + litWindow * mirror * .6;
      }
      #include <opaque_fragment>`)
})

export const paint = new THREE.MeshLambertMaterial({ vertexColors: true })

/** Ground with grain: uneven colour, small bumps, and a sheen on worn asphalt when the light is low. */
function ground(m: THREE.MeshLambertMaterial, sheen: number, patch: number) {
  return extend(m, `ground${sheen}/${patch}`, (s) => {
    Object.assign(s.uniforms, SUNLIT)
    s.vertexShader = put(put(s.vertexShader, '#include <common>', 'varying vec3 vAt;'), '#include <begin_vertex>', 'vAt = (modelMatrix * vec4(position, 1.)).xyz;')
    s.fragmentShader = put(s.fragmentShader, '#include <common>', `uniform vec3 sun; uniform float day, dusk, wet; uniform sampler2D grain; varying vec3 vAt;\n${SKY}`)
    s.fragmentShader = put(s.fragmentShader, '#include <color_fragment>', `
      float close = 1. - smoothstep(30., 160., length(vAt - cameraPosition)); vec4 fine = texture2D(grain, vAt.xz * .23), wide = texture2D(grain, vAt.xz * .0063 + .37);
      diffuseColor.rgb *= 1. + (wide.b - .5) * ${patch.toFixed(3)} + (fine.b - .5) * .3 * close; diffuseColor.rgb *= 1. - .34 * wet;`)
    s.fragmentShader = put(s.fragmentShader, '#include <normal_fragment_maps>', 'vec2 bump = (fine.rg * 2. - 1.) * .4 * close; normal = normalize(normal + (viewMatrix * vec4(bump.x, 0., bump.y, 0.)).xyz);')
    if (sheen) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      { vec3 way = normalize(vAt - cameraPosition), m = reflect(way, normalize(vec3(bump.x * .25, 1., bump.y * .25))); float worn = mix(.5, smoothstep(.35, .8, fine.a), close);
        outgoingLight = mix(outgoingLight, skyTone(m, sun, day, dusk) * .7, min(.75, (pow(1. - max(-way.y, 0.), 5.) * worn * ${sheen.toFixed(3)}) * (1. + 1.5 * wet) + wet * .16 * pow(1. - max(-way.y, 0.), 2.))); }
      #include <opaque_fragment>`)
  })
}
/** Flat ground layers (grass, pavement, road, lines) are drawn in order without fighting over depth. */
export const layer = (n: number) => ground(new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n * 6 }), [0, 0, 0.12, 0.42, 0.2][n], [0, 0.5, 0.3, 0.22, 0][n])
export const LAYERS = [1, 2, 3, 4].map(layer)
/** The island is one sheet with triangles kilometres wide, so its depth is rough close up. It is pushed back a little to keep it under every floor, and hidden on ground floors. */
export const landMaterial = ground(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 16 }), 0, 0.55)

/** Leaves sway and let low sunlight through. Trunks hardly move because the sway grows with height. */
export const leaf = extend(new THREE.MeshLambertMaterial({ vertexColors: true }), 'leaf', (s) => {
  Object.assign(s.uniforms, SUNLIT, { t: light.t })
  s.vertexShader = put(put(s.vertexShader, '#include <common>', 'uniform float t, gust; varying vec3 vAt;'), '#include <begin_vertex>', `
    #ifdef USE_INSTANCING
      vec2 root = instanceMatrix[3].xz; float push = max(position.y - .2, 0.) * (.006 + .016 * gust); transformed.x += sin(t * 1.3 + root.x * .13 + position.y * .4) * push; transformed.z += cos(t * 1.1 + root.y * .11 + position.x * .5) * push;
      vAt = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;
    #else
      vAt = (modelMatrix * vec4(transformed, 1.)).xyz;
    #endif`)
  s.fragmentShader = put(s.fragmentShader, '#include <common>', 'uniform vec3 sun; uniform float day, dusk; varying vec3 vAt;')
  s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * vec3(1.1,1.,.35) * pow(max(dot(normalize(vAt - cameraPosition), sun), 0.), 4.) * .7 * max(day, dusk);\n#include <opaque_fragment>')
})
/** Skin: light spreads under the surface, so edges glow a soft red instead of going grey. A light stand-in for full subsurface scattering. */
export const skin = <M extends THREE.MeshLambertMaterial>(m: M) => extend(m, 'skin', (s) => {
  s.uniforms.day = light.day
  s.fragmentShader = put(s.fragmentShader, '#include <common>', 'uniform float day;').replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * vec3(.5,.13,.06) * pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.) * mix(.12, .75, day);\n#include <opaque_fragment>')
})
/** Soft dark edge where walls meet the ground. */
export const contact = new THREE.MeshBasicMaterial({ color: '#000000', vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4.5, polygonOffsetUnits: -26 })

export const sky = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, defines: { CLOUDS: 1 }, uniforms: { ...SUNLIT, haze: light.haze, t: light.t, moved: light.moved },
  vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `varying vec3 d; uniform vec3 sun, haze; uniform float day, dusk, t, cloud; uniform vec2 moved; uniform sampler2D grain;\n${SKY}
    float sh(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
    void main(){ vec3 n = normalize(d); vec3 c = skyTone(n, sun, day, dusk); float s = max(dot(n, sun), 0.);
    vec3 warm = mix(vec3(1.,.9,.72), vec3(1.,.5,.2), dusk);
    vec3 q = n * 190., cell = floor(q); float star = sh(cell); c += vec3(.85,.9,1.) * step(.9965, star) * smoothstep(.42, .1, length(fract(q) - .5)) * (1. - day) * (1. - dusk * .8) * smoothstep(.02, .2, n.y) * (.4 + .6 * sh(cell + 7.));
    float moon = dot(n, normalize(vec3(.35,.5,-.6))); c += vec3(.9,.93,1.) * (smoothstep(.99935, .9995, moon) * 1.4 + pow(max(moon, 0.), 300.) * .14) * (1. - day);
    c += warm * pow(s, 1400.) * 14. * smoothstep(-.03, 0., n.y);
    #if CLOUDS
      if (n.y > .015) { vec2 p = n.xz / (n.y + .16); vec2 g = p * .085 - moved; float a = texture2D(grain, g).b * .62 + texture2D(grain, g * 3.1 + .3 + t * .0002).b * .27 + texture2D(grain, g * 9.).b * .11;
        float thick = smoothstep(mix(.74, .3, cloud), mix(.96, .56, cloud), a) * smoothstep(0., .08, cloud) * smoothstep(.015, .14, n.y), lit = clamp(.55 + (a - texture2D(grain, g + sun.xz * .012).b) * 1.6, 0., 1.);
        vec3 body = mix(mix(vec3(.02,.026,.045), vec3(.5,.54,.6), day), mix(vec3(.05,.055,.085), vec3(1.,.98,.95), day), lit); body = mix(body, mix(vec3(.4,.22,.3), vec3(1.5,.62,.28), lit), dusk * .85); body += warm * pow(s, 24.) * (1. - thick) * .8 * max(day, dusk);
        c = mix(c, body, thick * .82); }
    #endif
    // Under full cloud the sun, moon and stars are hidden behind one grey sheet.
    float sheet = smoothstep(.62, 1., cloud) * .92 * smoothstep(-.02, .12, n.y); c = mix(c, mix(vec3(.028,.033,.046), vec3(.5,.54,.59) * (.86 + .28 * texture2D(grain, n.xz / (abs(n.y) + .3) * .05 - moved).b), day) + vec3(.16,.07,.03) * dusk, sheet);
    // Mainland ridges, far across the water to the west.
    float az = atan(n.z, n.x), r1 = texture2D(grain, vec2(az * .35, .13)).b, r2 = texture2D(grain, vec2(az * 1.3, .61)).b, ridge = (.008 + .034 * r1 + .009 * r2) * smoothstep(.2, 1.1, abs(az));
    c = mix(c, mix(haze, haze * vec3(.62,.72,.86), .55), (1. - smoothstep(ridge - .0015, ridge + .0015, n.y)) * step(0., n.y));
    c = mix(haze + vec3(.55,.22,.04) * dusk * pow(max(dot(normalize(n.xz + 1e-4), normalize(sun.xz + 1e-4)), 0.), 5.), c, smoothstep(-.012, .02, n.y));
    gl_FragColor = vec4(c, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
})
export { HAZE, SKY, SUNLIT }
