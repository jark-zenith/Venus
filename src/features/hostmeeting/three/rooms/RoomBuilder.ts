import { brand } from "../brand";
import * as THREE from "three";
import type { RoomDef } from "../../data/rooms";
import { canvasTexture } from "../engine";
import type { Atmosphere } from "../atmosphere";
import { styleKit, type StyleKit } from "./materials";

export interface Seat { pos: THREE.Vector3; rotY: number; standing?: boolean; }
export interface View { pos: THREE.Vector3; look: THREE.Vector3; }
export interface BuiltRoom {
  group: THREE.Group;
  seats: Seat[];
  views: { overview: View; screen: View };
  seatView: (i: number) => View;
  setScreen: (tex: THREE.Texture | null, aspect?: number) => void;
  screenMesh: THREE.Mesh;
  update: (dt: number) => void;
}


function idleScreen(room: RoomDef, title?: string) {
  return canvasTexture(1280, 720, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#0b0e13"); g.addColorStop(1, "#171c25");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(212,176,98,0.18)"; ctx.lineWidth = 2; ctx.strokeRect(40, 40, w - 80, h - 80);
    ctx.fillStyle = brand.blue; ctx.beginPath(); ctx.moveTo(w / 2 - 70, 190); ctx.lineTo(w / 2 - 38, 190); ctx.lineTo(w / 2, 300); ctx.lineTo(w / 2 + 38, 190); ctx.lineTo(w / 2 + 70, 190); ctx.lineTo(w / 2 + 16, 340); ctx.lineTo(w / 2 - 16, 340); ctx.closePath(); ctx.fill();
    ctx.textAlign = "center"; ctx.fillStyle = "#eef0f3";
    ctx.font = `600 54px "Futura","Segoe UI",sans-serif`; ctx.letterSpacing = "10px"; ctx.fillText("VENUSHQ", w / 2, 420);
    ctx.font = `400 34px "Segoe UI",sans-serif`; ctx.letterSpacing = "1px"; ctx.fillStyle = "#c9cdd4";
    ctx.fillText(title ?? room.name, w / 2, 490);
    ctx.font = `400 24px "Segoe UI",sans-serif`; ctx.fillStyle = "#9aa3b2"; ctx.fillText("Shared presentations and screens appear here", w / 2, 560);
  }).tex;
}

function signTex(text: string, sub: string, dark = true) {
  return canvasTexture(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = dark ? "#0f1217" : "#f2f1ee"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = brand.blue; ctx.fillRect(48, 64, 8, 128);
    ctx.fillStyle = dark ? "#eef0f3" : "#14171c"; ctx.font = `600 62px "Futura","Segoe UI",sans-serif`; ctx.letterSpacing = "4px"; ctx.fillText(text, 84, 128);
    ctx.fillStyle = dark ? "#9aa3b2" : "#5a606b"; ctx.font = `400 34px "Segoe UI",sans-serif`; ctx.letterSpacing = "6px"; ctx.fillText(sub, 86, 186);
  }).tex;
}

/** City view outside the windows: sky gradient + layered skyline silhouettes; lights at night. */
export function skylineBackdrop(atmo: Atmosphere) {
  return canvasTexture(2048, 512, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    if (atmo === "night") { sky.addColorStop(0, "#050914"); sky.addColorStop(1, "#1a2440"); }
    else if (atmo === "golden") { sky.addColorStop(0, "#5f7fae"); sky.addColorStop(0.6, "#f0b27a"); sky.addColorStop(1, "#f6d3a2"); }
    else { sky.addColorStop(0, "#6fa2d8"); sky.addColorStop(1, "#d7e6f2"); }
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    // distant hills
    ctx.fillStyle = atmo === "night" ? "#0a0f1a" : atmo === "golden" ? "#7d6a6a" : "#8aa0a8";
    ctx.beginPath(); ctx.moveTo(0, h * 0.72); for (let x = 0; x <= w; x += 32) ctx.lineTo(x, h * 0.7 - Math.sin(x * 0.004) * 18 - Math.sin(x * 0.013) * 8); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fill();
    let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const layer of [0, 1]) {
      const base = h * (0.78 + layer * 0.08);
      ctx.fillStyle = atmo === "night" ? (layer ? "#0b0e16" : "#121828") : layer ? "#3c4148" : "#626a73";
      for (let x = 0; x < w;) {
        const bw = 20 + r() * 60, bh = 20 + r() * (layer ? 120 : 200);
        ctx.fillRect(x, base - bh, bw, bh + h);
        if (atmo !== "morning") { ctx.fillStyle = "rgba(255,214,150,0.75)"; for (let k = 0; k < bh / 9; k++) if (r() > 0.55) ctx.fillRect(x + 3 + r() * (bw - 8), base - bh + 4 + k * 9, 3, 2); ctx.fillStyle = atmo === "night" ? (layer ? "#0b0e16" : "#121828") : layer ? "#3c4148" : "#626a73"; }
        x += bw + r() * 6;
      }
    }
  }).tex;
}

