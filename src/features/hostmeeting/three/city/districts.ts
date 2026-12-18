/**
 * Concept districts added to the real OpenStreetMap city: a stadium, a sports arena, a science lab and an
 * airport. They are low-poly (cheap on low quality) and sit on land that is empty in the OSM data. They are
 * VenusHQ concepts, not models of real venues, and they are not to scale or placed at real locations.
 */
import * as THREE from "three";
import { canvasTexture } from "../engine";

export interface District { id: string; name: string; kind: "landmark"; x: number; z: number; description: string; radius: number }

export const DISTRICTS: District[] = [
  { id: "venus-stadium", name: "Venus Stadium (concept)", kind: "landmark", x: -2040, z: 200, description: "Concept football and athletics stadium for city events.", radius: 130 },
  { id: "science-lab", name: "Venus Science Lab (concept)", kind: "landmark", x: -1850, z: -790, description: "Concept research campus for AI, robotics and design labs.", radius: 90 },
  { id: "airport", name: "Venus Airport (concept)", kind: "landmark", x: 100, z: 3250, description: "Concept city airport. Not to scale and not at a real airport's location.", radius: 260 },
  { id: "arena", name: "Venus Sports Arena (concept)", kind: "landmark", x: 850, z: 3400, description: "Concept indoor arena next to the airport.", radius: 80 },
];

const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

function sign(text: string, w = 60, h = 10) {
  const tex = canvasTexture(512, 86, (ctx, W, H) => {
    ctx.fillStyle = "#0b1426"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#e0263a"; ctx.fillRect(0, H - 8, W, 8);
    ctx.fillStyle = "#ffffff"; ctx.font = "bold 46px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, W / 2, H / 2 - 3);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex.tex, side: THREE.DoubleSide }));
  return m;
}

function stadium(radius: number, height: number, label: string, roofed = false) {
  const g = new THREE.Group();
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.78, height, 40, 1, true), mat("#c3cad4", { side: THREE.DoubleSide }));
  bowl.position.y = height / 2; g.add(bowl);
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(radius * 1.05, radius * 0.7), mat("#3f8a3a"));
  pitch.rotation.x = -Math.PI / 2; pitch.position.y = 0.4; g.add(pitch);
  const track = new THREE.Mesh(new THREE.RingGeometry(radius * 0.62, radius * 0.74, 40), mat("#a9453a"));
  track.rotation.x = -Math.PI / 2; track.position.y = 0.3; g.add(track);
  if (roofed) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(radius, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat("#dfe4ea", { metalness: 0.3 }));
    dome.scale.y = 0.35; dome.position.y = height; g.add(dome);
  } else {
    const roof = new THREE.Mesh(new THREE.RingGeometry(radius * 0.8, radius * 1.04, 40), mat("#1f6fff", { side: THREE.DoubleSide, metalness: 0.4 }));
    roof.rotation.x = -Math.PI / 2; roof.position.y = height + 2; g.add(roof);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.2, height + 30, 6), mat("#8f969c"));
      mast.position.set(Math.cos(a) * radius * 1.08, (height + 30) / 2, Math.sin(a) * radius * 1.08); g.add(mast);
    }
  }
  const s = sign(label, radius * 0.9, radius * 0.15); s.position.set(0, height + radius * 0.2, radius * 0.9); g.add(s);
  return g;
}

function lab() {
  const g = new THREE.Group();
  const glass = mat("#7f97ad", { metalness: 0.5, roughness: 0.25 });
  [[0, 0, 70, 22, 40], [-45, 25, 30, 36, 30], [42, -20, 36, 16, 50]].forEach(([x, z, w, h, d]) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glass); b.position.set(x, h / 2, z); g.add(b);
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(16, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat("#f6f8fb", { metalness: 0.2 }));
  dome.position.set(-45, 36, 25); g.add(dome);
  const s = sign("VENUS SCIENCE LAB", 56, 9); s.position.set(0, 28, 21); g.add(s);
  return g;
}

function plane() {
  const g = new THREE.Group();
  const white = mat("#f6f8fb", { metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 38, 10), white); body.rotation.x = Math.PI / 2; body.position.y = 4; g.add(body);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(34, 0.6, 6), white); wing.position.set(0, 3.5, 2); g.add(wing);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7, 4), mat("#e0263a")); tail.position.set(0, 8, 17); g.add(tail);
  return g;
}

function airport() {
  const g = new THREE.Group();
  const runway = new THREE.Mesh(new THREE.PlaneGeometry(1500, 50), mat("#2c2d31")); runway.rotation.x = -Math.PI / 2; runway.position.y = 0.3; g.add(runway);
  const dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(24, 1.2), new THREE.MeshBasicMaterial({ color: "#f2f2f2" }), 30);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  for (let i = 0; i < 30; i++) dashes.setMatrixAt(i, m.compose(new THREE.Vector3(-725 + i * 50, 0.35, 0), q, new THREE.Vector3(1, 1, 1)));
  g.add(dashes);
  const taxi = new THREE.Mesh(new THREE.PlaneGeometry(900, 24), mat("#3a3b3e")); taxi.rotation.x = -Math.PI / 2; taxi.position.set(0, 0.25, -110); g.add(taxi);
  const terminal = new THREE.Mesh(new THREE.BoxGeometry(320, 18, 50), mat("#c3cad4", { metalness: 0.3 })); terminal.position.set(0, 9, -190); g.add(terminal);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 330, 16, 1, false, 0, Math.PI), mat("#1f6fff", { metalness: 0.4 }));
  roof.rotation.z = Math.PI / 2; roof.scale.set(1, 1, 0.35); roof.position.set(0, 18, -190); g.add(roof);
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, 50, 8), mat("#f6f8fb")); tower.position.set(220, 25, -170); g.add(tower);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(8, 6, 7, 8), mat("#6d849a", { metalness: 0.5, roughness: 0.2 })); cab.position.set(220, 53, -170); g.add(cab);
  [[-90, -140, 0], [0, -140, 0], [90, -140, 0], [-400, 0, Math.PI / 2]].forEach(([x, z, r]) => { const p = plane(); p.position.set(x, 0, z); p.rotation.y = r; g.add(p); });
  const s = sign("VENUS AIRPORT", 90, 14); s.position.set(0, 34, -164); g.add(s);
  return g;
}

/** All concept districts as one group, positioned in city coordinates. */
export function buildDistricts() {
  const group = new THREE.Group();
  group.name = "districts";
  const add = (o: THREE.Object3D, d: District) => { o.position.set(d.x, 0, d.z); group.add(o); };
  add(stadium(110, 30, "VENUS STADIUM"), DISTRICTS[0]);
  add(lab(), DISTRICTS[1]);
  add(airport(), DISTRICTS[2]);
  add(stadium(60, 22, "VENUS ARENA", true), DISTRICTS[3]);
  return group;
}
