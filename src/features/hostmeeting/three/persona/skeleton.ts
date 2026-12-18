import * as THREE from "three";

/** Bones driven by animation clips. Front of the character is -Z, its right side is +X. */
export const CLIP_BONES = ["hips", "spine", "chest", "neck", "head", "upperArmL", "foreArmL", "upperArmR", "foreArmR", "thighL", "shinL", "footL", "thighR", "shinR", "footR"] as const;
/** Face bones driven directly each frame (speech and blinking), never by clips. */
export const FACE_BONES = ["jaw", "lids"] as const;
export type ClipBone = (typeof CLIP_BONES)[number];
export type BoneName = ClipBone | (typeof FACE_BONES)[number];

/** Joint heights of the standing bind pose, in metres, for the 1.78 m reference body. */
export const J = { hip: 0.92, spine: 1.04, chest: 1.22, neck: 1.48, head: 1.56, shoulder: 1.405, elbow: 1.13, wrist: 0.875, knee: 0.5, ankle: 0.09, eye: 1.675, hipX: 0.092 };

export interface Rig { root: THREE.Bone; bones: Record<BoneName, THREE.Bone>; list: THREE.Bone[]; index: Record<BoneName, number>; }

/** Builds the skeleton in its bind pose. `shoulderX` is the half shoulder width of this body. */
export function createSkeleton(shoulderX: number): Rig {
  const model: Partial<Record<BoneName, THREE.Vector3>> = {};
  const bones = {} as Record<BoneName, THREE.Bone>;
  const list: THREE.Bone[] = [];
  const index = {} as Record<BoneName, number>;
  const mk = (name: BoneName, parent: BoneName | null, x: number, y: number, z: number) => {
    const b = new THREE.Bone(); b.name = name;
    const at = new THREE.Vector3(x, y, z); model[name] = at;
    if (parent) { b.position.copy(at).sub(model[parent]!); bones[parent].add(b); } else b.position.copy(at);
    bones[name] = b; index[name] = list.length; list.push(b);
  };
  mk("hips", null, 0, J.hip, 0);
  mk("spine", "hips", 0, J.spine, 0);
  mk("chest", "spine", 0, J.chest, 0);
  mk("neck", "chest", 0, J.neck, 0);
  mk("head", "neck", 0, J.head, 0);
  mk("jaw", "head", 0, 1.635, 0.03);
  mk("lids", "head", 0, J.eye, -0.085);
  for (const [s, side] of [["L", -1], ["R", 1]] as const) {
    mk(`upperArm${s}`, "chest", side * shoulderX, J.shoulder, 0);
    mk(`foreArm${s}`, `upperArm${s}`, side * shoulderX, J.elbow, 0);
    mk(`thigh${s}`, "hips", side * J.hipX, J.hip, 0);
    mk(`shin${s}`, `thigh${s}`, side * J.hipX, J.knee, 0);
    mk(`foot${s}`, `shin${s}`, side * J.hipX, J.ankle, 0);
  }
  return { root: bones.hips, bones, list, index };
}
