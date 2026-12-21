import { brand } from "./brand";
import * as THREE from "three";
import { normalizeAvatar, prefersReducedMotion, type Avatar } from "../lib/prefs";
import { canvasTexture } from "./engine";
import { buildBody } from "./persona/body";
import { getClip, type ClipName } from "./persona/clips";

/**
 * A meeting participant: one of the two blueprint personas (male, female), dressed as the user chose.
 * The body is a single skinned mesh on a full skeleton, animated with keyframed clips (idle, walk, talk,
 * gesture, dance) that blend with each other, plus speech-driven mouth movement and blinking.
 * Seated by default; also carries the name tag, speaking ring, camera feed panel and floating reactions.
 */
export type AvatarPreview = "idle" | "walk" | "talk" | "gesture" | "dance";
export interface AvatarHandle {
  group: THREE.Group;
  setSpeaking: (v: number) => void;
  setHand: (up: boolean) => void;
  setName: (name: string, sub?: string) => void;
  setTagVisible: (v: boolean) => void;
  setVideo: (video: HTMLVideoElement | null) => void;
  react: (emoji: string) => void;
  /** While standing: 0 = idle, ~1 = walk, ~2 = run. Drives the walk cycle. */
  setGait: (speed: number) => void;
  /** Sit down or stand up; the body blends between the two postures. */
  setSeated: (seated: boolean) => void;
  /** Holds one animation so it can be previewed (character editor). */
  preview: (mode: AvatarPreview) => void;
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

/** The chest logo from the blueprint: the red and blue mark, with the wordmark under it on full-length tops. */
const LOGO_WORD = "PRUDEN";
const logos = new Map<string, THREE.Texture>();
function logoTexture(light: boolean, word: boolean) {
  const key = `${light}:${word}`;
  let t = logos.get(key);
  if (!t) {
    t = canvasTexture(256, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
      const cy = word ? 168 : 205, size = word ? 170 : 210;
      ctx.font = `italic 900 ${size}px "Arial Black","Segoe UI",Arial,sans-serif`;
      const g = ctx.createLinearGradient(w * 0.3, 0, w * 0.72, 0);
      g.addColorStop(0, brand.red); g.addColorStop(0.42, brand.red); g.addColorStop(0.42, brand.blue); g.addColorStop(1, brand.blue);
      ctx.fillStyle = g; ctx.fillText(LOGO_WORD[0], w / 2 - 6, cy);
      if (word) { ctx.fillStyle = light ? "#f4f4f2" : "#15171c"; ctx.font = `italic 800 46px "Segoe UI",Arial,sans-serif`; ctx.fillText(LOGO_WORD, w / 2, 232); }
    }).tex;
    logos.set(key, t);
  }
  return t;
}
const luminance = (hex: string) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };

/** Seat height of the hip joint above the floor, matching the room chairs. */
const SEAT_HIP = 0.52;
const REACTION_CLIPS: Record<string, [ClipName, number]> = { "👏": ["clap", 2.4], "🎉": ["dance", 3.2], "🙌": ["dance", 3.2], "👍": ["wave", 1.9], "✅": ["wave", 1.9], "❤️": ["wave", 1.9] };

