import * as THREE from "three";
import { facadeMaterial } from "./facade";
import { buildDistricts } from "./districts";
import type { QualityProfile } from "../engine";

export interface CityData {
  attribution: string;
  venus: { x: number; z: number };
  stats: Record<string, number>;
  landmarks: { n: string; x: number; z: number; h: number }[];
  buildings: { p: number[]; h: number; e?: 1; n?: string }[];
  roads: { p: number[]; w: number; k: string; n?: string }[];
  parks: { p: number[]; k: string; n?: string }[];
}

let cache: Promise<CityData> | null = null;
export function loadCity(onProgress?: (f: number) => void): Promise<CityData> {
  if (cache) return cache;
  cache = (async () => {
    const res = await fetch("/assets/city/nairobi.json");
    if (!res.ok || !res.body) throw new Error("City data could not be loaded.");
    const total = Number(res.headers.get("content-length")) || 850000;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = []; let got = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; onProgress?.(Math.min(0.95, got / total)); }
    const text = new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
    onProgress?.(1);
    return JSON.parse(text) as CityData;
  })();
  cache.catch(() => { cache = null; });
  return cache;
}

/** Centre used for low-quality cropping: between the CBD and Upper Hill (Venus Tower). */
export const CITY_CENTRE = { x: -300, z: 150 };
/** Returns a lighter copy of the city for low-end devices: only what lies within `profile.cityRadius`
 *  of the centre, and (for estimated-height buildings) only footprints of at least `minBuildingArea`. */
export function cropCity(data: CityData, profile: QualityProfile): CityData {
  if (!profile.cityRadius) return data;
  const R = profile.cityRadius, near = (x: number, z: number) => Math.hypot(x - CITY_CENTRE.x, z - CITY_CENTRE.z) < R;
  const anyNear = (p: number[]) => { for (let i = 0; i < p.length; i += 2) if (near(p[i], p[i + 1])) return true; return false; };
  const area = (p: number[]) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
  return {
    ...data,
    buildings: data.buildings.filter((b) => near(b.p[0], b.p[1]) && (!b.e || b.n || b.h >= 30 || area(b.p) >= profile.minBuildingArea)),
    roads: data.roads.filter((r) => anyNear(r.p)),
    parks: data.parks.filter((r) => anyNear(r.p)),
    landmarks: data.landmarks.filter((l) => near(l.x, l.z)),
  };
}

const KICC = "Kenyatta International Convention Centre";
const PARLIAMENT = "Kenya Parliament Buildings";
const tmpA = new THREE.Vector2();

