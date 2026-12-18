import * as THREE from "three";
import type { Avatar } from "../../lib/prefs";
import { J, createSkeleton, type BoneName, type Rig } from "./skeleton";

/** Which bones move a vertex: one bone, or two with the weight of the second. */
type Skin = BoneName | ((x: number, y: number, z: number) => [BoneName, BoneName, number]);
type Hex = string | THREE.Color;

const sstep = (e0: number, e1: number, v: number) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

/** Collects coloured, skinned parts and merges them into one geometry, so a whole character is a single draw call. */
class Parts {
  private pos: number[] = []; private nrm: number[] = []; private col: number[] = [];
  private si: number[] = []; private sw: number[] = []; private idx: number[] = [];
  constructor(private index: Record<BoneName, number>) {}

  add(geo: THREE.BufferGeometry, colour: Hex, skin: Skin, m?: THREE.Matrix4) {
    if (m) geo.applyMatrix4(m);
    const c = colour instanceof THREE.Color ? colour : new THREE.Color(colour);
    const p = geo.getAttribute("position"), n = geo.getAttribute("normal");
    const base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      this.pos.push(x, y, z); this.nrm.push(n.getX(i), n.getY(i), n.getZ(i)); this.col.push(c.r, c.g, c.b);
      if (typeof skin === "string") { this.si.push(this.index[skin], 0, 0, 0); this.sw.push(1, 0, 0, 0); }
      else { const [a, b, w] = skin(x, y, z); this.si.push(this.index[a], this.index[b], 0, 0); this.sw.push(1 - w, w, 0, 0); }
    }
    const ix = geo.getIndex();
    const tri: number[] = [];
    if (ix) for (let i = 0; i < ix.count; i++) tri.push(ix.getX(i)); else for (let i = 0; i < p.count; i++) tri.push(i);
    // Keep triangle winding in step with the normals (lathes and mirrored parts can come out reversed).
    let flip = false;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
    for (let i = 0; i + 2 < tri.length; i += 3) {
      A.fromBufferAttribute(p, tri[i]); B.fromBufferAttribute(p, tri[i + 1]); C.fromBufferAttribute(p, tri[i + 2]);
      B.sub(A); C.sub(A); B.cross(C);
      if (B.lengthSq() < 1e-14) continue;
      N.fromBufferAttribute(n, tri[i]);
      flip = B.dot(N) < 0; break;
    }
    for (let i = 0; i + 2 < tri.length; i += 3) this.idx.push(base + tri[i], base + tri[flip ? i + 2 : i + 1], base + tri[flip ? i + 1 : i + 2]);
    geo.dispose();
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    return g;
  }
  get triangles() { return this.idx.length / 3; }
}

export interface PersonaBody {
  rig: Rig;
  mesh: THREE.SkinnedMesh;
  /** Body scale: the reference body is 1.78 m; the female persona is 1.65 m. */
  scale: number;
  /** Height of the top of the head (hair included) above the feet, before scaling. */
  top: number;
  triangles: number;
  /** Distance from the spine to the surface of the clothing at height `y` and offset `x`: `shirt` is the top, `coat` the outerwear. */
  surface: { shirt: (y: number, x: number) => number; coat: (y: number, x: number) => number };
}

