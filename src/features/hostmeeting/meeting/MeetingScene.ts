import * as THREE from "three";
import type { Stage } from "../three/engine";
import type { RoomDef } from "../data/rooms";
import type { Atmosphere } from "../three/atmosphere";
import { buildRoom, type BuiltRoom, type Seat } from "../three/rooms/RoomBuilder";
import { createAvatar, type AvatarHandle } from "../three/avatar";
import { createRig } from "../three/rig";
import { prefersReducedMotion, type Avatar } from "../lib/prefs";
import type { Participant, Waiting } from "./types";

/** Walking pace in metres per second, and the matching speed of the walk cycle. */
const WALK = 1.9, GAIT = 1.35;

/**
 * One participant in the room. They come in through the door and walk round the table to their chair.
 * `stop` is how far along the walk they may go: the host waits behind their chair until the meeting starts.
 */
interface Actor { h: AvatarHandle; key: string; seat: number; path: THREE.Vector3[]; leg: number; stop: number; seated: boolean; rotY: number; /** Seconds to wait in the lobby before setting off, so people come through the door one at a time. */ delay: number; }

/** Renders the live meeting: the room and lobby, one character per participant, and the shared screen. */
export class MeetingScene {
  room: BuiltRoom;
  /** Called when someone clicks or taps the wall screen. */
  onScreenClick: () => void = () => {};
  private actors = new Map<string, Actor>();
  private waiting = new Map<string, { h: AvatarHandle; key: string; spot: number }>();
  private rig: ReturnType<typeof createRig>;
  private screenTex: THREE.Texture | null = null;
  private mySeat = 0;
  /** Lighter characters on the low graphics setting, and in big rooms where there can be many of them. */
  private detail: "low" | "high";
  /** False until the first people are in place: whoever is already in the room when you arrive is simply seated. */
  private primed = false;
  private calm = prefersReducedMotion();
  private unbind: () => void;
  /** Just inside the door. */
  private door: THREE.Vector3;