/** Extrudes every OSM footprint into one merged geometry (single draw call). */
function buildBuildings(data: CityData, profile: QualityProfile, venus: THREE.Vector2) {
  const low = { pos: [] as number[], nrm: [] as number[], col: [] as number[], seed: [] as number[], idx: [] as number[] };
  const high = { pos: [] as number[], nrm: [] as number[], col: [] as number[], seed: [] as number[], idx: [] as number[] };
  const roofs: { x: number; z: number; h: number; s: number }[] = [];
  let pos = low.pos, nrm = low.nrm, col = low.col, seed = low.seed, idx = low.idx;
  const palette = [new THREE.Color("#b9b2a6"), new THREE.Color("#a7a39b"), new THREE.Color("#c8c0b2"), new THREE.Color("#9d9a94"), new THREE.Color("#d2cbbf"), new THREE.Color("#8f969c")];
  const glassTones = ["#7f97ad", "#8fa3b6", "#6d849a", "#9aabb9", "#7891a3", "#a9b6c0"].map((x) => new THREE.Color(x));
  const c = new THREE.Color();
  for (const b of data.buildings) {
    const n = b.p.length / 2;
    let area = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += b.p[2 * i] * b.p[2 * j + 1] - b.p[2 * j] * b.p[2 * i + 1]; }
    if (Math.abs(area / 2) < profile.minBuildingArea && b.e) continue;
    const ccw = area > 0;
    let h = b.h;
    if (b.n === KICC) h = 14; // podium only; the tower is modelled separately
    if (!b.n && h >= 20) {
      // Concept skyline: unnamed mid/high-rises grow, most of all in the CBD and Upper Hill.
      const core = Math.hypot(b.p[0] + 150, b.p[1] + 400) < 900 || Math.hypot(b.p[0] + 1000, b.p[1] - 500) < 800;
      const r = Math.abs(Math.sin(b.p[0] * 12.9898 + b.p[1] * 78.233) * 43758.5) % 1;
      h *= core ? 1.6 + r * 1.8 : 1.25 + r * 0.4;
    }
    const tall = h >= 45 && b.n !== PARLIAMENT;
    ({ pos, nrm, col, seed, idx } = tall ? high : low);
    const s = (b.p[0] * 0.013 + b.p[1] * 0.007) % 1;
    c.copy(tall ? glassTones[Math.floor(Math.abs(s * 53)) % glassTones.length] : palette[Math.floor(Math.abs(s * 97)) % 6]);
    if (b.n === PARLIAMENT) c.set("#bf9b7e"); // OSM building:colour (sandstone)
    if (b.n === "Times Tower") c.set("#5c7790");
    const sd = Math.abs(s * 31.7) % 1;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i < n; i++) pts.push(new THREE.Vector2(b.p[2 * i], b.p[2 * i + 1]));
    if (tmpA.set(pts[0].x, pts[0].y).distanceTo(venus) < 50) continue;
    // walls
    for (let i = 0; i < n; i++) {
      const a = pts[i], d = pts[(i + 1) % n];
      const ex = d.x - a.x, ez = d.y - a.y, len = Math.hypot(ex, ez) || 1;
      // outward normal depends on winding (z points south)
      const nx = (ccw ? ez : -ez) / len, nz = (ccw ? -ex : ex) / len;
      const v = pos.length / 3;
      pos.push(a.x, 0, a.y, d.x, 0, d.y, d.x, h, d.y, a.x, h, a.y);
      for (let k = 0; k < 4; k++) { nrm.push(nx, 0, nz); col.push(c.r, c.g, c.b); seed.push(sd); }
      if (ccw) idx.push(v, v + 2, v + 1, v, v + 3, v + 2); else idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
    // roof
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    const v0 = pos.length / 3;
    const rc = c.clone().multiplyScalar(0.82);
    for (const p of pts) { pos.push(p.x, h, p.y); nrm.push(0, 1, 0); col.push(rc.r, rc.g, rc.b); seed.push(sd); }
    if (!tall && h > 9 && h < 60 && Math.abs(area) > 160) { let cx = 0, cz = 0; for (const p of pts) { cx += p.x; cz += p.y; } roofs.push({ x: cx / n, z: cz / n, h, s: sd }); }
    for (const t of tris) {
      // Face upwards: triangles must be clockwise in (x, z), i.e. counter-clockwise seen from above.
      const [a, b, d] = [pts[t[0]], pts[t[1]], pts[t[2]]];
      const sgn = (b.x - a.x) * (d.y - a.y) - (d.x - a.x) * (b.y - a.y);
      if (sgn > 0) idx.push(v0 + t[0], v0 + t[2], v0 + t[1]); else idx.push(v0 + t[0], v0 + t[1], v0 + t[2]);
    }
  }
  const mk = (B: typeof low) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(B.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(B.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(B.col, 3));
    g.setAttribute("aSeed", new THREE.Float32BufferAttribute(B.seed, 1));
    g.setIndex(B.idx); g.computeBoundingSphere();
    return g;
  };
  const concrete = facadeMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05, envMapIntensity: 0.4 });
  const glassMat = facadeMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.4, envMapIntensity: 3 }, { floor: 3.6, bay: 1.8, lit: 0.5, dayContrast: 0.2, litColor: "#ffe8c4" });
  const lowMesh = new THREE.Mesh(mk(low), concrete.mat), highMesh = new THREE.Mesh(mk(high), glassMat.mat);
  for (const m of [lowMesh, highMesh]) { m.castShadow = profile.shadows; m.receiveShadow = profile.shadows; }
  const group = new THREE.Group(); group.add(lowMesh, highMesh);
  return { mesh: group, uniforms: [concrete.uniforms, glassMat.uniforms], roofs };
}

