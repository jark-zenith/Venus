import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { ease } from "./engine";
import { prefersReducedMotion } from "../lib/prefs";

export interface ViewTarget { pos: THREE.Vector3; look: THREE.Vector3; }

/** Orbit controls (drag/scroll/pinch) plus smooth camera flights between named viewpoints. */
export interface RigOptions {
  minDistance?: number;
  maxDistance?: number;
  bounds?: THREE.Box3;
  /** Orbit around a fixed point: no panning and no zoom-to-cursor, so the target never drifts. */
  fixedTarget?: boolean;
  minPolarAngle?: number;
  maxPolarAngle?: number;
}

export function createRig(camera: THREE.PerspectiveCamera, dom: HTMLElement, opts: RigOptions = {}) {
  const controls = new OrbitControls(camera, dom);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = opts.minDistance ?? 0.4;
  controls.maxDistance = opts.maxDistance ?? 30;
  controls.minPolarAngle = opts.minPolarAngle ?? 0;
  controls.maxPolarAngle = opts.maxPolarAngle ?? Math.PI * 0.62;
  controls.screenSpacePanning = true;
  controls.zoomToCursor = !opts.fixedTarget;
  controls.enablePan = !opts.fixedTarget;
  let flight: { from: ViewTarget; to: ViewTarget; t: number; dur: number } | null = null;
  const tmp = new THREE.Vector3();

  function flyTo(v: ViewTarget, dur = 1.4) {
    if (prefersReducedMotion() || dur <= 0) { camera.position.copy(v.pos); controls.target.copy(v.look); controls.update(); flight = null; return; }
    flight = { from: { pos: camera.position.clone(), look: controls.target.clone() }, to: { pos: v.pos.clone(), look: v.look.clone() }, t: 0, dur };
  }
  function update(dt: number) {
    if (flight) {
      flight.t += dt;
      const k = ease(Math.min(1, flight.t / flight.dur));
      camera.position.lerpVectors(flight.from.pos, flight.to.pos, k);
      // lift the camera slightly mid-flight for a more natural arc
      camera.position.y += Math.sin(Math.PI * k) * Math.min(1.2, flight.from.pos.distanceTo(flight.to.pos) * 0.08);
      controls.target.lerpVectors(flight.from.look, flight.to.look, k);
      if (k >= 1) flight = null;
    }
    if (opts.bounds) { opts.bounds.clampPoint(camera.position, tmp); camera.position.copy(tmp); }
    controls.update();
  }
  return { controls, flyTo, update, dispose: () => controls.dispose() };
}
