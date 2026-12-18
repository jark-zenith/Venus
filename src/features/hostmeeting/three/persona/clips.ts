import * as THREE from "three";
import { CLIP_BONES, J, type ClipBone } from "./skeleton";

/**
 * The persona animation set from the blueprint (idle, walk, talk, gesture, dance) plus the meeting
 * actions built on it (raised hand, wave, clap), authored as keyframed clips for a THREE.AnimationMixer.
 * Each clip exists for a standing and a seated body, so the same action works in a chair.
 *
 * Rotations are Euler XYZ in radians. +X swings a limb forward, +Z swings it towards the character's right.
 */
export type ClipName = "idle" | "walk" | "talk" | "hand" | "wave" | "clap" | "dance";
type Rot = [number, number, number];
interface Pose { r: Partial<Record<ClipBone, Rot>>; /** hips offset from the bind position */ p?: [number, number, number]; }

const TAU = Math.PI * 2;
const THIGH = J.hip - J.knee, SHIN = J.knee - J.ankle;

const STAND: Pose = { r: { upperArmR: [0.04, 0, 0.09], upperArmL: [0.04, 0, -0.09], foreArmR: [0.22, 0, 0], foreArmL: [0.22, 0, 0] } };
const SIT: Pose = {
  p: [0, 0, 0.04],
  r: {
    spine: [0.03, 0, 0], chest: [0.02, 0, 0],
    thighR: [1.5, 0, 0.07], thighL: [1.5, 0, -0.07], shinR: [-1.5, 0, 0], shinL: [-1.5, 0, 0],
    // forearms resting forward, hands towards each other
    upperArmR: [0.38, 0.28, 0.08], upperArmL: [0.38, -0.28, -0.08], foreArmR: [1.36, 0, 0], foreArmL: [1.36, 0, 0],
  },
};

/** Breathing and a slow shift of weight; every other clip layers its action over this. */
function breathe(a: number, seated: boolean): Pose {
  const s = Math.sin(a);
  return {
    p: seated ? [0, 0.002 * s, 0] : [0.008 * s, 0.002 * Math.sin(2 * a), 0],
    r: { spine: [0.012 * s, 0, seated ? 0 : -0.01 * s], chest: [0.016 * s, 0.01 * Math.sin(a + 1), 0], neck: [-0.012 * s, 0, 0], head: [0.02 * Math.sin(2 * a), 0.07 * Math.sin(a + 0.6), 0], hips: seated ? [0, 0, 0] : [0, 0, 0.012 * s] },
  };
}