/** Rooftop water tanks and plant rooms — a typical sight on Nairobi's mid-rise roofs. */
function buildRoofDetail(roofs: { x: number; z: number; h: number; s: number }[]) {
  const tank = new THREE.CylinderGeometry(1.3, 1.3, 2.4, 10); tank.translate(0, 1.2, 0);
  const plant = new THREE.BoxGeometry(4, 2.4, 3); plant.translate(0, 1.2, 0);
  const tanks = new THREE.InstancedMesh(tank, new THREE.MeshStandardMaterial({ color: "#2f3640", roughness: 0.6 }), roofs.length);
  const plants = new THREE.InstancedMesh(plant, new THREE.MeshStandardMaterial({ color: "#a39d93", roughness: 0.9 }), roofs.length);
  const m = new THREE.Matrix4();
  roofs.forEach((r, i) => {
    m.makeTranslation(r.x + (r.s - 0.5) * 4, r.h, r.z + 2); tanks.setMatrixAt(i, m);
    m.makeRotationY(r.s * 3).setPosition(r.x - 2, r.h, r.z - 1.5); plants.setMatrixAt(i, m);
  });
  const g = new THREE.Group(); g.add(tanks, plants); return g;
}

/** Parliament Buildings clock tower (simplified landmark model on the OSM footprint). */
function buildParliamentTower(data: CityData): { group: THREE.Group; face: THREE.MeshStandardMaterial | null } {
  const group = new THREE.Group();
  const b = data.buildings.find((x) => x.n === PARLIAMENT);
  if (!b) return { group, face: null };
  let cx = 0, cz = 0; const n = b.p.length / 2; for (let i = 0; i < n; i++) { cx += b.p[2 * i]; cz += b.p[2 * i + 1]; }
  cx /= n; cz /= n;
  const stone = new THREE.MeshStandardMaterial({ color: "#c4a284", roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: "#5d4a3c", roughness: 0.7 });
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(9, 36, 9), stone); shaft.position.set(cx, 18, cz);
  const belfry = new THREE.Mesh(new THREE.BoxGeometry(10.5, 8, 10.5), stone); belfry.position.set(cx, 40, cz);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(7.6, 9, 4), roofMat); cap.position.set(cx, 48.5, cz); cap.rotation.y = Math.PI / 4;
  const clockTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d")!; x.fillStyle = "#f2ead8"; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill(); x.strokeStyle = "#2b241c"; x.lineWidth = 6; x.stroke(); x.lineWidth = 5; x.beginPath(); x.moveTo(64, 64); x.lineTo(64, 22); x.moveTo(64, 64); x.lineTo(92, 74); x.stroke(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const faceMat = new THREE.MeshStandardMaterial({ map: clockTex, emissive: "#fff4d8", emissiveMap: clockTex, emissiveIntensity: 0.2, transparent: true });
  for (let k = 0; k < 4; k++) { const f = new THREE.Mesh(new THREE.CircleGeometry(3.2, 24), faceMat); const a = (k * Math.PI) / 2; f.position.set(cx + Math.sin(a) * 5.3, 40, cz + Math.cos(a) * 5.3); f.rotation.y = a; group.add(f); }
  for (const m of [shaft, belfry, cap]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  return { group, face: faceMat };
}

function ribbon(points: THREE.Vector2[], width: number, y: number, pos: number[], idx: number[], uv?: number[]) {
  if (points.length < 2) return;
  let dist = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.y - a.y, l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l * width / 2, nz = dx / l * width / 2;
    if (i > 0) dist += p.distanceTo(points[i - 1]);
    const v = pos.length / 3;
    pos.push(p.x + nx, y, p.y + nz, p.x - nx, y, p.y - nz);
    uv?.push(0, dist, 1, dist);
    if (i > 0) idx.push(v - 2, v - 1, v, v - 1, v + 1, v);
  }
}

