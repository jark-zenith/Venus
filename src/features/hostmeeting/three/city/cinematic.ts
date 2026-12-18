import * as THREE from "three";
import { clamp01 } from "../engine";

export interface Shot { t: number; pos: THREE.Vector3; look: THREE.Vector3; }
export interface Chapter { at: number; title: string; caption: string; }

/**
 * Builds the opening camera journey in world space. Tower-relative points are converted with the
 * tower's world matrix so the path follows the tower wherever it stands in the city.
 */
export function buildJourney(towerMatrix: THREE.Matrix4, landmarks: { n: string; x: number; z: number; h: number }[]) {
  const T = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(towerMatrix);
  const lm = (name: string, fallback: THREE.Vector3) => { const l = landmarks.find((x) => x.n.includes(name)); return l ? new THREE.Vector3(l.x, l.h * 0.6, l.z) : fallback; };
  const kicc = lm("Kenyatta International", new THREE.Vector3(365, 60, -209));
  const times = lm("Times Tower", new THREE.Vector3(435, 84, 2));
  const pension = lm("CBK Pension", new THREE.Vector3(347, 66, -17));
  const parl = landmarks.find((x) => x.n.includes("Parliament"));
  const parliament = parl ? new THREE.Vector3(parl.x, 30, parl.z) : new THREE.Vector3(0, 30, -66);
  const cbd = new THREE.Vector3(250, 40, -150);

  const shots: Shot[] = [
    // 1 — Aerial introduction over the city from the north-east
    { t: 0, pos: new THREE.Vector3(1700, 760, -1650), look: new THREE.Vector3(0, 0, 150) },
    { t: 7, pos: new THREE.Vector3(1250, 480, -1150), look: cbd },
    // 2 — CBD: KICC, then Times Tower and CBK Pension Towers side by side
    { t: 11.5, pos: new THREE.Vector3(780, 220, -580), look: kicc },
    { t: 16, pos: new THREE.Vector3(640, 150, 160), look: times.clone().lerp(pension, 0.5) },
    // 3 — Parliament Buildings clock tower, Uhuru Park, then on to Upper Hill
    { t: 20.5, pos: parliament.clone().add(new THREE.Vector3(150, 70, 90)), look: parliament },
    { t: 25, pos: new THREE.Vector3(-260, 150, 160), look: T(0, 190, 0) },
    // 4 — Tower reveal: low swing up the façade to the head and crown
    { t: 29.5, pos: T(280, 110, 330), look: T(5, 210, 0) },
    { t: 34.5, pos: T(170, 400, 250), look: T(10, 300, 4) },
    // 5 — Billboard
    { t: 39, pos: T(-14, 30, 150), look: T(-56, 28, 72) },
    // 6 — Entrance & arrival
    { t: 44, pos: T(0, 7, 105), look: T(0, 7, 32) },
    { t: 48, pos: T(0, 4.5, 62), look: T(0, 6.5, 32) },
  ];
  const chapters: Chapter[] = [
    { at: 0, title: "Nairobi, Kenya", caption: "The Green City in the Sun — central Nairobi from above" },
    { at: 9.5, title: "Central Business District", caption: "KICC, Times Tower and CBK Pension Towers" },
    { at: 18.5, title: "Parliament Buildings", caption: "The Parliament clock tower, beside Uhuru Park" },
    { at: 25, title: "Upper Hill", caption: "Rising above the skyline — the Venus Tower" },
    { at: 37, title: "Venus Digital Solutions", caption: "Your digital future starts here" },
    { at: 43, title: "VenusHQ", caption: "Welcome to the headquarters" },
  ];
  const posCurve = new THREE.CatmullRomCurve3(shots.map((s) => s.pos), false, "centripetal");
  const lookCurve = new THREE.CatmullRomCurve3(shots.map((s) => s.look), false, "centripetal");
  const duration = shots[shots.length - 1].t;

  function sample(time: number, outPos: THREE.Vector3, outLook: THREE.Vector3) {
    const t = Math.min(duration, Math.max(0, time));
    let i = 0; while (i < shots.length - 2 && shots[i + 1].t < t) i++;
    const local = clamp01((t - shots[i].t) / (shots[i + 1].t - shots[i].t));
    // gentle ease at the start of the journey and on the final approach only
    const e = i === 0 ? local * local * (3 - 2 * local) * 0.5 + local * 0.5 : i === shots.length - 2 ? 1 - Math.pow(1 - local, 2) : local;
    const u = (i + e) / (shots.length - 1);
    posCurve.getPoint(u, outPos); lookCurve.getPoint(u, outLook);
  }
  return { sample, duration, chapters };
}
