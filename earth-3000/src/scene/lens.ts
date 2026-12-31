// The camera lens: soft focus and motion blur for the arrival, and sun rays through the haze. Plain walking stays sharp.
import * as THREE from 'three'
import { light } from './materials'

export interface Shot { /** 0 to 1. */ focus: number; /** Metres to what is in focus. */ at: number; blur: number; rays: number }
export function buildLens(samples: number) {
  const u = { pic: { value: null as THREE.Texture | null }, deep: { value: null as THREE.Texture | null }, near: { value: 1 }, far: { value: 1000 }, wide: { value: 1 }, sunAt: { value: new THREE.Vector2() }, tint: { value: new THREE.Color() }, focus: { value: 0 }, at: { value: 100 }, blur: { value: 0 }, rays: { value: 0 } }
  const mat = new THREE.ShaderMaterial({
    uniforms: u, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 uv_; void main(){ uv_ = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `varying vec2 uv_; uniform sampler2D pic, deep; uniform float near, far, wide, focus, at, blur, rays; uniform vec2 sunAt; uniform vec3 tint;
      float metres(vec2 p){ float z = texture2D(deep, p).r * 2. - 1.; return 2. * near * far / (far + near - z * (far - near)); }
      float speck(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
      void main(){ vec3 c = texture2D(pic, uv_).rgb; float j = speck(gl_FragCoord.xy);
        if (focus + blur > .001) {
          float z = metres(uv_), off = focus * clamp(abs(z - at) / (at * .9) - .25, 0., 1.) * .006; vec2 pull = (uv_ - .5) * blur * .09 * smoothstep(.12, .7, length(uv_ - .5)); vec3 sum = c; 
          for (int i = 0; i < 14; i++) { float k = (float(i) + j) / 14., a = float(i) * 2.39996 + j * 6.28; sum += texture2D(pic, clamp(uv_ + vec2(cos(a), sin(a) * wide) * sqrt(k) * off + pull * (k - .5), .001, .999)).rgb; }
          c = sum / 15.;
        }
        if (rays > .001) { vec2 step_ = (sunAt - uv_) / 26. * .85, p = uv_ + step_ * j; float sum = 0., fade = 1.;
          for (int i = 0; i < 26; i++) { vec2 q = clamp(p, .001, .999); vec2 g = (q - sunAt) * vec2(1., 1. / wide); sum += step(.99999, texture2D(deep, q).r) * fade * exp(-dot(g, g) * 5.); fade *= .955; p += step_; }
          c += tint * sum / 26. * rays; }
        vec2 e = uv_ - .5; c *= 1. - dot(e, e) * .28; gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; scene.add(quad)
  let rt: THREE.WebGLRenderTarget | null = null; const size = new THREE.Vector2(), v = new THREE.Vector3(), look = new THREE.Vector3()
  return {
    /** Draws one frame. With nothing to add it draws straight to the screen, which costs nothing extra. */
    draw(gl: THREE.WebGLRenderer, world: THREE.Scene, eye: THREE.PerspectiveCamera, shot: Shot | null) {
      let rays = 0
      if (shot?.rays) { v.copy(light.sun.value).normalize(); eye.getWorldDirection(look); const front = look.dot(v); if (front > 0.15) { rays = shot.rays * Math.min(1, (front - 0.15) * 2.5); v.multiplyScalar(1000).add(eye.position).project(eye); u.sunAt.value.set(v.x / 2 + 0.5, v.y / 2 + 0.5) } }
      if (!shot || shot.focus + shot.blur + rays < 0.01) { gl.render(world, eye); return }
      gl.getDrawingBufferSize(size)
      if (!rt) { rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples }); rt.depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType) } else if (rt.width !== size.x || rt.height !== size.y) rt.setSize(size.x, size.y)
      gl.setRenderTarget(rt); gl.render(world, eye); gl.setRenderTarget(null)
      u.pic.value = rt.texture; u.deep.value = rt.depthTexture; u.near.value = eye.near; u.far.value = eye.far; u.wide.value = eye.aspect; u.focus.value = shot.focus; u.at.value = shot.at; u.blur.value = shot.blur; u.rays.value = rays; u.tint.value.setRGB(1, 0.86, 0.66).lerp(new THREE.Color(1, 0.46, 0.16), light.dusk.value)
      gl.render(scene, cam)
    },
    dispose() { rt?.dispose(); rt?.depthTexture?.dispose(); mat.dispose(); quad.geometry.dispose() },
  }
}