function buildRoads(data: CityData) {
  const pos: number[] = [], idx: number[] = [];
  const lpos: number[] = [], lidx: number[] = [];
  const col: number[] = [];
  const paint = (c: THREE.Color) => { while (col.length < pos.length) col.push(c.r, c.g, c.b); };
  const ASPHALT: Record<string, THREE.Color> = { motorway: new THREE.Color("#26272b"), trunk: new THREE.Color("#2a2b2f"), primary: new THREE.Color("#2f3034") };
  const MINOR = new THREE.Color("#45464a"), MID = new THREE.Color("#38393d"), PAVEMENT = new THREE.Color("#a39e94");
  for (const r of data.roads) {
    const pts: THREE.Vector2[] = []; for (let i = 0; i < r.p.length; i += 2) pts.push(new THREE.Vector2(r.p[i], r.p[i + 1]));
    // Pavements (footpaths) either side of every road except motorways: a lighter strip under the carriageway.
    if (r.k !== "motorway") { ribbon(pts, r.w + 5, 0.15, pos, idx); paint(PAVEMENT); }
    ribbon(pts, r.w, 0.25 + (r.w > 10 ? 0.1 : 0), pos, idx);
    paint(ASPHALT[r.k] ?? (r.k === "residential" || r.k === "service" || r.k === "unclassified" ? MINOR : MID));
    if (r.w >= 9) ribbon(pts, 0.35, 0.45, lpos, lidx);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const roads = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }));
  roads.receiveShadow = true;
  const lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.Float32BufferAttribute(lpos, 3)); lg.setIndex(lidx);
  const lineMat = new THREE.MeshBasicMaterial({ color: "#d9cfb8", transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  const lines = new THREE.Mesh(lg, lineMat);
  return { roads, lines, lineMat };
}

function buildParks(data: CityData) {
  const group = new THREE.Group();
  const greenPos: number[] = [], greenIdx: number[] = [], waterPos: number[] = [], waterIdx: number[] = [];
  for (const p of data.parks) {
    const pts: THREE.Vector2[] = []; for (let i = 0; i < p.p.length; i += 2) pts.push(new THREE.Vector2(p.p[i], p.p[i + 1]));
    let tris: number[][]; try { tris = THREE.ShapeUtils.triangulateShape(pts, []); } catch { continue; }
    const [P, I] = p.k === "water" ? [waterPos, waterIdx] : [greenPos, greenIdx];
    const v0 = P.length / 3;
    for (const q of pts) P.push(q.x, p.k === "water" ? 0.15 : 0.12, q.y);
    for (const t of tris) I.push(v0 + t[0], v0 + t[2], v0 + t[1]);
  }
  const mk = (P: number[], I: number[], mat: THREE.Material) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.material.side = THREE.DoubleSide; return m; };
  group.add(mk(greenPos, greenIdx, new THREE.MeshStandardMaterial({ color: "#5d7a3a", roughness: 1 })));
  group.add(mk(waterPos, waterIdx, new THREE.MeshStandardMaterial({ color: "#3d5d6e", roughness: 0.15, metalness: 0.4 })));
  return group;
}

