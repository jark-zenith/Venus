import * as THREE from 'three'

/** Painted walls with windows drawn in the shader, so thousands of buildings need no textures. */
export const facade = new THREE.MeshLambertMaterial({ vertexColors: true })
facade.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aFac; varying vec2 vWall; flat varying float vSeed;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = aFac.xy; vSeed = aFac.z;')
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vWall; flat varying float vSeed;\nfloat vh(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }')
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
        litWindow = vec3(1., .74, .42) * w * mix(step(.8, r) * .5, .1, far) + vec3(1., .8, .55) * w * shop * .28 * (1. - far);
        diffuseColor.rgb *= mix(.72, 1., smoothstep(0., 5., vFac.y));
      }`)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += litWindow;')
}

export const paint = new THREE.MeshLambertMaterial({ vertexColors: true })
/** Flat ground layers (grass, pavement, road, lines) are drawn in order without fighting over depth. */
export const layer = (n: number) => new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n * 6 })
export const LAYERS = [1, 2, 3, 4].map(layer)

export const sea = new THREE.ShaderMaterial({
  uniforms: { t: { value: 0 }, fogColor: { value: new THREE.Color().setRGB(0.7, 0.67, 0.64) } },
  vertexShader: 'varying vec3 w; void main(){ w = (modelMatrix * vec4(position,1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w,1.); }',
  fragmentShader: `varying vec3 w; uniform float t; uniform vec3 fogColor;
    void main(){ vec3 v = normalize(cameraPosition - w); float d = length(cameraPosition - w);
      float a = 1. / (1. + d * .0016);
      vec3 n = normalize(vec3((sin(w.x*.05+t)+sin(w.z*.083-t*1.3)+sin((w.x+w.z)*.021+t*.6))*.05*a, 1., (cos(w.z*.06+t*.8)+sin(w.x*.071+t))*.05*a));
      float f = pow(1. - max(dot(n, v), 0.), 4.);
      vec3 c = mix(vec3(.015,.16,.27), vec3(.62,.72,.8), f * .75);
      vec3 h = normalize(v + normalize(vec3(-.55,.42,.5))); c += vec3(1.,.8,.55) * pow(max(dot(n,h),0.), 180.) * .7;
      gl_FragColor = vec4(mix(c, fogColor, smoothstep(3500., 13000., d)), 1.);
      #include <colorspace_fragment>
    }`,
})
export const sky = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `varying vec3 d; void main(){ vec3 n = normalize(d); float h = max(n.y, 0.);
    vec3 c = mix(vec3(.7,.67,.64), vec3(.34,.55,.78), smoothstep(.01, .26, h)); c = mix(c, vec3(.09,.24,.5), smoothstep(.2, 1., h));
    float s = max(dot(n, normalize(vec3(-.55,.42,.5))), 0.); c += vec3(1.,.72,.4) * (pow(s, 8.) * .22 + pow(s, 900.) * 3.);
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }`,
})
