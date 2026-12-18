import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Quality } from "../lib/prefs";

export interface QualityProfile { pixelRatio: number; shadows: boolean; shadowSize: number; bloom: boolean; antialias: boolean; traffic: number; clouds: number; minBuildingArea: number; /** 0 = whole extract; otherwise only city within this many metres of the CBD/Upper Hill centre. */ cityRadius: number; lowPower: boolean; }
export function qualityProfile(q: Quality): QualityProfile {
  const dpr = window.devicePixelRatio || 1;
  // Low = MVP default, sized for 2 GB devices with shared graphics memory.
  if (q === "low") return { pixelRatio: Math.min(dpr, 1) * 0.75, shadows: false, shadowSize: 0, bloom: false, antialias: false, traffic: 120, clouds: 0, minBuildingArea: 300, cityRadius: 2000, lowPower: true };
  if (q === "medium") return { pixelRatio: Math.min(dpr, 1.35), shadows: true, shadowSize: 1024, bloom: false, antialias: true, traffic: 1000, clouds: 12, minBuildingArea: 40, cityRadius: 0, lowPower: false };
  return { pixelRatio: Math.min(dpr, 2), shadows: true, shadowSize: 2048, bloom: true, antialias: true, traffic: 2000, clouds: 18, minBuildingArea: 0, cityRadius: 0, lowPower: false };
}

export type FrameFn = (dt: number, t: number) => void;

/** Owns a WebGL renderer bound to a container element; handles resize, the frame loop and disposal. */
export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  profile: QualityProfile;
  private frames = new Set<FrameFn>();
  private clock = new THREE.Clock();
  private ro: ResizeObserver;
  private raf = 0;
  private composer: { render: () => void; setSize: (w: number, h: number) => void; dispose?: () => void } | null = null;
  private visible = true;
  private lost = false;
  /** Set by dispose(): our own forceContextLoss() must not be reported as a GPU failure. */
  private disposed = false;
  /** Called if the browser drops the WebGL context (e.g. low GPU memory on mobile). */
  onContextLost: () => void = () => {};

  constructor(public container: HTMLElement, quality: Quality, fov = 50) {
    this.profile = qualityProfile(quality);
    this.renderer = new THREE.WebGLRenderer({ antialias: this.profile.antialias, powerPreference: this.profile.lowPower ? "low-power" : "high-performance", alpha: false });
    this.renderer.setPixelRatio(this.profile.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = this.profile.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.touchAction = "none";
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost = true; if (!this.disposed) this.onContextLost(); });
    this.camera = new THREE.PerspectiveCamera(fov, 1, 0.5, 60000);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    document.addEventListener("visibilitychange", this.onVis);
    this.loop();
  }

  private onVis = () => { this.visible = document.visibilityState === "visible"; if (this.visible) this.clock.getDelta(); };

  async enableBloom(strength = 0.55, radius = 0.5, threshold = 0.82) {
    if (!this.profile.bloom) return;
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
      import("three/examples/jsm/postprocessing/EffectComposer.js"),
      import("three/examples/jsm/postprocessing/RenderPass.js"),
      import("three/examples/jsm/postprocessing/UnrealBloomPass.js"),
      import("three/examples/jsm/postprocessing/OutputPass.js"),
    ]);
    const c = new EffectComposer(this.renderer);
    c.addPass(new RenderPass(this.scene, this.camera));
    const size = this.renderer.getSize(new THREE.Vector2());
    c.addPass(new UnrealBloomPass(size.clone().multiplyScalar(0.5), strength, radius, threshold));
    c.addPass(new OutputPass());
    this.composer = c;
    this.resize();
  }

  onFrame(fn: FrameFn) { this.frames.add(fn); return () => this.frames.delete(fn); }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.visible || this.lost) return;
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const t = this.clock.elapsedTime;
    this.frames.forEach((f) => f(dt, t));
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  };

  /** True once dispose() has run. Async setup code checks this before touching the stage. */
  get isDisposed() { return this.disposed; }

  dispose() {
    this.disposed = true;
    this.onContextLost = () => {};
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    document.removeEventListener("visibilitychange", this.onVis);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.composer?.dispose?.();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

/** Canvas-backed texture helper for signage, screens and billboards. */
export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, canvas, ctx, redraw: (fn = draw) => { fn(ctx, w, h); tex.needsUpdate = true; } };
}

export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