/** Trees scattered inside the park polygons (instanced, deterministic). */
function buildTrees(data: CityData, count: number) {
  const geo = new THREE.IcosahedronGeometry(4.5, 0); geo.translate(0, 7, 0);
  const trunk = new THREE.CylinderGeometry(0.5, 0.7, 5, 5); trunk.translate(0, 2.5, 0);
  const crowns = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: "#3f5f2a", roughness: 1, flatShading: true }), count);
  const trunks = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: "#4b3a2a", roughness: 1 }), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let n = 0, rnd = 1234567;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const greens = data.parks.filter((x) => x.k === "green");
  const inside = (pt: number[], x: number, z: number) => { let c = false; for (let i = 0, j = pt.length - 2; i < pt.length; j = i, i += 2) { if ((pt[i + 1] > z) !== (pt[j + 1] > z) && x < ((pt[j] - pt[i]) * (z - pt[i + 1])) / (pt[j + 1] - pt[i + 1]) + pt[i]) c = !c; } return c; };
  for (let tries = 0; tries < count * 6 && n < count && greens.length; tries++) {
    const park = greens[Math.floor(rand() * greens.length)];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < park.p.length; i += 2) { minX = Math.min(minX, park.p[i]); maxX = Math.max(maxX, park.p[i]); minZ = Math.min(minZ, park.p[i + 1]); maxZ = Math.max(maxZ, park.p[i + 1]); }
    const x = minX + rand() * (maxX - minX), z = minZ + rand() * (maxZ - minZ);
    if (!inside(park.p, x, z)) continue;
    const sc = 0.7 + rand() * 0.7;
    m.compose(p.set(x, 0, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6), s.set(sc, sc * (0.8 + rand() * 0.5), sc));
    crowns.setMatrixAt(n, m); trunks.setMatrixAt(n, m); n++;
  }
  crowns.count = trunks.count = n;
  crowns.castShadow = true;
  const g = new THREE.Group(); g.add(crowns, trunks); return g;
}

/**
 * Ground and the wider landscape. The city data covers central Nairobi; the surroundings are a
 * deliberately simplified approximation: savanna of Nairobi National Park to the south, greener
 * suburbs/Karura to the north, and the Ngong Hills ridge on the south-western horizon.
 */
function buildLandscape() {
  const group = new THREE.Group();
  const size = 40000, seg = 96;
  const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
  const col: number[] = [];
  const p = g.attributes.position as THREE.BufferAttribute;
  const city = new THREE.Color("#8d8576"), savanna = new THREE.Color("#a89668"), green = new THREE.Color("#5f6f3e"), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), d = Math.hypot(x, z);
    c.copy(city);
    if (z > 4500) c.lerp(savanna, Math.min(1, (z - 4500) / 2500));
    else if (z < -2500) c.lerp(green, Math.min(1, (-z - 2500) / 3000));
    else if (d > 2600) c.lerp(green, Math.min(0.5, (d - 2600) / 6000));
    const n = Math.sin(x * 0.004) * Math.cos(z * 0.0033) * 0.04;
    col.push(c.r + n, c.g + n, c.b + n);
    p.setY(i, d > 3500 ? Math.sin(x * 0.0009) * Math.cos(z * 0.0011) * 18 * Math.min(1, (d - 3500) / 4000) : -0.2);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // subtle procedural soil/vegetation variation, tiled every ~240 m
  const c2 = document.createElement("canvas"); c2.width = c2.height = 256; const x2 = c2.getContext("2d")!;
  x2.fillStyle = "#bdbdbd"; x2.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { const v = 150 + Math.random() * 90; x2.fillStyle = `rgba(${v},${v},${v * 0.95},0.35)`; const r = 2 + Math.random() * 10; x2.beginPath(); x2.arc(Math.random() * 256, Math.random() * 256, r, 0, 7); x2.fill(); }
  const gtex = new THREE.CanvasTexture(c2); gtex.wrapS = gtex.wrapT = THREE.RepeatWrapping; gtex.repeat.set(size / 240, size / 240); gtex.colorSpace = THREE.SRGBColorSpace;
  const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, map: gtex }));
  ground.receiveShadow = true;
  group.add(ground);

  // Ngong Hills: ~20 km south-west of the CBD, rising roughly 700 m above the city, with its distinctive "knuckles".
  const ridge = new THREE.PlaneGeometry(14000, 2600, 140, 26);
  const rp = ridge.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i), y = rp.getY(i);
    const across = 1 - Math.pow(Math.abs(y) / 1300, 2);
    const knuckles = [-2600, -1100, 300, 1500].reduce((s, k) => s + 220 * Math.exp(-Math.pow((x - k) / 520, 2)), 0);
    const base = 520 * Math.exp(-Math.pow(x / 5200, 2));
    rp.setZ(i, Math.max(0, across) * (base + knuckles) + Math.sin(x * 0.01) * 12 * across);
  }
  ridge.computeVertexNormals();
  const hills = new THREE.Mesh(ridge, new THREE.MeshStandardMaterial({ color: "#56603f", roughness: 1, flatShading: true }));
  hills.rotation.x = -Math.PI / 2;
  const ang = THREE.MathUtils.degToRad(235); // bearing from north, clockwise
  const dist = 17500;
  hills.position.set(Math.sin(ang) * dist, -10, -Math.cos(ang) * dist);
  hills.rotation.z = -ang + Math.PI / 2;
  group.add(hills);
  return group;
}

