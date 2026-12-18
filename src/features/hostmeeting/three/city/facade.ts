import * as THREE from "three";

/**
 * Adds a procedural window grid to a standard material: darker glazing by day,
 * randomly lit offices at night. Driven by world position so no UVs/textures are needed.
 * Requires an `aSeed` float attribute (per building) on the geometry.
 */
export function facadeMaterial(base: THREE.MeshStandardMaterialParameters, opts: { floor?: number; bay?: number; litColor?: string; lit?: number; dayContrast?: number } = {}) {
  const mat = new THREE.MeshStandardMaterial(base);
  const uniforms = { uNight: { value: 0 }, uFloor: { value: opts.floor ?? 3.4 }, uBay: { value: opts.bay ?? 2.6 }, uLit: { value: new THREE.Color(opts.litColor ?? "#ffd9a0") }, uLitAmount: { value: opts.lit ?? 0.42 }, uDay: { value: opts.dayContrast ?? 0.7 } };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aSeed;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nvarying float vSeed;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);\nvSeed = aSeed;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uNight; uniform float uFloor; uniform float uBay; uniform vec3 uLit; uniform float uLitAmount; uniform float uDay;\nvarying vec3 vWPos; varying vec3 vWNrm; varying float vSeed;\nfloat h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }")
      .replace("#include <color_fragment>", `#include <color_fragment>
        float wall = 1.0 - smoothstep(0.35, 0.6, abs(vWNrm.y));
        vec2 axis = abs(vWNrm.x) > abs(vWNrm.z) ? vec2(vWPos.z, vWPos.y) : vec2(vWPos.x, vWPos.y);
        vec2 cell = vec2(axis.x / uBay, (axis.y - 1.0) / uFloor);
        vec2 f = fract(cell);
        float win = step(0.16, f.x) * step(f.x, 0.86) * step(0.22, f.y) * step(f.y, 0.82) * wall * step(2.5, vWPos.y);
        // fade the window grid out where cells get smaller than a few pixels (prevents distant speckle)
        float aa = clamp(1.4 - max(fwidth(cell.x), fwidth(cell.y)) * 4.5, 0.0, 1.0);
        win *= aa;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45 + vec3(0.02,0.03,0.05), win * uDay);
        diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.0, 7.0, vWPos.y)); // contact shadow near the ground
        float lit = step(1.0 - uLitAmount, h21(floor(cell) + vSeed * 17.0)) * win + (1.0 - aa) * wall * uLitAmount * 0.35 * step(2.5, vWPos.y);
      `)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += uLit * lit * uNight * (0.55 + 0.45 * h21(floor(cell).yx + vSeed));
      `);
  };
  return { mat, uniforms };
}