/** Reusable chair parts rendered with instancing (efficient even for 120-seat auditoria). */
function chairInstances(kit: StyleKit, seats: Seat[], kind: "office" | "theatre" | "lounge") {
  const g = new THREE.Group();
  const n = seats.length;
  const seatGeo = kind === "lounge" ? new THREE.BoxGeometry(0.9, 0.42, 0.85) : new THREE.BoxGeometry(0.52, 0.09, 0.5);
  const backGeo = kind === "lounge" ? new THREE.BoxGeometry(0.9, 0.55, 0.2) : new THREE.BoxGeometry(0.5, kind === "theatre" ? 0.7 : 0.6, 0.07);
  const baseGeo = kind === "office" ? new THREE.CylinderGeometry(0.035, 0.035, 0.42, 6) : new THREE.BoxGeometry(kind === "theatre" ? 0.06 : 0.86, kind === "theatre" ? 0.45 : 0.06, 0.5);
  const footGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.03, 10);
  const parts: [THREE.BufferGeometry, THREE.Material, (m: THREE.Matrix4) => void][] = [
    [seatGeo, kit.chair, (m) => m.makeTranslation(0, kind === "lounge" ? 0.21 : 0.46, 0)],
    [backGeo, kit.chair, (m) => m.makeTranslation(0, kind === "lounge" ? 0.62 : kind === "theatre" ? 0.85 : 0.8, kind === "lounge" ? 0.38 : 0.24).multiply(new THREE.Matrix4().makeRotationX(kind === "lounge" ? 0 : -0.1))],
    [baseGeo, kit.chairFrame, (m) => m.makeTranslation(0, kind === "office" ? 0.22 : kind === "theatre" ? 0.22 : 0.03, 0)],
  ];
  if (kind === "office") parts.push([footGeo, kit.chairFrame, (m) => m.makeTranslation(0, 0.02, 0)]);
  const M = new THREE.Matrix4(), L = new THREE.Matrix4();
  for (const [geo, mat, local] of parts) {
    const im = new THREE.InstancedMesh(geo, mat, n);
    seats.forEach((s, i) => { local(L); M.makeRotationY(s.rotY).setPosition(s.pos.x, s.pos.y, s.pos.z); im.setMatrixAt(i, M.clone().multiply(L)); });
    im.castShadow = true; im.receiveShadow = true;
    g.add(im);
  }
  return g;
}

const facing = (from: THREE.Vector3, to: THREE.Vector3) => Math.atan2(from.x - to.x, from.z - to.z);