/** KICC: cylindrical tower with its distinctive rooftop crown, plus the cone-roofed amphitheatre. Simplified landmark model. */
function buildKICC(data: CityData) {
  const b = data.buildings.find((x) => x.n === KICC);
  const group = new THREE.Group();
  if (!b) return group;
  let cx = 0, cz = 0; const n = b.p.length / 2; for (let i = 0; i < n; i++) { cx += b.p[2 * i]; cz += b.p[2 * i + 1]; }
  cx /= n; cz /= n;
  const concrete = new THREE.MeshStandardMaterial({ color: "#b5a48a", roughness: 0.85 });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(15, 16, 92, 28, 1), facadeMaterial({ color: "#b8a68c", roughness: 0.8 }, { floor: 3.3, bay: 2.2 }).mat);
  const seeds = new Float32Array(tower.geometry.attributes.position.count).fill(0.37);
  tower.geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  tower.position.set(cx, 46, cz);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(19, 15, 6, 28), concrete); cap.position.set(cx, 95, cz);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(17, 8, 28, 1, true), concrete); crown.position.set(cx, 102, cz);
  const hall = new THREE.Mesh(new THREE.ConeGeometry(30, 22, 6), new THREE.MeshStandardMaterial({ color: "#8a5a3c", roughness: 0.7, flatShading: true }));
  hall.position.set(cx - 45, 14 + 11, cz + 10);
  for (const m of [tower, cap, crown, hall]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  return group;
}

/** Moving traffic: headlights/tail-lights travelling along major roads (Kenya drives on the left). */
function buildTraffic(data: CityData, count: number, sprite: THREE.Texture) {
  const paths: { pts: THREE.Vector2[]; cum: number[]; len: number }[] = [];
  for (const r of data.roads) {
    if (r.w < 9) continue;
    const pts: THREE.Vector2[] = []; for (let i = 0; i < r.p.length; i += 2) pts.push(new THREE.Vector2(r.p[i], r.p[i + 1]));
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const len = cum[cum.length - 1];
    if (len > 60) paths.push({ pts, cum, len });
  }
  const total = paths.reduce((s, p) => s + p.len, 0);
  const cars = Array.from({ length: count }, (_, i) => {
    let r = ((i * 7919) % 10007) / 10007 * total, pi = 0;
    while (pi < paths.length - 1 && r > paths[pi].len) { r -= paths[pi].len; pi++; }
    return { pi, d: r, dir: i % 2 ? 1 : -1, speed: 9 + ((i * 31) % 9) };
  });
  const head = new Float32Array(count * 3), tail = new Float32Array(count * 3);
  const mk = (arr: Float32Array, color: string, size: number) => {
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const m = new THREE.PointsMaterial({ color, size, map: sprite, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: true });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; return pts;
  };
  const heads = mk(head, "#fff3d6", 6), tails = mk(tail, "#ff3b2f", 5);
  // car bodies (instanced); colours lean towards white/silver, plus the odd matatu
  const bodyGeo = new THREE.BoxGeometry(1.9, 1.5, 4.4); bodyGeo.translate(0, 0.95, 0);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.5 }), count);
  const carCols = ["#f2f2f2", "#c9ccd1", "#1c1d20", "#8d939a", "#7a1f1f", "#24405e", "#e6e6e6", "#f0c419"].map((x) => new THREE.Color(x));
  for (let i = 0; i < count; i++) bodies.setColorAt(i, carCols[(i * 13) % carCols.length]);
  bodies.frustumCulled = false;
  const bm = new THREE.Matrix4(), bq = new THREE.Quaternion(), bs = new THREE.Vector3(1, 1, 1), bp = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const at = (path: (typeof paths)[number], d: number, out: THREE.Vector2, dirOut: THREE.Vector2) => {
    let i = 1; while (i < path.cum.length - 1 && path.cum[i] < d) i++;
    const a = path.pts[i - 1], b = path.pts[i], segLen = path.cum[i] - path.cum[i - 1] || 1;
    out.copy(a).lerp(b, (d - path.cum[i - 1]) / segLen);
    dirOut.copy(b).sub(a).normalize();
  };
  const p = new THREE.Vector2(), dv = new THREE.Vector2();
  function update(dt: number) {
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i], path = paths[c.pi];
      c.d += c.speed * dt * c.dir;
      if (c.d > path.len) c.d -= path.len; else if (c.d < 0) c.d += path.len;
      at(path, c.d, p, dv);
      const fx = dv.x * c.dir, fz = dv.y * c.dir;
      // keep left: offset to the left of travel direction
      const lx = fz * 2.2, lz = -fx * 2.2;
      head[i * 3] = p.x + lx + fx * 2; head[i * 3 + 1] = 1.1; head[i * 3 + 2] = p.y + lz + fz * 2;
      tail[i * 3] = p.x + lx - fx * 2; tail[i * 3 + 1] = 1.1; tail[i * 3 + 2] = p.y + lz - fz * 2;
      bq.setFromAxisAngle(up, Math.atan2(fx, fz)); bm.compose(bp.set(p.x + lx, 0.25, p.y + lz), bq, bs); bodies.setMatrixAt(i, bm);
    }
    bodies.instanceMatrix.needsUpdate = true;
    heads.geometry.attributes.position.needsUpdate = true;
    tails.geometry.attributes.position.needsUpdate = true;
  }
  return { heads, tails, bodies, update, materials: [heads.material, tails.material] as THREE.PointsMaterial[] };
}

