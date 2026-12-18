import { brand } from "../brand";
import * as THREE from "three";
import { canvasTexture } from "../engine";
import { facadeMaterial } from "./facade";
import { billboardMessages, config } from "../../lib/config";

/**
 * The Venus Tower: an original supertall design. Tapered, faceted glass shaft with steel fins,
 * an asymmetric structural spine that rises past the roof, a cantilevered sky-deck volume,
 * and a stepped, illuminated crown. Local +z is the main entrance façade.
 */
export const TOWER_HEIGHT = 338;

/** Rounded-square ("superellipse") ring, used to loft the tapered shaft. */
function ring(w: number, d: number, segs: number, n = 4) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pts.push(new THREE.Vector2(Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * w / 2, Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * d / 2));
  }
  return pts;
}

function loft(levels: { y: number; w: number; d: number; twist?: number; cx?: number; cz?: number; n?: number }[], segs: number, seed: number) {
  const pos: number[] = [], idx: number[] = [];
  levels.forEach((L, li) => {
    const pts = ring(L.w, L.d, segs, L.n ?? 5);
    const tw = L.twist ?? 0;
    for (const p of pts) { const x = p.x * Math.cos(tw) - p.y * Math.sin(tw), z = p.x * Math.sin(tw) + p.y * Math.cos(tw); pos.push(x + (L.cx ?? 0), L.y, z + (L.cz ?? 0)); }
    if (li > 0) for (let i = 0; i < segs; i++) { const a = (li - 1) * segs + i, b = (li - 1) * segs + ((i + 1) % segs), c = li * segs + i, d = li * segs + ((i + 1) % segs); idx.push(a, c, b, b, c, d); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.setAttribute("aSeed", new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(seed), 1));
  return g;
}

function signTexture(text: string, w = 1024, h = 160, color = brand.blue) {
  return canvasTexture(w, h, (ctx) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = `600 ${h * 0.62}px "Futura", "Avenir Next", "Segoe UI", sans-serif`;
    ctx.letterSpacing = `${h * 0.16}px`;
    ctx.fillText(text, w / 2, h / 2 + 4);
  }).tex;
}

type BillboardMessage = { kicker: string; headline: string; sub: string };
let MESSAGES: BillboardMessage[] = billboardMessages;
/** Replace the billboard rotation (e.g. with CEO-managed billboards from the server). */
export function setBillboardMessages(list: BillboardMessage[]) { if (list.length) MESSAGES = list; }

/** Animated LED billboard. Cycles the configured messages with a controlled wipe transition. */
export function createBillboard(width = 56, height = 21) {
  const W = 1024, H = Math.round((1024 * height) / width);
  const ct = canvasTexture(W, H, () => {});
  let idx = 0, t = 0;
  const HOLD = 5.2, TRANS = 0.9;
  function drawMessage(ctx: CanvasRenderingContext2D, m: BillboardMessage, alpha: number, offset: number) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(offset, 0);
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    const x = W * 0.07;
    ctx.fillStyle = brand.blue; ctx.font = `600 ${H * 0.075}px "Segoe UI", sans-serif`; ctx.letterSpacing = `${H * 0.02}px`;
    ctx.fillText(m.kicker, x, H * 0.3);
    ctx.fillStyle = "#ffffff";
    const head = m.headline;
    let size = H * 0.2; ctx.font = `700 ${size}px "Futura", "Avenir Next", "Segoe UI", sans-serif`; ctx.letterSpacing = "2px";
    const words = head.split(" "); const lines: string[] = []; let cur = "";
    for (const w of words) { const test = cur ? cur + " " + w : w; if (ctx.measureText(test).width > W * 0.84 && cur) { lines.push(cur); cur = w; } else cur = test; }
    lines.push(cur);
    if (lines.length > 2) { size *= 0.8; ctx.font = `700 ${size}px "Futura", "Avenir Next", "Segoe UI", sans-serif`; }
    lines.forEach((l, i) => ctx.fillText(l, x, H * 0.52 + i * size * 1.05));
    ctx.fillStyle = "#c9cdd4"; ctx.font = `500 ${H * 0.07}px "Segoe UI", sans-serif`; ctx.letterSpacing = `${H * 0.015}px`;
    ctx.fillText(m.sub, x, H * 0.9);
    ctx.restore();
  }
  function draw(dt: number) {
    t += dt;
    const ctx = ct.ctx;
    const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#07090d"); g.addColorStop(1, "#141821");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // V mark
    ctx.save(); ctx.globalAlpha = 0.09; ctx.fillStyle = brand.blue; ctx.beginPath();
    ctx.moveTo(W * 0.62, H * 0.08); ctx.lineTo(W * 0.72, H * 0.08); ctx.lineTo(W * 0.82, H * 0.7); ctx.lineTo(W * 0.92, H * 0.08); ctx.lineTo(W * 1.02, H * 0.08); ctx.lineTo(W * 0.87, H * 0.95); ctx.lineTo(W * 0.77, H * 0.95); ctx.closePath(); ctx.fill(); ctx.restore();
    idx %= MESSAGES.length;
    const cur = MESSAGES[idx], next = MESSAGES[(idx + 1) % MESSAGES.length];
    if (t < HOLD) drawMessage(ctx, cur, Math.min(1, t / 0.4), 0);
    else {
      const k = Math.min(1, (t - HOLD) / TRANS), e = k * k * (3 - 2 * k);
      drawMessage(ctx, cur, 1 - e, -e * 60);
      drawMessage(ctx, next, e, (1 - e) * 60);
      // gold wipe bar
      ctx.fillStyle = brand.blue; ctx.fillRect(W * e - 6, 0, 6, H);
      if (k >= 1) { idx = (idx + 1) % MESSAGES.length; t = 0; }
    }
    ctx.fillStyle = brand.blue; ctx.fillRect(W * 0.07, H * 0.36, W * 0.08 * Math.min(1, t / 0.6), 3);
    ct.tex.needsUpdate = true;
  }
  draw(0);
  const group = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: "#1c1f25", metalness: 0.8, roughness: 0.35 });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 1.6, height + 1.6, 1.2), frameMat);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: ct.tex, toneMapped: false }));
  screen.position.z = 0.62;
  const legs = new THREE.BoxGeometry(1.6, 1, 1.6);
  for (const x of [-width * 0.3, width * 0.3]) { const leg = new THREE.Mesh(legs, frameMat); leg.scale.y = 18; leg.position.set(x, -height / 2 - 9, -0.4); leg.castShadow = true; group.add(leg); }
  frame.castShadow = true;
  group.add(frame, screen);
  let acc = 0;
  return { group, update: (dt: number) => { acc += dt; if (acc > 1 / 30) { draw(acc); acc = 0; } } };
}

