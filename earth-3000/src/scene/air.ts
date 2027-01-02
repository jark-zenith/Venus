// The air of the city: one sky model shared by the sky, the sea, the glass and the haze, so they always agree with the real sun.
import * as THREE from 'three'

/** Shared by the sky, the sea and the windows. Updated from the real clock. */
export const light = { sun: { value: new THREE.Vector3(-0.55, 0.42, 0.5) }, day: { value: 1 }, dusk: { value: 0 }, haze: { value: new THREE.Color().setRGB(0.6, 0.67, 0.74) }, t: { value: 0 }, /** Weather: cloud cover, wet ground, strength of the wind, how far the clouds have moved, and the low sun's glow with the mist packed in (see HAZE). */ cloud: { value: 0.4 }, wet: { value: 0 }, gust: { value: 0.5 }, moved: { value: new THREE.Vector2() }, veil: { value: 0 } }

/** Light scattered by the air: blue overhead, pale near the horizon, orange around a low sun. */
export const SKY = /* glsl */ `
vec3 skyTone(vec3 n, vec3 sun, float day, float dusk) {
  float air = exp(-max(n.y, 0.) * 4.6), mu = dot(n, sun), side = .5 + .5 * dot(normalize(n.xz + 1e-4), normalize(sun.xz + 1e-4));
  vec3 c = mix(vec3(.006,.011,.03), vec3(.022,.032,.066), air);
  c = mix(c, mix(vec3(.075,.2,.5), vec3(.6,.67,.74), air) * (.92 + .16 * mu * mu), day);
  vec3 low = mix(vec3(.24,.17,.36), mix(vec3(.62,.32,.3), vec3(1.25,.52,.17), side), pow(air, .75));
  c = mix(c, low, dusk * pow(air, .55) * (.28 + .66 * side));
  float g = .8, hg = (1. - g * g) / pow(max(1. + g * g - 2. * g * mu, 1e-3), 1.5);
  return c + mix(vec3(1.,.9,.74), vec3(1.,.5,.2), dusk) * hg * .02 * max(day, dusk);
}`
/** Haze that is thicker near the ground and warmer towards a low sun. w = from the camera to the point. "glow" is the glow plus two for every step of mist, so mist needs no extra fog setting. */
export const HAZE = /* glsl */ `
float hazeAmount(vec3 w, float eye, float glow) {
  float mist = floor(glow * .5 + .0001); glow = clamp(glow - 2. * mist, 0., 1.);
  float k = .0011, t = w.y * k, od = length(w) * .0001 * (1. + .7 * glow) * (1. + mist * .7) * exp(-max(eye, 0.) * k) * (abs(t) > .001 ? (1. - exp(-t)) / t : 1.);
  return 1. - exp(-od - od * od * .7);
}
vec3 hazeTone(vec3 w, vec3 haze, float heading, float glow) {
  glow = clamp(glow - 2. * floor(glow * .5 + .0001), 0., 1.);
  float a = max(dot(normalize(w.xz + 1e-4), vec2(sin(heading), -cos(heading))), 0.);
  return haze + vec3(.55,.22,.04) * glow * pow(a, 5.);
}`

let ready = false
/**
 * Teaches every built-in material the city's haze, colour grading and two-step shadows, once, before anything is compiled.
 * Fog values are reused so no material needs its own setup: near = compass direction of the sun, far = strength of its glow.
 */
export function installAir() {
  if (ready) return; ready = true
  const S = THREE.ShaderChunk as Record<string, string>
  const swap = (name: string, from: string, to: string) => { if (!S[name].includes(from)) throw new Error(`Three.js changed: ${name}`); S[name] = S[name].replace(from, to) }
  S.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogView;\n#endif'
  S.fog_vertex = '#ifdef USE_FOG\n vFogView = mvPosition.xyz;\n#endif'
  S.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; uniform float fogNear, fogFar; varying vec3 vFogView;\n${HAZE}\n#endif`
  S.fog_fragment = '#ifdef USE_FOG\n vec3 hazeWay = (vec4(vFogView, 0.) * viewMatrix).xyz; gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeTone(hazeWay, fogColor, fogNear, fogFar), hazeAmount(hazeWay, cameraPosition.y, fogFar));\n#endif'
  // Colour grading: the usual filmic curve, then a little contrast, cooler shadows and warmer highlights.
  swap('tonemapping_pars_fragment', 'vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 CustomToneMapping( vec3 color ) {
    vec3 c = ACESFilmicToneMapping(color * 1.12); float l = dot(c, vec3(.2126,.7152,.0722));
    c = mix(vec3(l), c, 1.07); c = mix(c, c * c * (3. - 2. * c), .16); c += vec3(-.010,.002,.016) * (1. - l) * smoothstep(0., .12, l) + vec3(.018,.007,-.012) * l; return saturate(c); }`)
  // Two shadow areas, sharp near the player and wide beyond. The second light is black: it only carries the wide shadow map.
  const one = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;'
  const take = (n: number) => `getShadow( directionalShadowMap[ ${n} ], directionalLightShadows[ ${n} ].shadowMapSize, directionalLightShadows[ ${n} ].shadowIntensity, directionalLightShadows[ ${n} ].shadowBias, directionalLightShadows[ ${n} ].shadowRadius, vDirectionalShadowCoord[ ${n} ] )`
  swap('lights_fragment_begin', one, `
    #if NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 0
      if ( directLight.visible && receiveShadow ) { vec2 cs = abs( vDirectionalShadowCoord[ 0 ].xy / vDirectionalShadowCoord[ 0 ].w - .5 ); float edge = smoothstep( .4, .48, max( cs.x, cs.y ) ); directLight.color *= mix( ${take(0)}, ${take(1)}, edge ); }
    #elif NUM_DIR_LIGHT_SHADOWS != 2
      ${one}
    #endif`)
}
