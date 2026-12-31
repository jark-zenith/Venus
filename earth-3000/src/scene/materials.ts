import * as THREE from 'three'

/** Shared by the sky, the sea and the windows. Updated from the real clock. */
export const light = { sun: { value: new THREE.Vector3(-0.55, 0.42, 0.5) }, day: { value: 1 }, dusk: { value: 0 }, haze: { value: new THREE.Color().setRGB(0.7, 0.67, 0.64) } }
const DAY = new THREE.Color().setRGB(0.7, 0.67, 0.64), DUSK = new THREE.Color().setRGB(0.62, 0.33, 0.2), NIGHT = new THREE.Color().setRGB(0.012, 0.02, 0.045)
export function setLight(l: { sun: [number, number, number]; day: number; dusk: number }) { light.sun.value.set(...l.sun); light.day.value = l.day; light.dusk.value = l.dusk; light.haze.value.copy(NIGHT).lerp(DAY, l.day).lerp(DUSK, l.dusk * 0.6); lampGlow.opacity = 0.55 * (1 - l.day); lampGlow.visible = l.day < 0.97 }
/** Pools of light under the street lamps. */
export const lampGlow = new THREE.MeshBasicMaterial({ color: '#ffcf85', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -30 })

/** Painted walls with windows drawn in the shader, so thousands of buildings need no textures. */
export const facade = new THREE.MeshLambertMaterial({ vertexColors: true })
facade.onBeforeCompile = (s) => {
  s.uniforms.uDay = light.day
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aFac; varying vec2 vWall; flat varying float vSeed;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = aFac.xy; vSeed = aFac.z;')
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uDay; varying vec2 vWall; flat varying float vSeed;\nfloat vh(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }')
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 litWindow = vec3(0.);
      if (vSeed >= 0.) {
        vec3 vFac = vec3(vWall, vSeed);
        float style = fract(vFac.z * 7.31);
        vec2 size = vec2(mix(2.6, 4.2, fract(vFac.z * 3.7)), 3.5);
        vec2 g = vFac.xy / size, f = fract(g), id = floor(g);
        float shop = step(id.y, 0.5);
        vec2 lo = style > .62 ? vec2(.03, .3) : vec2(.2, .28); if (style < .2) lo = vec2(.06, .08);
        lo = mix(lo, vec2(.05, .06), shop);
        vec2 aa = clamp(fwidth(g), .0, .5);
        vec2 e = smoothstep(lo - aa, lo + aa, f) * (1. - smoothstep(1. - lo * .6 - aa, 1. - lo * .6 + aa, f));
        float far = smoothstep(.35, 1.1, max(fwidth(g).x, fwidth(g).y));
        float w = mix(e.x * e.y, (1. - 1.6 * lo.x) * (1. - 1.6 * lo.y), far);
        float r = mix(vh(id + vFac.z * 91.), .5, far);
        vec3 glass = mix(vec3(.05,.1,.16), vec3(.24,.4,.52), r * .7 + .3 * clamp(vFac.y / 90., 0., 1.));
        diffuseColor.rgb *= .93 + .07 * step(.04, f.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, glass, w * .92);
        litWindow = vec3(1., .74, .42) * w * mix(step(mix(.64, .8, uDay), r) * mix(.8, .5, uDay), mix(.17, .1, uDay), far) + vec3(1., .8, .55) * w * shop * mix(.7, .28, uDay) * (1. - far);
        diffuseColor.rgb *= mix(.72, 1., smoothstep(0., 5., vFac.y));
      }`)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += litWindow;')
}

export const paint = new THREE.MeshLambertMaterial({ vertexColors: true })
/** Flat ground layers (grass, pavement, road, lines) are drawn in order without fighting over depth. */
export const layer = (n: number) => new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n * 6 })
export const LAYERS = [1, 2, 3, 4].map(layer)

export const sea = new THREE.ShaderMaterial({
  uniforms: { t: { value: 0 }, fogColor: light.haze, sun: light.sun, day: light.day, dusk: light.dusk },
  vertexShader: 'varying vec3 w; void main(){ w = (modelMatrix * vec4(position,1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w,1.); }',
  fragmentShader: `varying vec3 w; uniform float t, day, dusk; uniform vec3 fogColor, sun;
    void main(){ vec3 v = normalize(cameraPosition - w); float d = length(cameraPosition - w);
      float a = 1. / (1. + d * .0016);
      vec3 n = normalize(vec3((sin(w.x*.05+t)+sin(w.z*.083-t*1.3)+sin((w.x+w.z)*.021+t*.6))*.05*a, 1., (cos(w.z*.06+t*.8)+sin(w.x*.071+t))*.05*a));
      float f = pow(1. - max(dot(n, v), 0.), 4.);
      vec3 c = mix(vec3(.015,.16,.27), mix(vec3(.62,.72,.8), vec3(.9,.45,.25), dusk * .7), f * .75) * mix(.07, 1., day);
      vec3 h = normalize(v + (sun.y > -.08 ? sun : normalize(vec3(.35,.5,-.6)))); c += mix(vec3(.35,.42,.55), vec3(1.,.8,.55), max(day, dusk)) * pow(max(dot(n,h),0.), 180.) * .7;
      gl_FragColor = vec4(mix(c, fogColor, smoothstep(3500., 13000., d)), 1.);
      #include <colorspace_fragment>
    }`,
})
export const sky = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, uniforms: { sun: light.sun, day: light.day, dusk: light.dusk, haze: light.haze },
  vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `varying vec3 d; uniform vec3 sun, haze; uniform float day, dusk;
    float sh(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
    void main(){ vec3 n = normalize(d); float h = max(n.y, 0.);
    vec3 c = mix(vec3(.7,.67,.64), vec3(.34,.55,.78), smoothstep(.01, .26, h)); c = mix(c, vec3(.09,.24,.5), smoothstep(.2, 1., h));
    vec3 night = mix(vec3(.012,.02,.045), vec3(.003,.007,.022), smoothstep(0., .5, h)); c = mix(night, c, day);
    float s = max(dot(n, sun), 0.), side = max(dot(normalize(n.xz + 1e-5), normalize(sun.xz + 1e-5)), 0.);
    c = mix(c, mix(vec3(.95,.38,.14), vec3(.3,.2,.4), smoothstep(0., .4, h)), dusk * (1. - smoothstep(.0, .55, h)) * (.35 + .6 * side)); c = mix(haze, c, smoothstep(-.01, .05, n.y));
    c += vec3(1.,.72,.4) * (pow(s, 8.) * .22 * max(day, dusk) + pow(s, 900.) * 3. * smoothstep(-.03, .0, n.y));
    vec3 q = n * 190., cell = floor(q); float star = sh(cell); c += vec3(.85,.9,1.) * step(.9965, star) * smoothstep(.42, .1, length(fract(q) - .5)) * (1. - day) * smoothstep(.02, .2, n.y) * (.4 + .6 * sh(cell + 7.));
    float moon = dot(n, normalize(vec3(.35,.5,-.6))); c += vec3(.9,.93,1.) * (smoothstep(.99935, .9995, moon) + pow(max(moon, 0.), 300.) * .12) * (1. - day);
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }`,
})