/** Street trees along the main roads; about one in five is a jacaranda (Nairobi's purple-blossom trees). */
function buildStreetTrees(data: CityData, max: number) {
  const pts: [number, number, number][] = [];
  for (const r of data.roads) {
    if (r.w < 9 || pts.length >= max) continue;
    for (let i = 2; i < r.p.length && pts.length < max; i += 2) {
      const ax = r.p[i - 2], az = r.p[i - 1], bx = r.p[i], bz = r.p[i + 1];
      const len = Math.hypot(bx - ax, bz - az); if (len < 20) continue;
      const nx = (bz - az) / len, nz = -(bx - ax) / len;
      for (let d = 12; d < len; d += 26) { const t = d / len, side = (Math.floor(d) % 2 ? 1 : -1); pts.push([ax + (bx - ax) * t + nx * side * (r.w * 0.5 + 2.5), az + (bz - az) * t + nz * side * (r.w * 0.5 + 2.5), (ax * 7 + d) % 1]); }
    }
  }
  const crown = new THREE.IcosahedronGeometry(3.4, 0); crown.scale(1, 0.75, 1); crown.translate(0, 6, 0);
  const trunk = new THREE.CylinderGeometry(0.3, 0.45, 4.5, 5); trunk.translate(0, 2.25, 0);
  const crowns = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), pts.length);
  const trunks = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: "#4b3a2a", roughness: 1 }), pts.length);
  const green = new THREE.Color("#46632f"), green2 = new THREE.Color("#567a36"), jac = new THREE.Color("#8a6fc4");
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  pts.forEach(([x, z, r], i) => {
    const k = 0.75 + Math.abs(r) * 0.6;
    m.compose(p.set(x, 0, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r * 6), sc.set(k, k, k));
    crowns.setMatrixAt(i, m); trunks.setMatrixAt(i, m);
    crowns.setColorAt(i, i % 5 === 0 ? jac : i % 2 ? green : green2);
  });
  crowns.castShadow = true;
  const g = new THREE.Group(); g.add(crowns, trunks); return g;
}