export function createVenusTower(opts: { shadows: boolean }) {
  const group = new THREE.Group();
  const H = TOWER_HEIGHT;
  const steel = new THREE.MeshStandardMaterial({ color: "#23272e", metalness: 0.85, roughness: 0.3 });
  const lightSteel = new THREE.MeshStandardMaterial({ color: "#9aa0a8", metalness: 0.9, roughness: 0.22 });
  const { mat: glass, uniforms } = facadeMaterial({ color: "#3d5a77", metalness: 0.8, roughness: 0.1, envMapIntensity: 3 }, { floor: 4.2, bay: 3.2, litColor: "#fff0d0", lit: 0.6, dayContrast: 0.25 });
  const { mat: headGlass, uniforms: headUniforms } = facadeMaterial({ color: "#5b7a96", metalness: 0.85, roughness: 0.06, envMapIntensity: 3.4 }, { floor: 4.6, bay: 2.4, litColor: "#ffe9c2", lit: 0.75, dayContrast: 0.2 });
  const terraceMat = new THREE.MeshStandardMaterial({ color: "#d9dde2", emissive: "#fff1d6", emissiveIntensity: 0.1, metalness: 0.6, roughness: 0.3 });
  const glow = new THREE.MeshBasicMaterial({ color: "#fff3d6", toneMapped: false });
  const add = (m: THREE.Mesh, shadow = opts.shadows) => { m.castShadow = shadow; group.add(m); return m; };

  // --- Plaza and 3-storey podium
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(100, 100, 0.6, 48), new THREE.MeshStandardMaterial({ color: "#8f8a82", roughness: 0.7 }));
  plaza.position.y = 0.3; plaza.receiveShadow = true; group.add(plaza);
  add(new THREE.Mesh(loft([{ y: 0, w: 86, d: 64 }, { y: 16, w: 86, d: 64 }], 40, 0.2), glass));
  const podiumRoof = new THREE.Mesh(new THREE.BoxGeometry(90, 1.4, 68), steel); podiumRoof.position.y = 16.6; group.add(podiumRoof);

  // --- Entrance (faces +z)
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(34, 0.9, 14), steel); canopy.position.set(0, 8.5, 38); add(canopy);
  const canopyLight = new THREE.Mesh(new THREE.PlaneGeometry(30, 0.4), glow); canopyLight.rotation.x = Math.PI / 2; canopyLight.position.set(0, 8.0, 44.6); group.add(canopyLight);
  for (const x of [-15, 15]) { const col = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 8.5, 12), lightSteel); col.position.set(x, 4.25, 44); group.add(col); }
  const doors = new THREE.Mesh(new THREE.PlaneGeometry(22, 7.2), new THREE.MeshStandardMaterial({ color: "#2a241c", emissive: "#ffcf8a", emissiveIntensity: 0.45, roughness: 0.08, metalness: 0.3 }));
  doors.position.set(0, 3.6, 32.15); group.add(doors);
  for (let i = -5; i <= 5; i++) { const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.18, 7.2, 0.3), steel); mullion.position.set(i * 2.2, 3.6, 32.3); group.add(mullion); }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(24, 3.75), new THREE.MeshBasicMaterial({ map: signTexture("VENUSHQ"), transparent: true, toneMapped: false }));
  sign.position.set(0, 11.6, 32.4); group.add(sign);
  const subSign = new THREE.Mesh(new THREE.PlaneGeometry(20, 1.3), new THREE.MeshBasicMaterial({ map: signTexture("VENUS DIGITAL SOLUTIONS", 1024, 70, "#e9ecf0"), transparent: true, toneMapped: false }));
  subSign.position.set(0, 9.6, 32.4); group.add(subSign);

  // --- Main shaft: dark glass, near-vertical, gentle taper
  const SHAFT_TOP = 232;
  const shaftLevels = Array.from({ length: 8 }, (_, i) => { const t = i / 7; return { y: 16 + t * (SHAFT_TOP - 16), w: 52 - t * 6, d: 40 - t * 5, n: 6 }; });
  add(new THREE.Mesh(loft(shaftLevels, 48, 0.61), glass));
  // corner mullion fins
  for (let k = 0; k < 8; k++) {
    const pts = shaftLevels.map((L) => { const r = ring(L.w + 0.7, L.d + 0.7, 8, 6)[k]; return new THREE.Vector3(r.x, L.y, r.y); });
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.45, 5, false), lightSteel));
  }

  // --- Signature head: an asymmetric glass volume that swells out over the front-right corner,
  //     wrapped in stacked, lit terraces (inspired by the classic cinematic supertall silhouette)
  const HEAD_TOP = H;
  const headLevels: { y: number; w: number; d: number; cx: number; cz: number; n: number }[] = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18, b = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.7) * (t < 0.95 ? 1 : 0.6);
    // back (west/north) faces stay flush with the shaft; the bulge grows only towards the front-right corner
    const w = 46 + 34 * b, d = 35 + 4 * b;
    headLevels.push({ y: SHAFT_TOP + t * (HEAD_TOP - SHAFT_TOP), w, d, cx: (w - 46) / 2, cz: (d - 35) / 2, n: 5 });
  }
  add(new THREE.Mesh(loft(headLevels, 56, 0.83), headGlass));
  const terraces: THREE.Mesh[] = [];
  for (let i = 2; i < headLevels.length - 1; i += 2) {
    const L = headLevels[i];
    const slab = new THREE.Mesh(loft([{ ...L, y: L.y - 0.5, w: L.w + 2.2, d: L.d + 2.2 }, { ...L, y: L.y + 0.4, w: L.w + 2.2, d: L.d + 2.2 }], 56, 0), terraceMat);
    group.add(slab); terraces.push(slab);
  }
  // roof cap, glowing ring and antenna
  const top = headLevels[headLevels.length - 1];
  const roof = new THREE.Mesh(new THREE.BoxGeometry(top.w + 1, 3, top.d + 1), steel); roof.position.set(top.cx, HEAD_TOP + 1.5, top.cz); group.add(roof);
  const crownRing = new THREE.Mesh(new THREE.TorusGeometry(top.w / 2 - 3, 0.6, 8, 64), glow.clone()); crownRing.rotation.x = Math.PI / 2; crownRing.position.set(top.cx, HEAD_TOP + 3.4, top.cz); group.add(crownRing);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 1.2, 32), new THREE.MeshBasicMaterial({ color: "#bfe6ff", toneMapped: false })); core.position.set(top.cx, HEAD_TOP + 3.6, top.cz); group.add(core);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 1.4, 30, 10), lightSteel); mast.position.set(top.cx - 6, HEAD_TOP + 18, top.cz - 4); group.add(mast);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 8), new THREE.MeshBasicMaterial({ color: "#ff2a1f", toneMapped: false })); beacon.position.set(top.cx - 6, HEAD_TOP + 33.5, top.cz - 4); group.add(beacon);

  // --- Landing pad cantilevered from the swelling side
  const padY = SHAFT_TOP + 0.55 * (HEAD_TOP - SHAFT_TOP);
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 1.4, 48), steel); pad.position.set(64, padY, 16); add(pad);
  const padRing = new THREE.Mesh(new THREE.TorusGeometry(11.5, 0.3, 6, 48), glow); padRing.rotation.x = Math.PI / 2; padRing.position.set(64, padY + 0.8, 16); group.add(padRing);
  const padMark = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial({ map: signTexture("V", 256, 256), transparent: true, toneMapped: false })); padMark.rotation.x = -Math.PI / 2; padMark.position.set(64, padY + 0.75, 16); group.add(padMark);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(22, 3, 7), steel); arm.position.set(50, padY - 0.8, 14); add(arm);
  const strut = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 24), steel); strut.position.set(55, padY - 8, 14); strut.rotation.set(0, Math.PI / 2, 0.6); group.add(strut);

  // --- Vertical steel spine on the west (-x) side, rising past the roof, carrying VENUS lettering
  const SPINE_TOP = H + 22;
  const spine = new THREE.Mesh(new THREE.BoxGeometry(8, SPINE_TOP - 16, 15), steel);
  spine.position.set(-30, 16 + (SPINE_TOP - 16) / 2, -2); add(spine);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(2, SPINE_TOP - 30, 4), lightSteel); fin.position.set(-34.6, 16 + (SPINE_TOP - 30) / 2 + 10, -2); group.add(fin);
  const lettersTex = canvasTexture(256, 1280, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = "#f4f1ea"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = `600 200px "Futura","Avenir Next","Segoe UI",sans-serif`;
    "VENUS".split("").forEach((ch, i) => ctx.fillText(ch, w / 2, 150 + i * 245));
  });
  const letterMat = new THREE.MeshStandardMaterial({ map: lettersTex.tex, transparent: true, emissive: "#ffffff", emissiveMap: lettersTex.tex, emissiveIntensity: 0.4, roughness: 0.4 });
  const letters = new THREE.Mesh(new THREE.PlaneGeometry(10, 50), letterMat); letters.position.set(-30, SHAFT_TOP - 20, 5.6); group.add(letters);

  // Website banner on the podium front + plaza billboard
  const banner = canvasTexture(1024, 96, (ctx, w, h) => { ctx.fillStyle = "#0b0d12"; ctx.fillRect(0, 0, w, h); ctx.fillStyle = brand.blue; ctx.font = `600 54px "Futura","Segoe UI",sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.letterSpacing = "14px"; ctx.fillText(config.companyWebsite.toUpperCase(), w / 2, h / 2); });
  const bannerMesh = new THREE.Mesh(new THREE.PlaneGeometry(34, 3.2), new THREE.MeshBasicMaterial({ map: banner.tex, toneMapped: false })); bannerMesh.position.set(-26, 13.4, 32.4); group.add(bannerMesh);
  const billboard = createBillboard();
  billboard.group.position.set(-56, 28, 72); billboard.group.rotation.y = 0.35;
  group.add(billboard.group);

  // Plaza bollards and trees
  const bollard = new THREE.CylinderGeometry(0.25, 0.25, 1.1, 8); const bmat = new THREE.MeshBasicMaterial({ color: "#ffe2b0", toneMapped: false });
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; const b = new THREE.Mesh(bollard, bmat); b.position.set(Math.cos(a) * 94, 0.9, Math.sin(a) * 94); group.add(b); }
  const treeGeo = new THREE.IcosahedronGeometry(3.6, 0); treeGeo.translate(0, 6, 0);
  const trees = new THREE.InstancedMesh(treeGeo, new THREE.MeshStandardMaterial({ color: "#3d5e2c", flatShading: true, roughness: 1 }), 20);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 20; i++) { const x = (i % 2 ? 1 : -1) * (24 + (i % 4) * 3), z = 52 + Math.floor(i / 2) * 6; m.makeTranslation(x, 0, z); trees.setMatrixAt(i, m); }
  trees.castShadow = true; group.add(trees);

  let time = 0;
  function update(dt: number, night: number) {
    time += dt;
    billboard.update(dt);
    uniforms.uNight.value = Math.max(0.25, night);
    headUniforms.uNight.value = Math.max(0.35, night);
    terraceMat.emissiveIntensity = 0.1 + night * 1.4;
    letterMat.emissiveIntensity = 0.3 + night * 1.2;
    (crownRing.material as THREE.MeshBasicMaterial).color.setScalar(0.75 + 0.25 * Math.sin(time * 1.3));
    (beacon.material as THREE.MeshBasicMaterial).color.setRGB(Math.sin(time * 3) > 0.3 ? 1 : 0.15, 0.08, 0.05);
  }

  const anchors = {
    entrance: new THREE.Vector3(0, 4, 32),
    billboard: billboard.group.position.clone(),
    crown: new THREE.Vector3(top.cx, HEAD_TOP, top.cz),
    mid: new THREE.Vector3(0, H * 0.45, 0),
  };
  void terraces;
  return { group, update, anchors };
}
