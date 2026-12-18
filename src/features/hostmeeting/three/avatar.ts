import { brand } from "./brand";
import * as THREE from "three";
import type { Avatar } from "../lib/prefs";
import { canvasTexture } from "./engine";

/**
 * Original low-poly participant avatar built from primitives (~1.5k triangles). Seated by default;
 * supports a raised hand, speaking indicator, name tag, camera feed panel and floating reactions.
 */
export interface AvatarHandle {
  group: THREE.Group;
  setSpeaking: (v: number) => void;
  setHand: (up: boolean) => void;
  setName: (name: string, sub?: string) => void;
  setTagVisible: (v: boolean) => void;
  setVideo: (video: HTMLVideoElement | null) => void;
  react: (emoji: string) => void;
  /** Standing avatars only: 0 = idle, ~1 = walk, ~2 = run. Drives the leg/arm gait. */
  setGait: (speed: number) => void;
  update: (dt: number, camera: THREE.Camera) => void;
  dispose: () => void;
}

function nameTag(name: string, sub: string) {
  return canvasTexture(512, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(10,12,16,0.82)"; ctx.beginPath(); ctx.roundRect(4, 14, w - 8, h - 28, 46); ctx.fill();
    ctx.fillStyle = "#eef0f3"; ctx.font = `600 44px "Segoe UI",sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(name.length > 18 ? name.slice(0, 17) + "…" : name, w / 2, sub ? 54 : h / 2);
    if (sub) { ctx.fillStyle = brand.blue; ctx.font = `500 24px "Segoe UI",sans-serif`; ctx.fillText(sub, w / 2, 90); }
  });
}

export function createAvatar(a: Avatar & { aura?: boolean }, name: string, sub = "", opts: { seated?: boolean } = {}): AvatarHandle {
  const seated = opts.seated ?? true;
  const group = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: a.skin, roughness: 0.65 });
  const outfit = new THREE.MeshStandardMaterial({ color: a.outfit, roughness: 0.75 });
  const accent = new THREE.MeshStandardMaterial({ color: a.accent, roughness: 0.5, metalness: 0.2 });
  const hair = new THREE.MeshStandardMaterial({ color: a.hair, roughness: 0.85 });
  const shoe = new THREE.MeshStandardMaterial({ color: "#141414", roughness: 0.5 });
  const w = a.build === "slim" ? 0.88 : a.build === "broad" ? 1.14 : 1;
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = group) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };

  const hipY = seated ? 0.5 : 0.95;
  // Legs (standing legs hang from hip pivots so they can swing when walking)
  const legs: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    if (seated) {
      mesh(new THREE.CapsuleGeometry(0.075 * w, 0.36, 4, 8), a.attire === "dress" ? outfit : outfit, side * 0.11, hipY, -0.2).rotation.x = Math.PI / 2;
      mesh(new THREE.CapsuleGeometry(0.065, 0.36, 4, 8), a.attire === "dress" ? skin : outfit, side * 0.11, 0.27, -0.4);
      mesh(new THREE.BoxGeometry(0.11, 0.07, 0.24), shoe, side * 0.11, 0.04, -0.46);
    } else {
      const hip = new THREE.Group(); hip.position.set(side * 0.11, 0.9, 0); group.add(hip);
      mesh(new THREE.CapsuleGeometry(0.075 * w, 0.75, 4, 8), outfit, 0, -0.42, 0, hip);
      mesh(new THREE.BoxGeometry(0.11, 0.07, 0.24), shoe, 0, -0.86, -0.05, hip);
      legs.push(hip);
    }
  }
  // Torso
  const torso = mesh(new THREE.CapsuleGeometry(0.19 * w, 0.36, 6, 12), outfit, 0, hipY + 0.33, 0);
  torso.scale.set(1, 1, 0.68);
  if (a.attire === "suit" || a.attire === "blazer") {
    mesh(new THREE.BoxGeometry(0.08, 0.3, 0.02), a.attire === "suit" ? accent : new THREE.MeshStandardMaterial({ color: "#f2efe9" }), 0, hipY + 0.44, -0.13);
  } else if (a.attire === "casual") {
    mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 16, Math.PI), accent, 0, hipY + 0.58, -0.06).rotation.set(Math.PI / 2.4, 0, Math.PI);
  } else {
    const skirt = mesh(new THREE.CylinderGeometry(0.2 * w, 0.3 * w, 0.3, 14), outfit, 0, hipY + 0.05, -0.05); skirt.scale.z = 0.8;
  }
  // Neck + head
  mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), skin, 0, hipY + 0.66, 0);
  const head = new THREE.Group(); head.position.set(0, hipY + 0.83, 0); group.add(head);
  const skull = mesh(new THREE.SphereGeometry(0.13, 20, 16), skin, 0, 0, 0, head); skull.scale.set(0.92, 1.08, 0.98);
  for (const side of [-1, 1]) mesh(new THREE.SphereGeometry(0.016, 8, 6), new THREE.MeshStandardMaterial({ color: "#111" }), side * 0.045, 0.02, -0.118, head);
  // Hair styles
  switch (a.hairStyle) {
    case "short": { const h = mesh(new THREE.SphereGeometry(0.138, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), hair, 0, 0.012, 0.008, head); h.scale.set(0.95, 1.08, 1); break; }
    case "fade": { const h = mesh(new THREE.SphereGeometry(0.134, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.4), hair, 0, 0.02, 0.01, head); h.scale.set(0.93, 1.05, 0.98); break; }
    case "bun": { mesh(new THREE.SphereGeometry(0.138, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.01, 0.01, head); mesh(new THREE.SphereGeometry(0.07, 12, 10), hair, 0, 0.12, 0.09, head); break; }
    case "long": { mesh(new THREE.SphereGeometry(0.142, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), hair, 0, 0.01, 0.01, head); const back = mesh(new THREE.CapsuleGeometry(0.12, 0.2, 4, 10), hair, 0, -0.14, 0.06, head); back.scale.z = 0.6; break; }
    case "braids": { mesh(new THREE.SphereGeometry(0.14, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.01, 0.01, head); for (let i = 0; i < 7; i++) { const ang = Math.PI * 0.15 + (i / 6) * Math.PI * 0.7; mesh(new THREE.CapsuleGeometry(0.018, 0.26, 3, 6), hair, Math.cos(ang) * 0.12, -0.13, Math.sin(ang) * 0.1, head); } break; }
    default: break;
  }
  // Arms (shoulder pivots so the hand can be raised)
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(side * 0.24 * w, hipY + 0.55, 0); group.add(pivot);
    const upper = mesh(new THREE.CapsuleGeometry(0.06 * w, 0.24, 4, 8), outfit, 0, -0.16, 0, pivot);
    const fore = mesh(new THREE.CapsuleGeometry(0.05, 0.22, 4, 8), a.attire === "casual" ? skin : outfit, 0, -0.38, seated ? -0.1 : 0, pivot);
    if (seated) fore.rotation.x = 1.1;
    mesh(new THREE.SphereGeometry(0.05, 10, 8), skin, 0, seated ? -0.44 : -0.52, seated ? -0.24 : 0, pivot);
    void upper;
    pivot.rotation.x = seated ? -0.35 : 0;
    arms.push(pivot);
  }

  // Speaking ring on the floor + name tag
  const ringMat = new THREE.MeshBasicMaterial({ color: brand.blue, transparent: true, opacity: 0, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; group.add(ring);
  // CEO aura: a slow red/silver halo at the feet and a lapel pin, so the CEO is recognisable anywhere.
  let aura: THREE.Group | null = null;
  if (a.aura) {
    aura = new THREE.Group(); group.add(aura);
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.6, 64), new THREE.MeshBasicMaterial({ color: brand.red, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    halo.rotation.x = -Math.PI / 2; halo.position.y = 0.025; aura.add(halo);
    const arcs = new THREE.Mesh(new THREE.RingGeometry(0.64, 0.66, 64, 1, 0, Math.PI * 1.2), new THREE.MeshBasicMaterial({ color: brand.silver, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    arcs.rotation.x = -Math.PI / 2; arcs.position.y = 0.03; aura.add(arcs);
    mesh(new THREE.OctahedronGeometry(0.025), new THREE.MeshStandardMaterial({ color: brand.red, emissive: brand.red, emissiveIntensity: 0.8 }), -0.09, hipY + 0.5, -0.135);
  }
  let tag = nameTag(name, sub);
  const tagMat = new THREE.SpriteMaterial({ map: tag.tex, depthTest: false, transparent: true });
  const tagSprite = new THREE.Sprite(tagMat); tagSprite.scale.set(0.9, 0.225, 1); tagSprite.position.y = hipY + 1.22; tagSprite.renderOrder = 10; group.add(tagSprite);

  // Camera feed panel (only when the participant's camera is on)
  let videoTex: THREE.VideoTexture | null = null;
  const vidMat = new THREE.MeshBasicMaterial({ toneMapped: false, side: THREE.DoubleSide });
  const vid = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.48), vidMat); vid.position.y = hipY + 1.6; vid.visible = false; group.add(vid);
  const vidFrame = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.52), new THREE.MeshBasicMaterial({ color: brand.blue, side: THREE.DoubleSide })); vidFrame.position.z = 0.002; vid.add(vidFrame); vidFrame.position.set(0, 0, 0.003);

  const reactions: { s: THREE.Sprite; t: number }[] = [];
  let speaking = 0, handUp = false, handT = 0, time = Math.random() * 10, gait = 0, gaitTarget = 0, phase = 0;

  return {
    group,
    setSpeaking: (v) => { speaking = v; },
    setHand: (up) => { handUp = up; },
    setGait: (v) => { gaitTarget = Math.max(0, Math.min(2.2, v)); },
    setTagVisible: (v) => { tagSprite.visible = v; },
    setName: (n, s = "") => { tag.tex.dispose(); tag = nameTag(n, s); tagMat.map = tag.tex; tagMat.needsUpdate = true; },
    setVideo: (video) => {
      videoTex?.dispose(); videoTex = null;
      if (video) { videoTex = new THREE.VideoTexture(video); videoTex.colorSpace = THREE.SRGBColorSpace; vidMat.map = videoTex; vidMat.needsUpdate = true; vid.visible = true; tagSprite.position.y = hipY + 1.95; }
      else { vid.visible = false; tagSprite.position.y = hipY + 1.22; }
    },
    react: (emoji) => {
      const t = canvasTexture(128, 128, (ctx) => { ctx.font = "96px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(emoji, 64, 70); });
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t.tex, transparent: true, depthTest: false })); s.scale.setScalar(0.4); s.position.set(0.2, hipY + 1.3, 0); s.renderOrder = 11;
      group.add(s); reactions.push({ s, t: 0 });
    },
    update: (dt, camera) => {
      time += dt;
      handT += ((handUp ? 1 : 0) - handT) * Math.min(1, dt * 8);
      gait += (gaitTarget - gait) * Math.min(1, dt * 8);
      phase += dt * (4.2 + gait * 2.6) * Math.min(1, gait * 2);
      const swing = Math.sin(phase) * Math.min(0.75, 0.38 * gait + 0.08 * gait * gait);
      if (legs.length) { legs[0].rotation.x = swing; legs[1].rotation.x = -swing; }
      if (!seated) arms[0].rotation.x = -swing * 0.8;
      if (aura) aura.rotation.y += dt * 0.6;
      arms[1].rotation.x = THREE.MathUtils.lerp(seated ? -0.35 : swing * 0.8, -2.9, handT);
      arms[1].rotation.z = THREE.MathUtils.lerp(0, 0.25, handT);
      head.rotation.x = Math.sin(time * 0.7) * 0.04 + (speaking > 0.05 ? Math.sin(time * 9) * 0.03 * speaking : 0);
      head.rotation.y = Math.sin(time * 0.31) * 0.12;
      const bob = gait > 0.05 ? Math.abs(Math.sin(phase)) * 0.03 * Math.min(1, gait) : 0;
      torso.position.y = hipY + 0.33 + Math.sin(time * 1.6) * 0.004 + bob;
      head.position.y = hipY + 0.83 + bob;
      ringMat.opacity += ((speaking > 0.05 ? 0.25 + speaking * 0.75 : 0) - ringMat.opacity) * Math.min(1, dt * 10);
      if (vid.visible) vid.lookAt(camera.position);
      for (let i = reactions.length - 1; i >= 0; i--) { const r = reactions[i]; r.t += dt; r.s.position.y = hipY + 1.3 + r.t * 0.6; (r.s.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - r.t / 2.2); if (r.t > 2.2) { group.remove(r.s); (r.s.material as THREE.SpriteMaterial).map?.dispose(); r.s.material.dispose(); reactions.splice(i, 1); } }
    },
    dispose: () => {
      videoTex?.dispose(); tag.tex.dispose();
      group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const mat = m.material as THREE.Material | undefined; mat?.dispose(); });
    },
  };
}