/** Builds one blueprint persona, dressed as the user chose, as a single skinned mesh on a full skeleton. */
export function buildBody(a: Avatar, detail: "low" | "high"): PersonaBody {
  const f = a.persona === "female";
  const w = a.build === "slim" ? 0.93 : a.build === "broad" ? 1.1 : 1;
  const hi = detail === "high";
  const RT = hi ? 14 : 10, RL = hi ? 10 : 7, RS = hi ? 12 : 8; // radial segments: torso, limbs, spheres
  const sh = (f ? 0.162 : 0.192) * w;
  const rig = createSkeleton(sh);
  const P = new Parts(rig.index);

  // Colours
  const skin = new THREE.Color(a.skin), hair = new THREE.Color(a.hair);
  const top = new THREE.Color(a.outfit), outer = new THREE.Color(a.outerColor), bottom = new THREE.Color(a.bottomColor);
  const shoe = new THREE.Color(a.shoeColor), accent = new THREE.Color(a.accent);
  const shade = (c: THREE.Color, k: number) => c.clone().multiplyScalar(k);
  const lift = (c: THREE.Color, k: number) => c.clone().lerp(new THREE.Color("#ffffff"), k);
  const dark = new THREE.Color("#0d0e11"), white = new THREE.Color("#f4f4f2"), silver = new THREE.Color("#c9ced6");
  const lip = skin.clone().lerp(new THREE.Color("#7c2f33"), f ? 0.55 : 0.35);
  const hasOuter = a.outer !== "none";

  const sphere = (r: number, colour: Hex, bone: Skin, m: THREE.Matrix4, ws = RS, hs = Math.max(5, Math.round(RS * 0.65))) => P.add(new THREE.SphereGeometry(r, ws, hs), colour, bone, m);
  const box = (sx: number, sy: number, sz: number, colour: Hex, bone: Skin, m: THREE.Matrix4) => P.add(new THREE.BoxGeometry(sx, sy, sz), colour, bone, m);
  /** A surface of revolution through [radius, height] rings, optionally squashed front-to-back. */
  const lathe = (rings: [number, number][], seg: number, colour: Hex, bone: Skin, o: { x?: number; z?: number; sz?: number; phiStart?: number; phiLength?: number } = {}) =>
    P.add(new THREE.LatheGeometry(rings.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0005), y)), seg, o.phiStart ?? 0, o.phiLength ?? Math.PI * 2), colour, bone, M(o.x ?? 0, 0, o.z ?? 0, 0, 0, 0, 1, 1, o.sz ?? 1));

  // ---- Torso -------------------------------------------------------------------------------
  const DZ = f ? 0.63 : 0.66; // torso depth as a fraction of its width
  const profile: [number, number][] = f
    ? [[0.875, 0.03], [0.895, 0.115], [0.94, 0.166], [1.0, 0.152], [1.08, 0.12], [1.2, 0.136], [1.3, 0.156], [1.4, 0.15], [1.445, 0.126], [1.475, 0.082], [1.495, 0.05]]
    : [[0.875, 0.03], [0.895, 0.11], [0.94, 0.156], [1.0, 0.152], [1.08, 0.148], [1.2, 0.16], [1.32, 0.176], [1.4, 0.18], [1.445, 0.156], [1.475, 0.098], [1.495, 0.056]];
  const prof = (y: number) => {
    const p = profile;
    if (y <= p[0][0]) return p[0][1] * w;
    for (let i = 1; i < p.length; i++) if (y <= p[i][0]) { const t = (y - p[i - 1][0]) / (p[i][0] - p[i - 1][0]); return (p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t) * w; }
    return p[p.length - 1][1] * w;
  };
  const torsoSkin: Skin = (_x, y) => (y < 1.12 ? ["hips", "spine", sstep(0.96, 1.08, y)] : ["spine", "chest", sstep(1.14, 1.26, y)]);
  /** Rings of the torso profile between two heights, pushed out by `pad` (for clothing layers). */
  const band = (y0: number, y1: number, pad = 0): [number, number][] => {
    const ys = [y0, ...profile.map((p) => p[0]).filter((y) => y > y0 + 0.004 && y < y1 - 0.004), y1];
    const out: [number, number][] = [];
    for (let i = 0; i < ys.length; i++) { out.push([prof(ys[i]) + pad, ys[i]]); if (i < ys.length - 1 && ys[i + 1] - ys[i] > 0.07) out.push([prof((ys[i] + ys[i + 1]) / 2) + pad, (ys[i] + ys[i + 1]) / 2]); }
    return out;
  };
  const waistY = f ? 1.05 : 1.02, cropY = 1.17;
  lathe(band(0.875, waistY), RT, bottom, torsoSkin, { sz: DZ });
  lathe(band(waistY, cropY), RT, a.top === "crop" ? skin : top, torsoSkin, { sz: DZ });
  lathe(band(cropY, 1.495), RT, top, torsoSkin, { sz: DZ });
  if (a.bottoms !== "joggers") { // belt and buckle
    lathe([[prof(waistY - 0.018) + 0.005, waistY - 0.018], [prof(waistY + 0.016) + 0.005, waistY + 0.016]], RT, dark, torsoSkin, { sz: DZ + 0.01 });
    box(0.024, 0.022, 0.008, shade(silver, 0.75), "hips", M(0, waistY, -(prof(waistY) + 0.006) * (DZ + 0.01)));
  } else lathe([[prof(waistY - 0.02) + 0.004, waistY - 0.02], [prof(waistY + 0.012) + 0.004, waistY + 0.012]], RT, shade(bottom, 0.82), torsoSkin, { sz: DZ + 0.01 });
  if (a.top === "polo") { // collar and placket
    P.add(new THREE.TorusGeometry(0.062, 0.016, 6, RT), lift(top, 0.08), "chest", M(0, 1.478, -0.004, Math.PI / 2 - 0.25, 0, 0, 1, 0.95, 1));
    box(0.022, 0.1, 0.004, lift(top, 0.1), "chest", M(0, 1.4, -prof(1.4) * DZ - 0.001, 0.12));
  }

  // ---- Outerwear ---------------------------------------------------------------------------
  const PAD = 0.02, DZO = DZ + 0.05;
  if (hasOuter) {
    const gap = a.outer === "jacket" ? 0.44 : 0;
    const shell = { sz: DZO, phiStart: Math.PI + gap, phiLength: Math.PI * 2 - gap * 2 };
    lathe(band(0.985, 1.48, PAD), RT, outer, torsoSkin, shell);
    lathe([[prof(0.955) + PAD + 0.003, 0.955], [prof(0.99) + PAD + 0.003, 0.99]], RT, a.outer === "jacket" ? accent : shade(outer, 0.85), torsoSkin, shell); // hem band
    // hood resting on the shoulders, and the collar around the neck
    sphere(0.1, outer, "chest", M(0, 1.468, 0.082, 0.25, 0, 0, 1.2 * w, 0.62, 0.72));
    P.add(new THREE.TorusGeometry(0.078, 0.024, 6, RT), outer, "chest", M(0, 1.478, 0.004, Math.PI / 2 - 0.22, 0, 0, 1.05, 0.95, 1));
    if (a.outer === "hoodie") {
      box(0.2 * w, 0.085, 0.02, shade(outer, 0.9), "spine", M(0, 1.075, -(prof(1.075) + PAD) * DZO - 0.004));
      for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.004, 0.004, 0.1, 5), lift(outer, 0.5), "chest", M(s * 0.03, 1.4, -(prof(1.4) + PAD) * DZO - 0.004, 0.1));
    } else {
      // jacket: zip edges, and the accent panels from the blueprint
      for (const s of [-1, 1]) {
        const r = prof(1.22) + PAD + 0.002;
        box(0.004, 0.46, 0.004, shade(silver, 0.6), torsoSkin, M(s * Math.sin(gap) * r, 1.23, Math.cos(Math.PI + gap) * r * DZO));
        box(0.012, 0.16, 0.05, accent, "chest", M(s * (prof(1.3) + PAD + 0.002), 1.3, 0.0, 0, 0, 0, 1, 1, 1));
      }
    }
  }

  // ---- Arms --------------------------------------------------------------------------------
  const armK = (f ? 0.84 : 1) * (0.9 + w * 0.1);
  const SY = J.shoulder, EY = J.elbow, WY = J.wrist;
  for (const [s, side] of [["L", -1], ["R", 1]] as const) {
    const x = side * sh;
    const bend: Skin = (_x, y) => [`upperArm${s}`, `foreArm${s}`, sstep(EY + 0.045, EY - 0.045, y)];
    const rU = 0.05 * armK, rE = 0.041 * armK, rW = 0.031 * armK;
    const sleeve = (p: number): [number, number][] => [[rU + p, SY - 0.004], [rU * 0.97 + p, SY - 0.08], [rE * 1.05 + p, EY + 0.09], [rE + p, EY], [rE * 0.95 + p * 0.9, EY - 0.07], [rW * 1.1 + p, WY + 0.08], [rW + p * 0.9, WY + 0.005]];
    lathe(sleeve(0), RL, skin, bend, { x });
    if (hasOuter) {
      const p = 0.014;
      lathe(sleeve(p).map(([r, y], i, all): [number, number] => (i === all.length - 1 ? [r, WY + 0.03] : [r, y])), RL, outer, bend, { x });
      lathe([[rW + p + 0.003, WY + 0.015], [rW + p + 0.003, WY + 0.055]], RL, a.outer === "jacket" ? accent : shade(outer, 0.85), `foreArm${s}`, { x }); // cuff
      if (a.outer === "jacket") lathe([[rU + p + 0.002, SY - 0.14], [rU + p + 0.002, SY - 0.105]], RL, accent, `upperArm${s}`, { x });
      sphere(rU + p, outer, `upperArm${s}`, M(x, SY - 0.004, 0));
    } else {
      const end = SY - (a.top === "crop" || f ? 0.1 : 0.14), p = 0.008;
      lathe([[rU + p, SY - 0.004], [rU + p, SY - 0.06], [rU + p + 0.002, end]], RL, top, `upperArm${s}`, { x });
      if (a.top === "polo") lathe([[rU + p + 0.004, end], [rU + p + 0.004, end + 0.018]], RL, accent, `upperArm${s}`, { x });
      sphere(rU + p, top, `upperArm${s}`, M(x, SY - 0.004, 0));
    }
    // hand: palm, fingers and thumb
    sphere(0.034 * armK, skin, `foreArm${s}`, M(x, WY - 0.028, -0.004, 0, 0, 0, 0.62, 1.05, 1));
    sphere(0.03 * armK, skin, `foreArm${s}`, M(x, WY - 0.074, -0.008, 0, 0, 0, 0.55, 1.15, 0.9));
    sphere(0.014 * armK, skin, `foreArm${s}`, M(x, WY - 0.042, -0.036, 0.5, 0, 0, 0.9, 1.7, 0.9), 8, 6);
    if (a.watch && s === "L") {
      const r = rW + (hasOuter ? 0.002 : 0.005);
      lathe([[r, WY - 0.005], [r, WY + 0.015]], RL, dark, "foreArmL", { x });
      box(0.012, 0.03, 0.03, shade(silver, 0.5), "foreArmL", M(x - r, WY + 0.005, 0));
    }
  }

  // ---- Legs --------------------------------------------------------------------------------
  const fit = a.bottoms === "cargo" ? 0.017 : a.bottoms === "joggers" ? 0.012 : 0.006;
  const rT = (f ? 0.089 : 0.084) * w + fit, rK = 0.06 * w + fit, rA = 0.043 * w;
  const cuffed = a.bottoms !== "jeans";
  for (const [s, side] of [["L", -1], ["R", 1]] as const) {
    const x = side * J.hipX;
    const knee: Skin = (_x, y) => [`thigh${s}`, `shin${s}`, sstep(J.knee + 0.06, J.knee - 0.06, y)];
    const hem = cuffed ? 0.145 : 0.105, rH = cuffed ? rA + 0.014 : rA + 0.02;
    lathe([[rT * 0.86, 0.975], [rT, 0.94], [rT, 0.88], [rT * 0.93, 0.74], [rK * 1.08, 0.6], [rK, J.knee], [rK * 0.97, 0.42], [(rK + rH) / 2 + (cuffed ? 0.006 : 0), 0.28], [rH + (cuffed ? 0.012 : 0), hem + 0.03], [rH, hem]], RL, bottom, knee, { x });
    if (cuffed) lathe([[rA + 0.012, 0.118], [rA + 0.014, 0.15]], RL, shade(bottom, 0.8), `shin${s}`, { x });
    else lathe([[rH + 0.002, hem - 0.002], [rH + 0.002, hem + 0.016]], RL, lift(bottom, 0.18), `shin${s}`, { x });
    lathe([[rA * 0.95, 0.07], [rA, 0.16]], RL, a.shoes === "sneaker" ? white : skin, `shin${s}`, { x }); // sock or ankle
    if (a.bottoms === "cargo") {
      const px = x + side * (rT * 0.93 + (rK * 1.08 - rT * 0.93) * 0.55 - 0.004); // leg surface at pocket height
      box(0.022, 0.125, 0.1, shade(bottom, 0.9), `thigh${s}`, M(px, 0.66, 0.004));
      box(0.026, 0.034, 0.106, shade(bottom, 0.78), `thigh${s}`, M(px, 0.716, 0.004));
      box(0.006, 0.014, 0.022, accent, `thigh${s}`, M(px + side * 0.012, 0.71, -0.03));
    }
    // shoe
    const high = a.shoes === "hightop", foot: Skin = `foot${s}`;
    sphere(0.05, white, foot, M(x, 0.016, -0.058, 0, 0, 0, 1, 0.34, 2.75));                                   // sole
    sphere(0.05, shoe, foot, M(x, 0.056, -0.046, 0, 0, 0, 0.9, 0.86, 2.35));                                  // upper
    sphere(0.045, high ? white : lift(shoe, 0.12), foot, M(x, 0.046, -0.136, 0, 0, 0, 0.92, 0.66, 1.05));     // toe cap
    sphere(0.046, high ? dark : shade(shoe, 0.85), foot, M(x, 0.062, 0.044, 0, 0, 0, 0.94, 0.95, 0.75));      // heel
    box(0.04, 0.05, 0.018, high ? shade(shoe, 0.75) : white, foot, M(x, 0.104, -0.07, -0.6));                 // tongue
    if (high) { lathe([[0.05, 0.085], [0.053, 0.205]], RL, shoe, foot, { x, z: 0.004 }); lathe([[0.055, 0.19], [0.055, 0.212]], RL, dark, foot, { x, z: 0.004 }); }
    else lathe([[0.048, 0.08], [0.05, 0.118]], RL, shade(shoe, 0.9), foot, { x, z: 0.004 });
  }

  // ---- Neck and head -----------------------------------------------------------------------
  const nk = f ? 0.042 : 0.05;
  lathe([[nk * 1.1, 1.455], [nk, 1.5], [nk * 0.96, 1.59]], RL, skin, (_x, y) => ["chest", "neck", sstep(1.46, 1.5, y)]);
  // The head is one smooth egg: a sphere narrowed towards the chin, with the chin pushed forward.
  const HEAD = { y: 1.665, r: 0.104, up: 1.09, down: 1.2 };
  const fx = a.face === "round" ? 0.97 : a.face === "angular" ? 0.93 : 0.9;      // skull width
  const taper = a.face === "round" ? 0.12 : a.face === "angular" ? 0.15 : 0.27;  // how far the jaw narrows
  const low = (dy: number) => Math.pow(Math.max(0, -dy), a.face === "angular" ? 2.2 : 1.6);
  const headGeo = new THREE.SphereGeometry(1, RS + 6, RS);
  { const p = headGeo.getAttribute("position"), n = headGeo.getAttribute("normal"), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const dx = p.getX(i), dy = p.getY(i), dz = p.getZ(i), s = low(dy);
      const kx = fx * (1 - taper * s), ky = dy < 0 ? HEAD.down : HEAD.up, kz = 1 - (dz > 0 ? 0.3 : 0.05) * s;
      p.setXYZ(i, HEAD.r * dx * kx, HEAD.y + HEAD.r * dy * ky, HEAD.r * dz * kz - 0.014 * s);
      v.set(dx / kx, dy / ky, dz / kz).normalize(); n.setXYZ(i, v.x, v.y, v.z);
    } }
  /** Front surface of the face at height `y`, `x` off-centre. */
  const faceZ = (y: number, x = 0) => {
    const dy = (y - HEAD.y) / (HEAD.r * (y < HEAD.y ? HEAD.down : HEAD.up)), s = low(dy), dx = x / (HEAD.r * fx * (1 - taper * s));
    return -HEAD.r * Math.sqrt(Math.max(0, 1 - dy * dy - dx * dx)) * (1 - 0.05 * s) - 0.014 * s;
  };
  const MOUTH = 1.6055;
  // everything below the mouth at the front of the face follows the jaw, so the mouth opens when speaking
  P.add(headGeo, skin, (_x, y, z) => ["head", "jaw", sstep(MOUTH + 0.004, MOUTH - 0.012, y) * sstep(0.05, -0.01, z)]);
  for (const s of [-1, 1]) {
    const ex = s * 0.037, ez = faceZ(J.eye, 0.037) + 0.0105;
    sphere(0.0165, "#f3efe9", "head", M(ex, J.eye, ez, 0, 0, 0, 1.15, 0.8, 0.8), 10, 8);                       // eye
    sphere(0.0086, "#24150e", "head", M(ex, J.eye, ez - 0.009, 0, 0, 0, 1, 1, 0.6), 8, 6);                     // iris
    const lid = new THREE.SphereGeometry(0.0186, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2); lid.rotateX(0.5);
    P.add(lid, shade(skin, 0.92), "lids", M(ex, J.eye, ez, 0, 0, 0, 1.12, 1, 1));                              // eyelid
    box(0.032, 0.0065, 0.008, shade(hair, 0.9), "head", M(s * 0.038, 1.7, faceZ(1.7, 0.038) - 0.001, 0.15, 0, -s * 0.1)); // brow
    sphere(0.02, skin, "head", M(s * (HEAD.r * fx - 0.004), 1.66, 0.008, 0, 0, 0, 0.45, 1, 0.7), 8, 6);        // ear
    if (a.earrings) P.add(new THREE.TorusGeometry(0.016, 0.0022, 5, 14), silver, "head", M(s * (HEAD.r * fx), 1.626, 0.008, 0, Math.PI / 2, 0));
  }
  sphere(0.0145, shade(skin, 0.97), "head", M(0, 1.638, faceZ(1.638) - 0.005, 0, 0, 0, 1.3, 0.9, 1), 8, 6);    // nose
  sphere(0.011, skin, "head", M(0, 1.66, faceZ(1.66) - 0.001, 0, 0, 0, 0.85, 2.4, 0.8), 8, 6);                 // bridge
  sphere(0.02, "#1a0c0c", "head", M(0, MOUTH - 0.0005, faceZ(MOUTH) + 0.0055, 0, 0, 0, 0.92, 0.36, 0.3), 8, 6);   // inside of the mouth, hidden by the lips until the jaw drops
  sphere(0.02, lip, "head", M(0, MOUTH + 0.005, faceZ(MOUTH + 0.005) + 0.0035, 0, 0, 0, 1.12, 0.24, 0.3), 10, 6);  // upper lip
  sphere(0.02, lip, "jaw", M(0, MOUTH - 0.0045, faceZ(MOUTH - 0.0045) + 0.0035, 0, 0, 0, 1.0, 0.28, 0.3), 10, 6);  // lower lip
  if (a.glasses) {
    const gz = faceZ(J.eye, 0.037) - 0.011;
    for (const s of [-1, 1]) {
      P.add(new THREE.TorusGeometry(0.022, 0.003, 5, 16), dark, "head", M(s * 0.037, J.eye, gz));
      box(0.003, 0.003, 0.1, dark, "head", M(s * 0.066, J.eye + 0.004, gz + 0.05, 0, s * 0.28));
    }
    box(0.03, 0.003, 0.003, dark, "head", M(0, J.eye + 0.004, gz - 0.002));
  }

  // ---- Hair --------------------------------------------------------------------------------
  let topY = HEAD.y + HEAD.r * HEAD.up;
  /** Close-fitting hair over the scalp, reaching `reach` (0-1) of the way down, lower at the nape. */
  const scalp = (reach: number, tilt: number, thick: number) => {
    const g = new THREE.SphereGeometry(1, RS + 6, 6, 0, Math.PI * 2, 0, Math.PI * reach); g.rotateX(tilt); // tilt first, so the cap keeps the skull's shape
    const r = HEAD.r + thick; P.add(g, hair, "head", M(0, HEAD.y, 0.002, 0, 0, 0, r * fx, r * HEAD.up, r));
  };
  /** A point on the skull in direction (polar from the crown, azimuth from the back of the head). */
  const onSkull = (polar: number, az: number, out = 0) => new THREE.Vector3(Math.sin(polar) * Math.sin(az) * (HEAD.r * fx + out), HEAD.y + Math.cos(polar) * (HEAD.r * HEAD.up + out), Math.sin(polar) * Math.cos(az) * (HEAD.r + out));
  /** Hair that hangs below the jaw follows the head at its roots and the body at its ends. */
  const drape: Skin = (_x, y) => ["head", "chest", sstep(1.6, 1.47, y)];
  const strand = (pts: THREE.Vector3[], r: number) => P.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), hi ? 5 : 3, r * (hi ? 1 : 1.25), hi ? 4 : 3, false), hair, drape);
  const chestZ = (y: number) => (prof(y) + (hasOuter ? PAD : 0)) * (hasOuter ? DZO : DZ);
  if (a.hairStyle !== "bald") {
    const st = a.hairStyle;
    // reach and tilt set the hairline: high over the forehead, low at the nape
    if (st === "fade") scalp(0.38, 0.26, 0.004); else if (st === "afro" || st === "short") scalp(0.46, 0.44, st === "afro" ? 0.004 : 0.008); else scalp(0.51, 0.56, 0.007);
    if (st === "afro" && !a.cap) {
      // short curly high top: tight curls packed over the crown
      const n = hi ? 28 : 16;
      for (let i = 0; i < n; i++) {
        const polar = Math.acos(1 - (i + 0.5) / n * 0.62), az = i * 2.39996;
        const p = onSkull(polar, az, 0.01); p.y += 0.012 * Math.cos(polar); p.z += 0.006;
        sphere(hi ? 0.03 : 0.036, hair, "head", M(p.x, p.y, p.z), 6, 4);
        topY = Math.max(topY, p.y + 0.03);
      }
    }
    if (st === "bun" && !a.cap) { sphere(0.05, hair, "head", M(0, 1.782, 0.066)); topY = 1.832; }
    if (st === "long") {
      sphere(0.11, hair, drape, M(0, 1.57, 0.062, 0, 0, 0, 1.02 * fx, 1.75, 0.5));
      for (const s of [-1, 1]) sphere(0.03, hair, drape, M(s * (HEAD.r * fx - 0.006), 1.58, 0.012, 0, 0, 0, 0.8, 3.6, 1));
    }
    if (st === "braids") {
      // long box braids: the front ones fall over the shoulders, the rest down the back
      const n = hi ? 22 : 12;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1), az = (t - 0.5) * Math.PI * 1.56;       // around the head, leaving the face clear
        const front = Math.abs(az) > Math.PI * 0.52, s = Math.sign(az) || 1;
        const root = onSkull(Math.PI * 0.5, az, 0.008); root.y = 1.7 - Math.abs(Math.cos(az)) * 0.02;
        const mid = front ? new THREE.Vector3(s * (0.085 + 0.012 * (i % 3)), 1.5, -0.045) : new THREE.Vector3(Math.sin(az) * 0.12, 1.5, 0.075 + Math.cos(az) * 0.05);
        const endY = front ? 1.2 - 0.03 * (i % 3) : 1.14 - 0.035 * (i % 4);
        const end = front ? new THREE.Vector3(s * (0.07 + 0.016 * (i % 3)), endY, -chestZ(endY) - 0.012) : new THREE.Vector3(Math.sin(az) * 0.15, endY, chestZ(endY) * Math.max(0.55, Math.cos(az)) + 0.014);
        strand([root, new THREE.Vector3((root.x + mid.x) / 2 * 1.08, 1.6, (root.z + mid.z) / 2), mid, end], 0.0078);
      }
    }
    if (st === "ponytail") {
      // braids gathered high at the back and falling down the spine
      const tie = new THREE.Vector3(0, 1.775, 0.078);
      if (!a.cap) { sphere(0.032, hair, "head", M(tie.x, tie.y, tie.z)); P.add(new THREE.TorusGeometry(0.024, 0.006, 5, 10), accent, "head", M(0, 1.766, 0.094, 0.9)); topY = Math.max(topY, 1.807); }
      const n = hi ? 11 : 7;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1) - 0.5, endY = 1.16 - 0.04 * (i % 3);
        strand([a.cap ? new THREE.Vector3(u * 0.05, 1.66, 0.1) : tie.clone(), new THREE.Vector3(u * 0.07, 1.68, 0.15), new THREE.Vector3(u * 0.11, 1.48, 0.135), new THREE.Vector3(u * 0.14, endY, chestZ(endY) + 0.016)], 0.011);
      }
    }
  }
  if (a.cap) {
    const r = HEAD.r + 0.012, dome = new THREE.SphereGeometry(1, RS + 6, 5, 0, Math.PI * 2, 0, Math.PI * 0.5); dome.rotateX(-0.12);
    P.add(dome, outer, "head", M(0, HEAD.y + 0.012, 0, 0, 0, 0, r * fx, r * HEAD.up, r * 1.02));
    P.add(new THREE.CylinderGeometry(0.085, 0.085, 0.012, RS, 1, false, Math.PI / 2, Math.PI), accent, "head", M(0, 1.7, -0.062, -0.26, 0, 0, 1.08, 1, 1));
    sphere(0.008, accent, "head", M(0, HEAD.y + 0.012 + r * HEAD.up, 0.014), 6, 4);
    topY = Math.max(topY, HEAD.y + 0.02 + r * HEAD.up);
  }

  // ---- Bag ---------------------------------------------------------------------------------
  if (a.bag) {
    const pad = hasOuter ? PAD + 0.012 : 0.012;
    P.add(new THREE.TorusGeometry(0.235, 0.008, 5, RT * 2), dark, "chest", M(0.005, 1.235, 0, 0, Math.PI / 2, 0.86, 1, 1, (0.168 * w + pad) / 0.235 * (hasOuter ? DZO : DZ) * 1.02));
    box(0.05, 0.12, 0.16, dark, "spine", M(-(prof(1.02) + pad + 0.02), 1.02, -0.01));
    box(0.054, 0.03, 0.164, accent, "spine", M(-(prof(1.02) + pad + 0.02), 1.065, -0.01));
  }

  // ---- Bind --------------------------------------------------------------------------------
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.02, side: THREE.DoubleSide });
  const mesh = new THREE.SkinnedMesh(P.build(), material);
  mesh.castShadow = true; mesh.frustumCulled = false; // bones move the mesh well outside its rest bounds
  rig.root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(rig.list), new THREE.Matrix4());
  return {
    rig, mesh, scale: f ? 165 / 178 : 1, top: topY, triangles: P.triangles,
    surface: {
      shirt: (y, x) => Math.sqrt(Math.max(0, prof(y) ** 2 - x * x)) * DZ,
      coat: (y, x) => Math.sqrt(Math.max(0, (prof(y) + PAD) ** 2 - x * x)) * DZO,
    },
  };
}