const ACTIONS: Record<ClipName, { seconds: number; pose: (ph: number, seated: boolean) => Pose }> = {
  idle: { seconds: 5, pose: () => ({ r: {} }) },

  walk: {
    seconds: 1.05,
    pose: (ph) => {
      const a = ph * TAU, s = Math.sin(a), c = Math.cos(a);
      return {
        p: [0, -0.012 + 0.022 * Math.abs(c), 0],
        r: {
          hips: [0, -0.07 * s, 0.02 * s], spine: [0.03, 0.04 * s, 0], chest: [0.02, 0.09 * s, 0], head: [0, -0.06 * s, 0],
          thighR: [0.52 * s, 0, 0.02], thighL: [-0.52 * s, 0, -0.02],
          shinR: [-(0.12 + 0.85 * Math.max(0, c)), 0, 0], shinL: [-(0.12 + 0.85 * Math.max(0, -c)), 0, 0],
          footR: [-0.2 * s, 0, 0], footL: [0.2 * s, 0, 0],
          upperArmR: [-0.48 * s, 0, 0.1], upperArmL: [0.48 * s, 0, -0.1],
          foreArmR: [0.35 + 0.22 * Math.max(0, -s), 0, 0], foreArmL: [0.35 + 0.22 * Math.max(0, s), 0, 0],
        },
      };
    },
  },

  // talking with the hands: the right hand leads, the left follows
  talk: {
    seconds: 3.2,
    pose: (ph, seated) => {
      const a = ph * TAU;
      return {
        r: {
          head: [0.04 * Math.sin(3 * a) + 0.02 * Math.sin(5 * a), 0.06 * Math.sin(2 * a), 0.02 * Math.sin(a)], chest: [0.02, 0.04 * Math.sin(a), 0],
          upperArmR: [(seated ? 0.6 : 0.42) + 0.14 * Math.sin(2 * a), 0.3 + 0.2 * Math.sin(a), 0.16],
          foreArmR: [(seated ? 1.65 : 1.45) + 0.32 * Math.sin(4 * a + 1), 0, 0],
          upperArmL: [(seated ? 0.44 : 0.2) + 0.07 * Math.sin(2 * a + 2), seated ? -0.28 : -0.2, -0.1],
          foreArmL: [(seated ? 1.42 : 0.85) + 0.2 * Math.sin(3 * a), 0, 0],
        },
      };
    },
  },

  // raised hand, held for as long as the participant keeps it up
  hand: {
    seconds: 2.4,
    pose: (ph) => {
      const a = ph * TAU;
      return { r: { upperArmR: [2.92, 0, 0.2 + 0.05 * Math.sin(2 * a)], foreArmR: [0.22 + 0.07 * Math.sin(a), 0, 0], chest: [0, 0, -0.03], head: [-0.04, 0.05, 0] } };
    },
  },

  wave: {
    seconds: 1.2,
    pose: (ph) => {
      const a = ph * TAU;
      return { r: { upperArmR: [0.15, 0, 2.1], foreArmR: [0.2, 0, 0.55 + 0.45 * Math.sin(2 * a)], chest: [0, 0, -0.04], head: [0, 0.08, 0.05] } };
    },
  },

  clap: {
    seconds: 0.9,
    pose: (ph, seated) => {
      const c = (1 + Math.cos(ph * TAU * 2)) / 2, y = 0.48 + 0.26 * c, lift = seated ? 0.85 : 0.72;
      return { r: { upperArmR: [lift, y, 0.1], upperArmL: [lift, -y, -0.1], foreArmR: [1.42, 0, 0], foreArmL: [1.42, 0, 0], head: [0.03 * c, 0, 0] } };
    },
  },

  dance: {
    seconds: 2,
    pose: (ph, seated) => {
      const a = ph * TAU * 2, b = ph * TAU * 4, s = Math.sin(a), k = seated ? 0 : 0.14 + 0.12 * Math.abs(Math.sin(b / 2));
      const r: Pose["r"] = {
        hips: [0, 0.16 * s * (seated ? 0.3 : 1), seated ? 0 : 0.06 * s], spine: [0.02, 0.05 * s, -0.06 * s], chest: [0.03 * Math.sin(b), -0.2 * s, -0.04 * s],
        head: [0.07 * Math.sin(b), 0.14 * s, 0.05 * s],
        upperArmR: [1.25 + 0.85 * s, 0.1, 0.5], upperArmL: [1.25 - 0.85 * s, -0.1, -0.5],
        foreArmR: [1.3 + 0.3 * Math.sin(b), 0, 0], foreArmL: [1.3 - 0.3 * Math.sin(b), 0, 0],
      };
      if (!seated) Object.assign(r, { thighR: [k + 0.06 * s, 0, 0.05], thighL: [k - 0.06 * s, 0, -0.05], shinR: [-2 * k, 0, 0], shinL: [-2 * k, 0, 0], footR: [k, 0, 0], footL: [k, 0, 0] });
      // bending the knees lowers the hips by exactly as much as the legs shorten, so the feet stay on the floor
      return { p: seated ? [0, 0.008 * Math.abs(Math.sin(b / 2)), 0] : [0.03 * s, -(THIGH + SHIN) * (1 - Math.cos(k)), 0], r };
    },
  },
};

const add = (a: Rot | undefined, b: Rot | undefined): Rot => [(a?.[0] ?? 0) + (b?.[0] ?? 0), (a?.[1] ?? 0) + (b?.[1] ?? 0), (a?.[2] ?? 0) + (b?.[2] ?? 0)];

function bake(name: ClipName, seated: boolean): THREE.AnimationClip {
  const { seconds, pose } = ACTIONS[name], base = seated ? SIT : STAND;
  const n = Math.max(8, Math.round(seconds * 16));
  const times: number[] = [], pos: number[] = [];
  const quats = Object.fromEntries(CLIP_BONES.map((b) => [b, [] as number[]])) as Record<ClipBone, number[]>;
  const e = new THREE.Euler(), q = new THREE.Quaternion();
  for (let i = 0; i <= n; i++) {
    // short, fast loops (walk, wave, clap) skip the breathing layer: at their speed it would read as a twitch
    const ph = i / n, live: Pose = seconds >= 2 ? breathe(ph * TAU, seated) : { r: {} }, act = pose(ph % 1, seated);
    times.push(ph * seconds);
    const bp = base.p ?? [0, 0, 0], lp = live.p ?? [0, 0, 0], ap = act.p ?? [0, 0, 0];
    pos.push(bp[0] + lp[0] + ap[0], J.hip + bp[1] + lp[1] + ap[1], bp[2] + lp[2] + ap[2]);
    for (const b of CLIP_BONES) {
      // an action replaces the base pose of the bones it uses; breathing is always added on top
      const rot = add(act.r[b] ?? base.r[b], live.r[b]);
      q.setFromEuler(e.set(rot[0], rot[1], rot[2]));
      quats[b].push(q.x, q.y, q.z, q.w);
    }
  }
  const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack("hips.position", times, pos)];
  for (const b of CLIP_BONES) tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, quats[b]));
  return new THREE.AnimationClip(`${seated ? "sit" : "stand"}:${name}`, seconds, tracks);
}

const cache = new Map<string, THREE.AnimationClip>();
/** Clips are baked once and shared by every character. */
export function getClip(name: ClipName, seated: boolean): THREE.AnimationClip {
  const key = `${seated ? "sit" : "stand"}:${name}`;
  let c = cache.get(key);
  if (!c) { c = bake(seated && name === "walk" ? "idle" : name, seated); cache.set(key, c); }
  return c;
}