export function buildRoom(room: RoomDef, atmo: Atmosphere, opts: { shadows: boolean; title?: string }): BuiltRoom {
  const [W, D, H] = room.size;
  const kit = styleKit(room.style, room.size);
  const group = new THREE.Group();
  const add = (m: THREE.Object3D, shadow = true) => { m.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = shadow; o.receiveShadow = true; } }); group.add(m); return m; };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return add(m); };

  // --- Shell
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), kit.floor); floor.rotation.x = -Math.PI / 2; add(floor, false);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), kit.ceiling); ceil.rotation.x = Math.PI / 2; ceil.position.y = H; add(ceil, false);
  box(W, H, 0.2, kit.accentWall, 0, H / 2, -D / 2 - 0.1); // front (screen) wall
  box(W, H, 0.2, kit.wall, 0, H / 2, D / 2 + 0.1); // back wall
  box(0.2, H, D, kit.wall, -W / 2 - 0.1, H / 2, 0); // left wall
  if (kit.windowWall) {
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(D * 3.2, D * 0.8), new THREE.MeshBasicMaterial({ map: skylineBackdrop(atmo), toneMapped: false, fog: false }));
    backdrop.position.set(W / 2 + D * 0.9, H * 0.55, 0); backdrop.rotation.y = -Math.PI / 2; group.add(backdrop);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(D, H), kit.glass); glass.position.set(W / 2, H / 2, 0); glass.rotation.y = -Math.PI / 2; group.add(glass);
    for (let z = -D / 2; z <= D / 2 + 0.01; z += D / Math.round(D / 2.4)) box(0.08, H, 0.08, kit.trim, W / 2, H / 2, z);
    box(0.25, 0.1, D, kit.trim, W / 2, 0.05, 0);
  } else box(0.2, H, D, kit.wall, W / 2 + 0.1, H / 2, 0);
  // skirting + ceiling coves
  box(W, 0.08, 0.03, kit.trim, 0, 0.04, D / 2 - 0.01);
  // Linear ceiling lights
  const lightRows = Math.max(1, Math.round(W / 4));
  for (let i = 0; i < lightRows; i++) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.12, D * 0.7), kit.light); l.rotation.x = Math.PI / 2; l.position.set(-W / 2 + ((i + 0.5) * W) / lightRows, H - 0.01, 0); group.add(l); }

  // --- Lighting (kept to three lights for mobile GPUs)
  group.add(new THREE.HemisphereLight("#ffffff", "#3a3430", kit.ambient));
  const key = new THREE.DirectionalLight(kit.lightColor, 1.6);
  key.position.set(W * 0.3, H * 3, D * 0.4); key.castShadow = opts.shadows;
  if (opts.shadows) { const c = key.shadow.camera; const s = Math.max(W, D) * 0.7; c.left = -s; c.right = s; c.top = s; c.bottom = -s; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005; }
  group.add(key, key.target);
  const fill = new THREE.PointLight(kit.lightColor, 18, Math.max(W, D) * 1.4, 1.6); fill.position.set(0, H - 0.4, 0); group.add(fill);

  // --- Presentation screen on the front wall
  const sw = Math.min(W * 0.5, 9 + (room.template === "theatre" ? 6 : 0)), sh = (sw * 9) / 16;
  const screenY = room.template === "theatre" ? Math.max(sh / 2 + 1.4, H * 0.55) : Math.min(H - sh / 2 - 0.3, 1.25 + sh / 2);
  box(sw + 0.24, sh + 0.24, 0.08, new THREE.MeshStandardMaterial({ color: "#0c0d10", metalness: 0.6, roughness: 0.3 }), 0, screenY, -D / 2 + 0.05);
  const idle = idleScreen(room, opts.title);
  const screenMat = new THREE.MeshBasicMaterial({ map: idle, toneMapped: false });
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), screenMat);
  screenMesh.position.set(0, screenY, -D / 2 + 0.1); group.add(screenMesh);
  screenMesh.name = "screen";
  // Branded back wall sign
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), new THREE.MeshBasicMaterial({ map: signTex(room.name.toUpperCase().slice(0, 26), "VENUSHQ · " + (room.floor === 0 ? "G" : `LEVEL ${room.floor}`), room.style !== "glass" && room.style !== "minimal"), toneMapped: false }));
  sign.position.set(-W / 2 + 2.2, 2.1, D / 2 - 0.01); sign.rotation.y = Math.PI; group.add(sign);

  // --- Furniture by template
  const seats: Seat[] = [];
  const cap = room.capacity;
  const tableTop = (geo: THREE.BufferGeometry, y = 0.74) => { const m = new THREE.Mesh(geo, kit.table); m.position.y = y; add(m); return m; };
  const center = new THREE.Vector3(0, 0, room.template === "theatre" || room.template === "classroom" ? 0 : D * 0.05);
  let chairKind: "office" | "theatre" | "lounge" = "office";

  switch (room.template) {
    case "oval": case "round": case "war-room": case "rect": {
      const round = room.template === "round";
      const rx = round ? Math.min(W, D) * 0.2 : Math.min(W * 0.17, 1.6), rz = round ? rx : Math.min(D * 0.3, Math.max(2, cap * 0.36));
      const top = room.template === "oval" || round
        ? new THREE.CylinderGeometry(1, 1, 0.06, 64).scale(rx, 1, rz)
        : new THREE.BoxGeometry(rx * 2, 0.06, rz * 2);
      tableTop(top).position.add(center);
      const edge = new THREE.Mesh(room.template === "oval" || round ? new THREE.CylinderGeometry(1, 1, 0.03, 64).scale(rx + 0.01, 1, rz + 0.01) : new THREE.BoxGeometry(rx * 2 + 0.02, 0.03, rz * 2 + 0.02), kit.tableEdge);
      edge.position.copy(center).setY(0.7); add(edge);
      const base = new THREE.Mesh(new THREE.BoxGeometry(rx * 0.6, 0.68, rz * 1.2), kit.chairFrame); base.position.copy(center).setY(0.34); add(base);
      if (room.template === "war-room") {
        for (const side of [-1, 1]) for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.5), new THREE.MeshBasicMaterial({ map: signTex(["DELIVERY", "RISKS", "MILESTONES"][i], "STATUS BOARD"), toneMapped: false })); s.position.set(side * (W / 2 - 0.02), 1.9, -D / 3 + i * (D / 3)); s.rotation.y = -side * Math.PI / 2; group.add(s); }
      }
      // seats around the perimeter, leaving the screen end open
      const perim: THREE.Vector3[] = [];
      const pad = 0.65;
      if (room.template === "rect" || room.template === "war-room") {
        const perSide = Math.max(1, Math.floor((cap - 1) / 2));
        for (let i = 0; i < perSide; i++) { const z = center.z - rz + ((i + 0.5) * 2 * rz) / perSide; perim.push(new THREE.Vector3(center.x - rx - pad, 0, z), new THREE.Vector3(center.x + rx + pad, 0, z)); }
        perim.unshift(new THREE.Vector3(center.x, 0, center.z + rz + pad));
      } else {
        const gap = 0.55; // radians left open towards the screen
        for (let i = 0; i < cap; i++) { const a = Math.PI / 2 + gap + (i / Math.max(1, cap - 1)) * (Math.PI * 2 - 2 * gap); perim.push(new THREE.Vector3(center.x + Math.cos(a) * (rx + pad), 0, center.z + Math.sin(a) * (rz + pad))); }
        perim.sort((a, b) => b.z - a.z || a.x - b.x);
      }
      for (const p of perim.slice(0, cap)) seats.push({ pos: p, rotY: facing(p, new THREE.Vector3(center.x, 0, p.z)) });
      // seat facing for oval/round: towards the table centre
      if (room.template === "oval" || round) seats.forEach((s) => { s.rotY = facing(s.pos, center); });
      break;
    }
    case "u-shape": {
      const uw = W * 0.55, ud = D * 0.5, t = 0.8, z0 = D * 0.12;
      tableTop(new THREE.BoxGeometry(uw, 0.06, t)).position.set(0, 0.74, z0 + ud / 2);
      tableTop(new THREE.BoxGeometry(t, 0.06, ud)).position.set(-uw / 2 + t / 2, 0.74, z0);
      tableTop(new THREE.BoxGeometry(t, 0.06, ud)).position.set(uw / 2 - t / 2, 0.74, z0);
      const per = Math.max(2, Math.floor(cap / 3));
      for (let i = 0; i < per; i++) seats.push({ pos: new THREE.Vector3(-uw / 2 + ((i + 0.5) * uw) / per, 0, z0 + ud / 2 + 0.75), rotY: 0 });
      for (const side of [-1, 1]) for (let i = 0; i < Math.ceil((cap - per) / 2); i++) seats.push({ pos: new THREE.Vector3(side * (uw / 2 + 0.35), 0, z0 + ud / 2 - 0.9 - (i * (ud - 1)) / Math.max(1, (cap - per) / 2)), rotY: side * Math.PI / 2 });
      seats.forEach((s) => { s.rotY = facing(s.pos, new THREE.Vector3(0, 0, z0 - ud * 0.2)); });
      seats.splice(cap);
      break;
    }
    case "classroom": {
      const perRow = Math.min(8, Math.max(4, Math.round(W / 1.8))) & ~1;
      const rows = Math.ceil(cap / perRow);
      const rowGap = Math.min(1.7, (D * 0.65) / rows);
      for (let r = 0; r < rows; r++) {
        const z = -D / 2 + 3.4 + r * rowGap;
        for (const side of [-1, 1]) tableTop(new THREE.BoxGeometry(W * 0.36, 0.05, 0.55)).position.set(side * W * 0.22, 0.74, z);
        for (let c = 0; c < perRow && seats.length < cap; c++) { const half = c < perRow / 2 ? -1 : 1; const idx = c % (perRow / 2); const x = half * W * 0.22 + (idx - (perRow / 4 - 0.5)) * ((W * 0.34) / (perRow / 2)); seats.push({ pos: new THREE.Vector3(x, 0, z + 0.6), rotY: 0 }); }
      }
      box(0.6, 1.1, 0.5, kit.chairFrame, W * 0.3, 0.55, -D / 2 + 1.6); // lectern
      break;
    }
    case "theatre": {
      chairKind = "theatre";
      box(W * 0.7, 0.5, 3, kit.accentWall, 0, 0.25, -D / 2 + 1.6); // stage
      const perRow = Math.max(8, Math.round(W / 0.75));
      const rows = Math.ceil(cap / Math.min(perRow, cap));
      const start = -D / 2 + 5.5, gap = Math.min(1.1, (D - 7) / rows);
      for (let r = 0; r < rows; r++) {
        const y = r * 0.32, z = start + r * gap;
        const n = Math.min(perRow, cap - seats.length);
        if (r > 0) box(W * 0.94, y, gap, kit.floor, 0, y / 2, z);
        for (let c = 0; c < n; c++) { const x = (c - (n - 1) / 2) * (W * 0.86 / perRow); const curve = (x * x) / (W * 6); seats.push({ pos: new THREE.Vector3(x, y, z - curve), rotY: facing(new THREE.Vector3(x, 0, z), new THREE.Vector3(0, 0, -D)) }); }
      }
      break;
    }
    case "studio": {
      const pods = Math.ceil(cap / 4);
      for (let p = 0; p < pods; p++) {
        const cx = (p % 2 ? 1 : -1) * W * 0.22, cz = -D * 0.15 + Math.floor(p / 2) * 3.4;
        tableTop(new THREE.CylinderGeometry(0.75, 0.75, 0.05, 32)).position.set(cx, 0.74, cz);
        for (let k = 0; k < 4 && seats.length < cap; k++) { const a = (k / 4) * Math.PI * 2 + Math.PI / 4; const pos = new THREE.Vector3(cx + Math.cos(a) * 1.25, 0, cz + Math.sin(a) * 1.25); seats.push({ pos, rotY: facing(pos, new THREE.Vector3(cx, 0, cz)) }); }
      }
      const board = new THREE.Mesh(new THREE.PlaneGeometry(D * 0.6, 1.8), new THREE.MeshStandardMaterial({ color: "#efe9dc" })); board.position.set(-W / 2 + 0.02, 1.6, 0); board.rotation.y = Math.PI / 2; group.add(board);
      for (let i = 0; i < 14; i++) { const n = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), new THREE.MeshStandardMaterial({ color: ["#f4d35e", "#ee964b", "#6fb3a8", "#f6f1e9"][i % 4] })); n.position.set(-W / 2 + 0.03, 1.1 + (i % 3) * 0.45, -D * 0.25 + Math.floor(i / 3) * 0.6 + (i % 2) * 0.1); n.rotation.y = Math.PI / 2; group.add(n); }
      break;
    }
    case "lounge": {
      chairKind = "lounge";
      tableTop(new THREE.CylinderGeometry(0.6, 0.6, 0.06, 32), 0.42).position.z = 0;
      const n = Math.max(2, cap);
      for (let i = 0; i < n; i++) { const a = Math.PI / 2 + (i / n) * Math.PI * 2 + (n === 4 ? Math.PI / 4 : 0); const pos = new THREE.Vector3(Math.cos(a) * 1.7, 0, Math.sin(a) * 1.7 + 0.3); seats.push({ pos, rotY: facing(pos, new THREE.Vector3(0, 0, 0.3)) }); }
      break;
    }
    case "interview": {
      tableTop(new THREE.BoxGeometry(2.6, 0.06, 1)).position.set(0, 0.74, 0);
      const panel = [new THREE.Vector3(0, 0, -0.95), new THREE.Vector3(-0.85, 0, -0.95), new THREE.Vector3(0.85, 0, -0.95)];
      seats.push({ pos: new THREE.Vector3(0, 0, 0.95), rotY: Math.PI }, ...panel.map((p) => ({ pos: p, rotY: 0 })));
      seats.forEach((s) => { s.rotY = facing(s.pos, new THREE.Vector3(s.pos.x, 0, 0)); });
      seats.splice(cap);
      break;
    }
  }
  add(chairInstances(kit, seats, chairKind));

  // Plants in the corners
  const potGeo = new THREE.CylinderGeometry(0.28, 0.22, 0.6, 16), leafGeo = new THREE.IcosahedronGeometry(0.5, 0);
  const potMat = new THREE.MeshStandardMaterial({ color: "#2a2a2c", roughness: 0.6 }), leafMat = new THREE.MeshStandardMaterial({ color: "#3e6b35", flatShading: true });
  for (const [x, z] of [[-W / 2 + 0.6, -D / 2 + 0.6], [-W / 2 + 0.6, D / 2 - 0.6], [W / 2 - 0.7, D / 2 - 0.6]]) {
    const pot = new THREE.Mesh(potGeo, potMat); pot.position.set(x, 0.3, z); add(pot);
    const leaf = new THREE.Mesh(leafGeo, leafMat); leaf.position.set(x, 1.05, z); leaf.scale.set(1, 1.4, 1); add(leaf);
  }

  const eyeH = 1.2;
  const views = {
    overview: { pos: new THREE.Vector3(W * 0.42, H * 0.92, D * 0.5), look: new THREE.Vector3(0, 0.6, -D * 0.05) },
    screen: { pos: new THREE.Vector3(0, screenY, -D / 2 + sw * 0.95 + 0.5), look: new THREE.Vector3(0, screenY, -D / 2) },
  };
  if (room.template === "theatre") views.overview.pos.set(W * 0.3, H * 0.75, D * 0.48);
  const seatView = (i: number): View => {
    const s = seats[i % Math.max(1, seats.length)];
    if (!s) return views.overview;
    const back = new THREE.Vector3(Math.sin(s.rotY), 0, Math.cos(s.rotY)).multiplyScalar(1.5);
    const pos = s.pos.clone().add(back).setY(s.pos.y + eyeH + 0.75);
    // keep the camera inside the room (shallow rooms would otherwise put it behind the back wall)
    pos.x = THREE.MathUtils.clamp(pos.x, -W / 2 + 0.35, W / 2 - 0.35);
    pos.z = THREE.MathUtils.clamp(pos.z, -D / 2 + 0.35, D / 2 - 0.35);
    pos.y = Math.min(pos.y, H - 0.4);
    return { pos, look: new THREE.Vector3(0, screenY * 0.8, -D / 2) };
  };

  let currentAspect = 16 / 9;
  return {
    group, seats, views, seatView, screenMesh,
    setScreen(tex, aspect = 16 / 9) {
      screenMat.map = tex ?? idle; screenMat.needsUpdate = true;
      if (aspect !== currentAspect) {
        // letterbox inside the 16:9 frame
        const fit = aspect > 16 / 9 ? [1, (16 / 9) / aspect] : [aspect / (16 / 9), 1];
        screenMesh.scale.set(fit[0], fit[1], 1); currentAspect = aspect;
      }
      if (!tex) { screenMesh.scale.set(1, 1, 1); currentAspect = 16 / 9; }
    },
    update() {},
  };
}