export function createAvatar(input: Partial<Avatar> & { aura?: boolean }, name: string, sub = "", opts: { seated?: boolean; detail?: "low" | "high" } = {}): AvatarHandle {
  let seated = opts.seated ?? true;
  const a = normalizeAvatar(input);
  const group = new THREE.Group();
  const body = buildBody(a, opts.detail ?? "high");
  const { bones } = body.rig;

  // group > figure (persona height) > pose (seat offset) > skeleton. The mesh sits beside the skeleton.
  const figure = new THREE.Group(); figure.scale.setScalar(body.scale); group.add(figure);
  const pose = new THREE.Group(); pose.add(body.rig.root); figure.add(pose, body.mesh);
  // Posture: `sit` runs from 0 (standing) to 1 (seated); hip height, name tag and clips all follow it.
  let sit = seated ? 1 : 0;
  const hipAt = (k: number) => THREE.MathUtils.lerp(0.92 * body.scale, SEAT_HIP, k);   // hip height above the floor, in the room's metres
  const topAt = (k: number) => hipAt(k) + (body.top - 0.92) * body.scale;              // top of the head
  let topY = topAt(sit);
  pose.position.y = hipAt(sit) / body.scale - 0.92;

  // Logo decals ride on the chest bone.
  const chestY = 1.22, decals: THREE.Mesh[] = [];
  const decal = (y: number, width: number, front: boolean, depth: (y: number, x: number) => number, light: boolean, word: boolean) => {
    const g = new THREE.PlaneGeometry(width, width, 6, 1), p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) p.setZ(i, depth(y, p.getX(i)) + 0.003 - depth(y, 0));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: logoTexture(light, word), transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.position.set(0, y - chestY, (front ? -1 : 1) * depth(y, 0)); if (front) m.rotation.y = Math.PI;
    bones.chest.add(m); decals.push(m);
  };
  const { shirt, coat } = body.surface;
  if (a.outer === "hoodie") decal(1.33, 0.13, true, coat, luminance(a.outerColor) < 0.4, true);
  else if (a.top !== "polo") decal(a.top === "crop" ? 1.315 : 1.33, a.outer === "jacket" ? 0.1 : a.top === "crop" ? 0.085 : 0.13, true, shirt, luminance(a.outfit) < 0.4, a.top !== "crop");
  if (a.outer !== "none") decal(1.3, 0.17, false, coat, luminance(a.outerColor) < 0.4, false);
  else if (a.top === "tee") decal(1.38, 0.06, false, shirt, luminance(a.outfit) < 0.4, false);

  // Animation: every clip plays on one mixer and they are blended by weight each frame.
  const mixer = new THREE.AnimationMixer(pose);
  const actions = new Map<string, THREE.AnimationAction>();
  const idleRate = 0.85 + Math.random() * 0.3;
  const action = (n: ClipName, sitting: boolean) => {
    const k = `${sitting ? "sit" : "stand"}:${n}`;
    let act = actions.get(k);
    if (!act) { const clip = getClip(n, sitting); act = mixer.clipAction(clip); act.setEffectiveWeight(0); act.play(); act.time = Math.random() * clip.duration; if (n === "idle") act.setEffectiveTimeScale(idleRate); actions.set(k, act); }
    return act;
  };
  const calm = prefersReducedMotion();

  // Speaking ring on the floor + name tag
  const ringMat = new THREE.MeshBasicMaterial({ color: brand.blue, transparent: true, opacity: 0, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; group.add(ring);
  // CEO aura: a slow red/silver halo at the feet and a lapel pin, so the CEO is recognisable anywhere.
  let aura: THREE.Group | null = null;
  if (input.aura) {
    aura = new THREE.Group(); group.add(aura);
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.6, 64), new THREE.MeshBasicMaterial({ color: brand.red, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    halo.rotation.x = -Math.PI / 2; halo.position.y = 0.025; aura.add(halo);
    const arcs = new THREE.Mesh(new THREE.RingGeometry(0.64, 0.66, 64, 1, 0, Math.PI * 1.2), new THREE.MeshBasicMaterial({ color: brand.silver, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    arcs.rotation.x = -Math.PI / 2; arcs.position.y = 0.03; aura.add(arcs);
    const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.02), new THREE.MeshStandardMaterial({ color: brand.red, emissive: brand.red, emissiveIntensity: 0.8 }));
    const wear = a.outer === "none" ? shirt : coat;
    pin.position.set(-0.085, 1.37 - chestY, -wear(1.37, 0.085) - 0.012); bones.chest.add(pin);
  }
  let tag = nameTag(name, sub);
  const tagMat = new THREE.SpriteMaterial({ map: tag.tex, depthTest: false, transparent: true });
  const tagSprite = new THREE.Sprite(tagMat); tagSprite.scale.set(0.9, 0.225, 1); tagSprite.position.y = topY + 0.2; tagSprite.renderOrder = 10; group.add(tagSprite);

  // Camera feed panel (only when the participant's camera is on)
  let videoTex: THREE.VideoTexture | null = null;
  const vidMat = new THREE.MeshBasicMaterial({ toneMapped: false, side: THREE.DoubleSide });
  const vid = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.48), vidMat); vid.position.y = topY + 0.42; vid.visible = false; group.add(vid);
  const vidFrame = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.52), new THREE.MeshBasicMaterial({ color: brand.blue, side: THREE.DoubleSide })); vid.add(vidFrame); vidFrame.position.set(0, 0, 0.003);

  const reactions: { s: THREE.Sprite; t: number }[] = [];
  let speaking = 0, talk = 0, mouth = 0, handUp = false, handT = 0, time = Math.random() * 10, gait = 0, gaitTarget = 0;
  let blinkIn = 1 + Math.random() * 4, blink = 0;
  /** A short action over the base pose (wave, clap, dance): fades in, holds, fades out. */
  let shot: { clip: ClipName; t: number; seconds: number } | null = null, shotW = 0, shotClip: ClipName | null = null;
  let held: AvatarPreview = "idle";
  const ramp = (cur: number, target: number, dt: number, rate: number) => cur + (target - cur) * Math.min(1, dt * rate);

  return {
    group,
    setSpeaking: (v) => { speaking = v; },
    setHand: (up) => { handUp = up; },
    setGait: (v) => { gaitTarget = Math.max(0, Math.min(2.2, v)); },
    setSeated: (v) => { seated = v; },
    setTagVisible: (v) => { tagSprite.visible = v; },
    setName: (n, s = "") => { tag.tex.dispose(); tag = nameTag(n, s); tagMat.map = tag.tex; tagMat.needsUpdate = true; },
    setVideo: (video) => {
      videoTex?.dispose(); videoTex = null;
      if (video) { videoTex = new THREE.VideoTexture(video); videoTex.colorSpace = THREE.SRGBColorSpace; vidMat.map = videoTex; vidMat.needsUpdate = true; vid.visible = true; }
      else vid.visible = false;
    },
    react: (emoji) => {
      const t = canvasTexture(128, 128, (ctx) => { ctx.font = "96px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(emoji, 64, 70); });
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t.tex, transparent: true, depthTest: false })); s.scale.setScalar(0.4); s.position.set(0.2, topY + 0.28, 0); s.renderOrder = 11;
      group.add(s); reactions.push({ s, t: 0 });
      // the character acts the reaction out as well (skipped for people who asked for reduced motion)
      const move = REACTION_CLIPS[emoji];
      if (move && !calm) shot = { clip: move[0], t: 0, seconds: move[1] };
    },
    preview: (mode) => { held = mode; shot = null; },
    update: (dt, camera) => {
      time += dt;
      handT = ramp(handT, handUp ? 1 : 0, dt, 7);
      gait = ramp(gait, held === "walk" ? 1 : gaitTarget, dt, 8);
      talk = ramp(talk, held === "talk" ? 0.9 : Math.min(1, speaking * 1.6), dt, speaking > talk ? 9 : 3.5);

      // Short actions: a reaction that is running, or the one held by the editor preview.
      const wanted: ClipName | null = held === "dance" ? "dance" : held === "gesture" ? "wave" : shot ? shot.clip : null;
      if (shot) { shot.t += dt; if (shot.t > shot.seconds) shot = null; }
      if (wanted && shotClip !== wanted && shotW < 0.05) shotClip = wanted;
      shotW = ramp(shotW, wanted && wanted === shotClip ? 1 : 0, dt, 6);

      // Posture: ease between standing and seated, and move the hips, name tag and camera panel with it.
      const sitTo = seated ? 1 : 0;
      if (sit !== sitTo) { sit = Math.abs(sitTo - sit) < 0.01 ? sitTo : ramp(sit, sitTo, dt, 5); pose.position.y = hipAt(sit) / body.scale - 0.92; topY = topAt(sit); vid.position.y = topY + 0.42; }
      tagSprite.position.y = topY + (vid.visible ? 0.8 : 0.2);

      // Blend weights, strongest first: action > raised hand > talking > walking > idle.
      let rest = 1;
      const weights = new Map<ClipName, number>();
      const take = (n: ClipName, w: number) => { const v = rest * Math.min(1, Math.max(0, w)); weights.set(n, (weights.get(n) ?? 0) + v); rest -= v; };
      if (shotClip) take(shotClip, shotW);
      take("hand", handT);
      take("talk", talk * 0.92);
      take("walk", Math.min(1, gait) * (1 - sit));
      weights.set("idle", (weights.get("idle") ?? 0) + rest);
      // each clip plays in the standing and the seated version, shared out by how far the body has sat down
      const want = new Map<string, number>();
      for (const [n, w] of weights) {
        if (n === "walk") { want.set("stand:walk", w); continue; }
        want.set(`stand:${n}`, w * (1 - sit)); want.set(`sit:${n}`, w * sit);
      }
      for (const [k, w] of want) { const sitting = k.startsWith("sit:"); if (w > 0.001 || actions.has(k)) action(k.slice(sitting ? 4 : 6) as ClipName, sitting).setEffectiveWeight(w); }
      for (const [k, act] of actions) if (!want.has(k)) act.setEffectiveWeight(0);
      if (actions.has("stand:walk")) actions.get("stand:walk")!.setEffectiveTimeScale(0.75 + Math.min(2.2, gait) * 0.45);
      mixer.update(dt);

      // Face: the jaw follows the voice, and the eyes blink.
      const open = talk > 0.05 ? (0.35 + 0.65 * Math.abs(Math.sin(time * 11) * Math.sin(time * 4.3 + 1))) * Math.min(1, talk * 1.3) : 0;
      mouth = ramp(mouth, open, dt, 18);
      bones.jaw.rotation.x = -0.1 * mouth;
      blinkIn -= dt;
      if (blinkIn < 0) { blink = 1; blinkIn = 2.2 + Math.random() * 4; }
      blink = Math.max(0, blink - dt * 7);
      bones.lids.rotation.x = -1.6 * Math.sin(Math.min(1, blink) * Math.PI);

      if (aura) aura.rotation.y += dt * 0.6;
      ringMat.opacity += ((speaking > 0.05 ? 0.25 + speaking * 0.75 : 0) - ringMat.opacity) * Math.min(1, dt * 10);
      if (vid.visible) vid.lookAt(camera.position);
      for (let i = reactions.length - 1; i >= 0; i--) { const r = reactions[i]; r.t += dt; r.s.position.y = topY + 0.28 + r.t * 0.6; (r.s.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - r.t / 2.2); if (r.t > 2.2) { group.remove(r.s); (r.s.material as THREE.SpriteMaterial).map?.dispose(); r.s.material.dispose(); reactions.splice(i, 1); } }
    },
    dispose: () => {
      mixer.stopAllAction(); mixer.uncacheRoot(pose);
      videoTex?.dispose(); tag.tex.dispose();
      body.mesh.skeleton.dispose();
      // the logo textures are shared between characters, so only geometries and materials are released here
      group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const mat = m.material as THREE.Material | undefined; mat?.dispose(); });
    },
  };
}
