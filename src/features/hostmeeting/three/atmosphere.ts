import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";

export type Atmosphere = "morning" | "golden" | "night";

interface Preset { env: number; elevation: number; azimuth: number; sun: number; sunColor: string; hemiSky: string; hemiGround: string; hemi: number; fog: string; fogDensity: number; exposure: number; night: number; turbidity: number; rayleigh: number; /** Haze glow around the sun (Sky mie coefficient). Defaults to 0.004. */ mie?: number; }
export const PRESETS: Record<Atmosphere, Preset> = {
  // Nairobi sits ~1.3° south of the equator: the sun rises almost due east and sets almost due west.
  // Morning is a clear, crisp view: thin haze, a small sun glow and a slightly lower exposure, so the skyline is not washed out.
  morning: { env: 0.5, elevation: 34, azimuth: 95, sun: 2.3, sunColor: "#fff1dc", hemiSky: "#a9c6ee", hemiGround: "#6b5a45", hemi: 0.8, fog: "#b4c8e0", fogDensity: 0.00009, exposure: 0.72, night: 0, turbidity: 1.4, rayleigh: 0.9, mie: 0.0015 },
  golden: { env: 0.35, elevation: 6, azimuth: 262, sun: 2.4, sunColor: "#ffb36b", hemiSky: "#f2c9a0", hemiGround: "#4a3a2c", hemi: 0.7, fog: "#e0b48c", fogDensity: 0.00024, exposure: 0.8, night: 0.45, turbidity: 6, rayleigh: 2.2 },
  night: { env: 0.06, elevation: -8, azimuth: 270, sun: 0.25, sunColor: "#8aa2d8", hemiSky: "#1b2742", hemiGround: "#0c0b0a", hemi: 0.35, fog: "#0d1424", fogDensity: 0.00024, exposure: 0.95, night: 1, turbidity: 10, rayleigh: 0.4 },
};

export function pickAtmosphereForNow(): Atmosphere {
  const h = new Date().getHours();
  if (h >= 19 || h < 6) return "night";
  if (h >= 16) return "golden";
  return "morning";
}

/** Sky dome, sun (with optional shadows) and hemisphere fill for outdoor scenes. */
export function createOutdoorLighting(scene: THREE.Scene, opts: { shadows: boolean; shadowSize: number }) {
  const sky = new Sky();
  sky.scale.setScalar(45000);
  scene.add(sky);
  const sun = new THREE.DirectionalLight("#ffffff", 2);
  sun.castShadow = opts.shadows;
  if (opts.shadows) {
    sun.shadow.mapSize.set(opts.shadowSize, opts.shadowSize);
    const c = sun.shadow.camera; c.left = -420; c.right = 420; c.top = 420; c.bottom = -420; c.near = 10; c.far = 4000;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 1.5;
  }
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight("#ffffff", "#444444", 1);
  scene.add(hemi);
  scene.fog = new THREE.FogExp2("#c0c8d0", 0.0001);
  const sunDir = new THREE.Vector3();

  function apply(a: Atmosphere, renderer: THREE.WebGLRenderer, focus = new THREE.Vector3()) {
    const p = PRESETS[a];
    const phi = THREE.MathUtils.degToRad(90 - p.elevation), theta = THREE.MathUtils.degToRad(p.azimuth);
    // azimuth measured from north (−z) clockwise towards east (+x)
    sunDir.set(Math.sin(phi) * Math.sin(theta), Math.cos(phi), -Math.sin(phi) * Math.cos(theta));
    const u = sky.material.uniforms;
    u.sunPosition.value.copy(sunDir);
    u.turbidity.value = p.turbidity; u.rayleigh.value = p.rayleigh; u.mieCoefficient.value = p.mie ?? 0.004; u.mieDirectionalG.value = 0.85;
    const lightDir = sunDir.clone(); if (lightDir.y < 0.15) lightDir.y = 0.15 + (a === "night" ? 0.5 : 0);
    sun.position.copy(focus).addScaledVector(lightDir.normalize(), 1800);
    sun.target.position.copy(focus);
    sun.color.set(p.sunColor); sun.intensity = p.sun;
    hemi.color.set(p.hemiSky); hemi.groundColor.set(p.hemiGround); hemi.intensity = p.hemi;
    (scene.fog as THREE.FogExp2).color.set(p.fog); (scene.fog as THREE.FogExp2).density = p.fogDensity;
    renderer.toneMappingExposure = p.exposure;
    scene.environmentIntensity = p.env;
    sky.visible = a !== "night";
    scene.background = a === "night" ? new THREE.Color("#070b16") : null;
    return p;
  }
  return { sky, sun, hemi, apply };
}