  constructor(stage: Stage, def: RoomDef, atmo: Atmosphere, title: string) {
    this.room = buildRoom(def, atmo, { shadows: stage.profile.shadows, title });
    this.door = this.room.route(-1)[1];
    this.detail = stage.profile.lowPower || this.room.seats.length > 24 ? "low" : "high";
    stage.scene.add(this.room.group);
    stage.scene.background = new THREE.Color("#0a0c10");
    stage.camera.near = 0.05; stage.camera.fov = 55; stage.camera.updateProjectionMatrix();
    this.rig = createRig(stage.camera, stage.renderer.domElement, { maxDistance: Math.max(...def.size) * 1.1 });
    stage.camera.position.copy(this.room.views.overview.pos); this.rig.controls.target.copy(this.room.views.overview.look);
    stage.onFrame((dt) => {
      this.rig.update(dt);
      this.walk(dt);
      this.room.update(dt);
      for (const a of this.actors.values()) a.h.update(dt, stage.camera);
      for (const w of this.waiting.values()) w.h.update(dt, stage.camera);
    });

    // A click or tap on the wall screen (not a drag to look around) opens the sharing options.
    const dom = stage.renderer.domElement, ray = new THREE.Raycaster(), at = new THREE.Vector2();
    let down: { x: number; y: number; t: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; };
    const onUp = (e: PointerEvent) => {
      const d = down; down = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 500) return;
      const r = dom.getBoundingClientRect();
      at.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(at, stage.camera);
      if (ray.intersectObject(this.room.screenMesh, false).length) this.onScreenClick();
    };
    dom.addEventListener("pointerdown", onDown); dom.addEventListener("pointerup", onUp);
    this.unbind = () => { dom.removeEventListener("pointerdown", onDown); dom.removeEventListener("pointerup", onUp); };
  }

  private seatTransform(seat: number): Seat {
    const seats = this.room.seats;
    if (seat < seats.length) return seats[seat];
    // overflow: standing positions along the back wall
    const k = seat - seats.length;
    return { pos: new THREE.Vector3(-3 + (k % 8) * 0.9, 0, 3 + Math.floor(k / 8) * 0.9), rotY: 0, standing: true };
  }

  /** Moves everyone who is still on their way in, opens the door for them, and sits them down on arrival. */
  private walk(dt: number) {
    let atDoor = false;
    const door = this.door;
    for (const a of this.actors.values()) {
      const g = a.h.group;
      if (a.delay > 0) a.delay -= dt;
      else if (a.leg < a.stop) {
        let step = WALK * dt;
        while (step > 0 && a.leg < a.stop) {
          const to = a.path[a.leg + 1], dx = to.x - g.position.x, dz = to.z - g.position.z, dist = Math.hypot(dx, dz);
          if (dist <= step) { g.position.x = to.x; g.position.z = to.z; step -= dist; a.leg++; }
          else { g.position.x += (dx / dist) * step; g.position.z += (dz / dist) * step; a.rotY = Math.atan2(-dx, -dz); step = 0; }
        }
        a.h.setGait(a.leg < a.stop ? GAIT : 0);
        if (a.leg >= a.path.length - 1) this.arrive(a);
        else if (a.leg >= a.stop) a.rotY = this.seatTransform(a.seat).rotY; // waiting behind the chair, facing the table
      }
      if (!a.seated && Math.hypot(g.position.x - door.x, g.position.z - door.z) < 2.4 && a.leg < 3) atDoor = true;
      // turn smoothly towards where they are heading
      let turn = a.rotY - g.rotation.y; while (turn > Math.PI) turn -= Math.PI * 2; while (turn < -Math.PI) turn += Math.PI * 2;
      g.rotation.y += turn * Math.min(1, dt * 9);
    }
    this.room.setDoor(atDoor);
  }

  private arrive(a: Actor) {
    const s = this.seatTransform(a.seat);
    a.h.group.position.copy(s.pos); a.rotY = s.rotY; a.leg = a.stop = a.path.length - 1; a.h.setGait(0);
    if (!s.standing) { a.seated = true; a.h.setSeated(true); this.room.setLaptop(a.seat, true); }
  }

  /**
   * Keeps one character per participant. People already in the room when you arrive are seated; you, and anyone
   * who comes in afterwards, walk in from the lobby. Until the meeting has started the host stands behind their chair.
   */
  sync(participants: Map<string, Participant>, meId: string | undefined, started = true) {
    for (const [id, a] of this.actors) if (!participants.has(id)) { this.room.group.remove(a.h.group); a.h.dispose(); if (a.seated) this.room.setLaptop(a.seat, false); this.actors.delete(id); }
    const ready = Boolean(meId && participants.has(meId));
    for (const p of participants.values()) {
      const key = JSON.stringify(p.avatar) + p.name + p.role;
      const hold = p.role === "host" && !started;
      let a = this.actors.get(p.id);
      let place: "walk" | "seat" = !this.primed && p.id !== meId ? "seat" : "walk";
      if (a && (a.key !== key || a.seat !== p.seat)) {
        // same person with a new look or a new chair: swap in place, no second entrance
        this.room.group.remove(a.h.group); a.h.dispose(); if (a.seated) this.room.setLaptop(a.seat, false); this.actors.delete(p.id);
        place = a.seat === p.seat && !a.seated ? "walk" : "seat"; a = undefined;
      }
      if (!a) {
        const s = this.seatTransform(p.seat);
        const path = s.standing ? [s.pos.clone()] : this.room.route(p.seat);
        const h = createAvatar(p.avatar, p.id === meId ? `${p.name} (you)` : p.name, p.role === "host" ? "HOST" : "", { seated: false, detail: this.detail });
        // anyone still near the door is ahead in the queue: stand a step further back and set off after them
        const ahead = [...this.actors.values()].filter((o) => !o.seated && o.leg < 2 && o.path.length > 2).length;
        a = { h, key, seat: p.seat, path, leg: 0, stop: path.length - 1, seated: false, rotY: s.rotY, delay: ahead * 1.1 };
        h.group.position.copy(path[0]); if (path.length > 2) { h.group.position.z += ahead * 0.8; a.rotY = 0; } // facing the door h.group.rotation.y = a.rotY;
        this.room.group.add(h.group);
        this.actors.set(p.id, a);
        if (place === "seat" || this.calm || s.standing) {
          // no entrance: straight to the chair, or to the spot behind it while the host has not started
          a.leg = path.length - 1; a.delay = 0; h.group.position.copy(path[0]); a.rotY = s.rotY;
          if (hold && path.length > 1) { a.leg = a.stop = path.length - 2; h.group.position.copy(path[a.leg]); } else this.arrive(a);
        }
      }
      // the host takes their seat when the meeting starts
      if (!a.seated && a.path.length > 1) a.stop = hold ? Math.min(a.stop, a.path.length - 2) : a.path.length - 1;
      a.h.setHand(p.hand);
      a.h.setTagVisible(p.id !== meId || !a.seated); // once seated, your own tag would block your view
      a.h.group.visible = p.connected || p.id === meId;
      if (p.id === meId) this.mySeat = p.seat;
    }
    if (ready) this.primed = true;
  }

  /** People waiting to be let in stand in the lobby. `self` is the viewer's own character while they wait there. */
  syncLobby(waiting: Waiting[], self: { name: string; avatar: Avatar } | null) {
    const list = [...(self ? [{ id: "self", name: `${self.name} (you)`, avatar: self.avatar }] : []), ...waiting].slice(0, this.room.lobbySpots.length);
    const ids = new Set(list.map((w) => w.id));
    for (const [id, w] of this.waiting) if (!ids.has(id)) { this.room.group.remove(w.h.group); w.h.dispose(); this.waiting.delete(id); }
    for (const w of list) {
      const key = JSON.stringify(w.avatar) + w.name;
      let cur = this.waiting.get(w.id);
      if (cur && cur.key !== key) { this.room.group.remove(cur.h.group); cur.h.dispose(); this.waiting.delete(w.id); cur = undefined; }
      if (cur) continue;
      const taken = new Set([...this.waiting.values()].map((x) => x.spot));
      const spot = this.room.lobbySpots.findIndex((_, i) => !taken.has(i));
      if (spot < 0) continue;
      const h = createAvatar(w.avatar, w.name, "WAITING", { seated: false, detail: this.detail });
      h.group.position.copy(this.room.lobbySpots[spot].pos); h.group.rotation.y = this.room.lobbySpots[spot].rotY;
      this.room.group.add(h.group);
      this.waiting.set(w.id, { h, key, spot });
    }
  }

  setVideo(id: string, video: HTMLVideoElement | null) { this.actors.get(id)?.h.setVideo(video); }
  setSpeaking(id: string, level: number) { this.actors.get(id)?.h.setSpeaking(level); }
  react(id: string, emoji: string) { this.actors.get(id)?.h.react(emoji); }

  /** Shared content: a canvas (documents) or a video element (screen share). `null` restores the idle screen. */
  setScreen(source: HTMLCanvasElement | HTMLVideoElement | null, aspect = 16 / 9) {
    this.screenTex?.dispose(); this.screenTex = null;
    if (source instanceof HTMLVideoElement) { this.screenTex = new THREE.VideoTexture(source); }
    else if (source) { this.screenTex = new THREE.CanvasTexture(source); this.screenTex.anisotropy = 8; }
    if (this.screenTex) this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.room.setScreen(this.screenTex, aspect);
  }

  view(kind: "seat" | "screen" | "overview" | "lobby", seconds?: number) {
    this.rig.flyTo(kind === "seat" ? this.room.seatView(this.mySeat) : this.room.views[kind], seconds);
  }

  dispose() {
    this.unbind(); this.rig.dispose();
    for (const a of this.actors.values()) a.h.dispose();
    for (const w of this.waiting.values()) w.h.dispose();
    this.screenTex?.dispose();
  }
}