function buildStreetLights(data: CityData, sprite: THREE.Texture) {
  const pos: number[] = [];
  for (const r of data.roads) {
    if (r.w < 9) continue;
    let carry = 0;
    for (let i = 2; i < r.p.length; i += 2) {
      const ax = r.p[i - 2], az = r.p[i - 1], bx = r.p[i], bz = r.p[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      for (let d = 38 - carry; d < len; d += 38) { const t = d / len; pos.push(ax + (bx - ax) * t + ((bz - az) / len) * r.w * 0.55, 9, az + (bz - az) * t - ((bx - ax) / len) * r.w * 0.55); }
      carry = (carry + len) % 38;
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: "#ffb766", size: 9, map: sprite, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  return { points: new THREE.Points(g, m), mat: m };
}

function glowSprite() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d")!; const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, "rgba(255,255,255,0.7)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function buildClouds(count: number) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d")!;
  for (let i = 0; i < 14; i++) { const px = 30 + Math.random() * 68, py = 45 + Math.random() * 38, r = 18 + Math.random() * 22; const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, "rgba(255,255,255,0.5)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
  const tex = new THREE.CanvasTexture(c);
  const group = new THREE.Group();
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.75, fog: false });
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(mat);
    const a = (i / count) * Math.PI * 2 + i, r = 1800 + ((i * 977) % 5000);
    s.position.set(Math.cos(a) * r, 900 + ((i * 131) % 600), Math.sin(a) * r);
    const sc = 900 + ((i * 373) % 900); s.scale.set(sc, sc * 0.45, 1);
    group.add(s);
  }
  return { group, mat };
}

function buildStars() {
  const pos: number[] = [];
  for (let i = 0; i < 1200; i++) { const u = Math.random(), v = Math.random() * 0.45 + 0.05; const th = u * Math.PI * 2, ph = Math.acos(1 - v); pos.push(Math.sin(ph) * Math.cos(th) * 30000, Math.cos(ph) * 30000, Math.sin(ph) * Math.sin(th) * 30000); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: "#ffffff", size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }));
}

export function buildCity(data: CityData, profile: QualityProfile) {
  const group = new THREE.Group();
  const sprite = glowSprite();
  const venus = new THREE.Vector2(data.venus.x, data.venus.z);
  const { mesh: buildings, uniforms, roofs } = buildBuildings(data, profile, venus);
  const { roads, lines, lineMat } = buildRoads(data);
  const traffic = buildTraffic(data, profile.traffic, sprite);
  const lights = buildStreetLights(data, sprite);
  const clouds = buildClouds(profile.clouds);
  const stars = buildStars();
  group.add(buildLandscape(), buildParks(data), roads, lines, buildings, buildKICC(data), buildTrees(data, profile.traffic > 500 ? 1400 : profile.cityRadius ? 180 : 500), traffic.heads, traffic.tails, traffic.bodies, lights.points, clouds.group, stars, buildRoofDetail(roofs), buildStreetTrees(data, profile.traffic > 500 ? 2600 : profile.cityRadius ? 300 : 900));
  group.add(buildDistricts());
  const parliament = buildParliamentTower(data);
  group.add(parliament.group);

  function setNight(n: number) {
    for (const u of uniforms) u.uNight.value = n;
    if (parliament.face) parliament.face.emissiveIntensity = 0.2 + n * 1.2;
    lights.mat.opacity = n;
    for (const m of traffic.materials) { m.opacity = 0.35 + 0.65 * n; m.size = m.color.r > 0.9 && m.color.g < 0.5 ? 5 : 6; }
    lineMat.opacity = 0.5 - 0.2 * n;
    // fainter clouds on a clear morning, so they do not sit between the camera and the skyline
    clouds.mat.opacity = n < 0.05 ? 0.38 : 0.75 * (1 - n * 0.8);
    clouds.mat.color.set(n > 0.6 ? "#4a5470" : n > 0.2 ? "#ffd6b0" : "#ffffff");
    stars.visible = n > 0.8;
  }
  function update(dt: number) {
    traffic.update(dt);
    clouds.group.rotation.y += dt * 0.0035;
  }
  return { group, setNight, update };
}
