import * as THREE from "three";
import type { Stage } from "../three/engine";
import type { RoomDef } from "../data/rooms";
import type { Atmosphere } from "../three/atmosphere";
import { buildRoom, type BuiltRoom } from "../three/rooms/RoomBuilder";
import { createAvatar, type AvatarHandle } from "../three/avatar";
import { createRig } from "../three/rig";
import type { Participant } from "./types";

/** Renders the live meeting: the room, one avatar per connected participant, and the shared screen. */
export class MeetingScene {
  room: BuiltRoom;
  private avatars = new Map<string, { h: AvatarHandle; key: string; seat: number }>();
  private rig: ReturnType<typeof createRig>;
  private screenTex: THREE.Texture | null = null;
  private mySeat = 0;
  /** Lighter characters on the low graphics setting, and in big rooms where there can be many of them. */
  private detail: "low" | "high";

  constructor(stage: Stage, def: RoomDef, atmo: Atmosphere, title: string) {
    this.room = buildRoom(def, atmo, { shadows: stage.profile.shadows, title });
    this.detail = stage.profile.lowPower || this.room.seats.length > 24 ? "low" : "high";
    stage.scene.add(this.room.group);
    stage.scene.background = new THREE.Color("#0a0c10");
    stage.camera.near = 0.05; stage.camera.fov = 55; stage.camera.updateProjectionMatrix();
    this.rig = createRig(stage.camera, stage.renderer.domElement, { maxDistance: Math.max(...def.size) * 1.1 });
    stage.camera.position.copy(this.room.views.overview.pos); this.rig.controls.target.copy(this.room.views.overview.look);
    stage.onFrame((dt) => {
      this.rig.update(dt);
      for (const a of this.avatars.values()) a.h.update(dt, stage.camera);
    });
  }

  private seatTransform(seat: number) {
    const seats = this.room.seats;
    if (seat < seats.length) return seats[seat];
    // overflow: standing positions along the back wall
    const k = seat - seats.length;
    return { pos: new THREE.Vector3(-3 + (k % 8) * 0.9, 0, 3 + Math.floor(k / 8) * 0.9), rotY: 0, standing: true };
  }

  sync(participants: Map<string, Participant>, meId: string | undefined) {
    for (const [id, a] of this.avatars) if (!participants.has(id)) { this.room.group.remove(a.h.group); a.h.dispose(); this.avatars.delete(id); }
    for (const p of participants.values()) {
      const key = JSON.stringify(p.avatar) + p.name + p.role;
      let a = this.avatars.get(p.id);
      if (a && (a.key !== key || a.seat !== p.seat)) { this.room.group.remove(a.h.group); a.h.dispose(); this.avatars.delete(p.id); a = undefined; }
      if (!a) {
        const s = this.seatTransform(p.seat);
        const h = createAvatar(p.avatar, p.id === meId ? `${p.name} (you)` : p.name, p.role === "host" ? "HOST" : "", { seated: !("standing" in s && s.standing), detail: this.detail });
        h.group.position.copy(s.pos); h.group.rotation.y = s.rotY;
        this.room.group.add(h.group);
        a = { h, key, seat: p.seat };
        this.avatars.set(p.id, a);
      }
      a.h.setHand(p.hand);
      a.h.setTagVisible(p.id !== meId); // your own tag would block your view from the seat
      a.h.group.visible = p.connected || p.id === meId;
      if (p.id === meId) this.mySeat = p.seat;
    }
  }

  setVideo(id: string, video: HTMLVideoElement | null) { this.avatars.get(id)?.h.setVideo(video); }
  setSpeaking(id: string, level: number) { this.avatars.get(id)?.h.setSpeaking(level); }
  react(id: string, emoji: string) { this.avatars.get(id)?.h.react(emoji); }

  /** Shared content: a canvas (documents) or a video element (screen share). `null` restores the idle screen. */
  setScreen(source: HTMLCanvasElement | HTMLVideoElement | null, aspect = 16 / 9) {
    this.screenTex?.dispose(); this.screenTex = null;
    if (source instanceof HTMLVideoElement) { this.screenTex = new THREE.VideoTexture(source); }
    else if (source) { this.screenTex = new THREE.CanvasTexture(source); this.screenTex.anisotropy = 8; }
    if (this.screenTex) this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.room.setScreen(this.screenTex, aspect);
  }

  view(kind: "seat" | "screen" | "overview") {
    this.rig.flyTo(kind === "seat" ? this.room.seatView(this.mySeat) : this.room.views[kind]);
  }

  dispose() { this.rig.dispose(); for (const a of this.avatars.values()) a.h.dispose(); this.screenTex?.dispose(); }
}
