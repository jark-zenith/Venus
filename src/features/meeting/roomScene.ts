import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { seatLayout, type SeatSpot } from "./layout";

/**
 * Low-quality, procedurally built meeting room. Everything is low-poly primitives with
 * flat-colour Lambert materials, no shadows and a capped pixel ratio, so it runs on modest
 * laptops and phones. Motion is code-driven: breathing idle, speaking pulses, hand waves
 * and an animated wall screen.
 */

export interface SceneAttendee {
  id: string;
  name: string;
  color: string;
  seat: number;
  isHost: boolean;
  speaking: boolean;
  handRaised: boolean;
}

const ROOM_W = 24;
const ROOM_D = 16;
const WALL_H = 4.6;
const BACK_Z = -ROOM_D / 2;
const SCREEN_W = 6.4;
const SCREEN_H = 3.6;
const SCREEN_Y = 2.35;
const SEAT_Y = 0.46;
const HEAD_Y = 1.36;
const SCREEN_REDRAW_MS = 120;

interface Person {
  group: THREE.Group;
  body: THREE.Mesh;
  head: THREE.Mesh;
  arm: THREE.Mesh;
  ring: THREE.Mesh;
  label: THREE.Sprite;
  labelTexture: THREE.CanvasTexture;
  phase: number;
  name: string;
  isHost: boolean;
  seat: number;
  color: string;
  handRaised: boolean;
  speaking: boolean;
  armAngle: number;
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    const sprite = obj as THREE.Sprite;
    if (sprite.isSprite) {
      const spriteMaterial = sprite.material as THREE.SpriteMaterial;
      spriteMaterial.map?.dispose();
    }
    if (Array.isArray(material)) material.forEach((m) => m.dispose());
    else material?.dispose();
  });
}

function labelTexture(text: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "rgba(14, 16, 22, 0.82)";
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 8, 64);
    ctx.fillStyle = "#f4f1ea";
    ctx.font = "600 26px Montserrat, system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(text.length > 18 ? `${text.slice(0, 17)}…` : text, 22, 33);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class MeetingRoomScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private furniture = new THREE.Group();
  private people = new Map<string, Person>();
  private capacity = 0;
  private screenCanvas = document.createElement("canvas");
  private screenCtx: CanvasRenderingContext2D | null;
  private screenTexture: THREE.CanvasTexture;
  private screenLastDraw = 0;
  private resizeObserver: ResizeObserver;
  private frame = 0;
  private lastTime = performance.now();
  private elapsed = 0;
  private disposed = false;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "low-power" });
    this.renderer.setPixelRatio(1);
    this.renderer.setClearColor(0x0d1017, 1);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 120);
    this.camera.position.set(0, 4.6, 10.5);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.1, -1.5);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 17;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.update();

    this.scene.fog = new THREE.Fog(0x0d1017, 22, 42);
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2318, 0.9));
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    const key = new THREE.DirectionalLight(0xfff3dc, 0.7);
    key.position.set(3, 7, 6);
    this.scene.add(key);

    this.screenCanvas.width = 512;
    this.screenCanvas.height = 288;
    this.screenCtx = this.screenCanvas.getContext("2d");
    this.screenTexture = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTexture.colorSpace = THREE.SRGBColorSpace;

    this.buildRoom();
    this.scene.add(this.furniture);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    const tick = () => {
      if (this.disposed) return;
      this.frame = requestAnimationFrame(tick);
      if (document.hidden) {
        this.lastTime = performance.now();
        return;
      }
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.lastTime) / 1000);
      this.lastTime = now;
      this.elapsed += dt;
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.frame = requestAnimationFrame(tick);
  }

  /** Rebuild the table and chairs for a new capacity. Seated people are moved to their new spots on the next sync. */
  setCapacity(capacity: number) {
    if (capacity === this.capacity) return;
    this.capacity = capacity;
    while (this.furniture.children.length) {
      const child = this.furniture.children[0];
      this.furniture.remove(child);
      disposeTree(child);
    }
    const { seats, tableLength } = seatLayout(capacity);
    this.furniture.add(this.buildTable(tableLength));
    for (const spot of seats) this.furniture.add(this.buildChair(spot));
    for (const person of this.people.values()) this.placePerson(person, person.seat);
  }

  /** Make the room match the given attendees. Adds, updates and removes people as needed. */
  setPeople(attendees: SceneAttendee[]) {
    const incoming = new Set(attendees.map((a) => a.id));
    for (const [id, person] of this.people) {
      if (!incoming.has(id)) {
        this.scene.remove(person.group);
        disposeTree(person.group);
        this.people.delete(id);
      }
    }
    for (const a of attendees) {
      let person = this.people.get(a.id);
      if (!person) {
        person = this.createPerson(a);
        this.people.set(a.id, person);
        this.scene.add(person.group);
      }
      person.name = a.name;
      person.isHost = a.isHost;
      person.color = a.color;
      person.handRaised = a.handRaised;
      person.speaking = a.speaking;
      if (person.seat !== a.seat || !person.group.userData.placed) this.placePerson(person, a.seat);
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    for (const person of this.people.values()) {
      this.scene.remove(person.group);
      disposeTree(person.group);
    }
    this.people.clear();
    disposeTree(this.furniture);
    this.scene.clear();
    this.screenTexture.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private update(dt: number) {
    this.controls.update();
    const t = this.elapsed;

    for (const person of this.people.values()) {
      const breath = Math.sin(t * 2 + person.phase);
      person.body.scale.y = 1 + breath * 0.02;
      person.head.position.y = HEAD_Y + (person.speaking ? Math.abs(Math.sin(t * 9 + person.phase)) * 0.035 : 0);
      person.ring.visible = person.speaking;
      if (person.speaking) {
        (person.ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.45 * Math.sin(t * 8);
      }
      const armTarget = person.handRaised ? Math.PI - 0.2 + Math.sin(t * 7 + person.phase) * 0.15 : 0.05;
      person.armAngle += (armTarget - person.armAngle) * Math.min(1, dt * 8);
      person.arm.rotation.z = person.armAngle;
    }

    if (t * 1000 - this.screenLastDraw > SCREEN_REDRAW_MS) {
      this.screenLastDraw = t * 1000;
      this.drawScreen(t);
    }
  }

  private drawScreen(t: number) {
    const ctx = this.screenCtx;
    if (!ctx) return;
    const { width: w, height: h } = this.screenCanvas;
    ctx.fillStyle = "#101a2e";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#e8b04a";
    ctx.font = "600 30px Montserrat, system-ui, sans-serif";
    ctx.textBaseline = "top";
    ctx.fillText("Venus · Host meeting", 24, 20);
    ctx.fillStyle = "#8fa3c7";
    ctx.font = "500 18px Open Sans, system-ui, sans-serif";
    ctx.fillText(`${Math.max(0, this.people.size)} of ${this.capacity} seats filled`, 24, 60);

    const bars = 9;
    const baseY = h - 40;
    for (let i = 0; i < bars; i++) {
      const level = 0.35 + 0.35 * Math.sin(t * 1.6 + i * 0.7) + 0.15 * Math.sin(t * 3.1 + i);
      const barH = Math.max(8, level * (h - 140));
      ctx.fillStyle = i % 2 === 0 ? "#4f7cff" : "#2fb88a";
      ctx.fillRect(24 + i * 52, baseY - barH, 34, barH);
    }

    const tickerX = ((t * 60) % (w + 200)) - 200;
    ctx.fillStyle = "#e8b04a";
    ctx.fillRect(tickerX, h - 14, 140, 4);
    this.screenTexture.needsUpdate = true;
  }

  private buildRoom() {
    const floorMat = new THREE.MeshLambertMaterial({ color: 0x3a3f4c });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), floorMat);
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    const wallMat = new THREE.MeshLambertMaterial({ color: 0x2b303c });
    const accentMat = new THREE.MeshLambertMaterial({ color: 0x3d2b4f });
    const back = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, WALL_H, 0.2), accentMat);
    back.position.set(0, WALL_H / 2, BACK_Z);
    this.scene.add(back);

    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.2, WALL_H, ROOM_D), wallMat);
      wall.position.set((ROOM_W / 2) * side, WALL_H / 2, 0);
      this.scene.add(wall);
    }

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), new THREE.MeshLambertMaterial({ color: 0x1a1e27 }));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = WALL_H;
    this.scene.add(ceiling);

    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
    for (let x = -6; x <= 6; x += 4) {
      for (let z = -4; z <= 4; z += 4) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.04, 0.6), lampMat);
        lamp.position.set(x, WALL_H - 0.03, z);
        this.scene.add(lamp);
      }
    }

    const frameMat = new THREE.MeshLambertMaterial({ color: 0x14171f });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(SCREEN_W + 0.3, SCREEN_H + 0.3, 0.1), frameMat);
    frame.position.set(0, SCREEN_Y, BACK_Z + 0.16);
    this.scene.add(frame);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(SCREEN_W, SCREEN_H),
      new THREE.MeshBasicMaterial({ map: this.screenTexture }),
    );
    screen.position.set(0, SCREEN_Y, BACK_Z + 0.22);
    this.scene.add(screen);

    const windowMat = new THREE.MeshBasicMaterial({ color: 0x2c3c63 });
    for (let i = -2; i <= 2; i++) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.6), windowMat);
      pane.position.set(-ROOM_W / 2 + 0.12, 2.2, i * 2.2);
      pane.rotation.y = Math.PI / 2;
      this.scene.add(pane);
    }
  }

  private buildTable(length: number): THREE.Group {
    const group = new THREE.Group();
    const topMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2e });
    const legMat = new THREE.MeshLambertMaterial({ color: 0x2a1f16 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(length, 0.08, 1.7), topMat);
    top.position.y = 0.76;
    group.add(top);
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.1), legMat);
        leg.position.set((x * length) / 2 - x * 0.2, 0.36, z * 0.6);
        group.add(leg);
      }
    }
    return group;
  }

  private buildChair(spot: SeatSpot): THREE.Group {
    const group = new THREE.Group();
    const seatMat = new THREE.MeshLambertMaterial({ color: 0x1f4e5f });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.55), seatMat);
    seat.position.y = SEAT_Y;
    group.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.6, 0.08), seatMat);
    back.position.set(0, SEAT_Y + 0.34, -0.25);
    group.add(back);
    group.position.set(spot.x, 0, spot.z);
    group.rotation.y = spot.rotY;
    return group;
  }

  private createPerson(a: SceneAttendee): Person {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshLambertMaterial({ color: a.color });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.9, 6), bodyMat);
    body.position.y = 0.78;
    group.add(body);

    const head = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.22, 1),
      new THREE.MeshLambertMaterial({ color: 0xe0b48f }),
    );
    head.position.y = HEAD_Y;
    group.add(head);

    // Arm pivots at the shoulder: geometry is offset so the rotation origin sits at its top.
    const armGeo = new THREE.BoxGeometry(0.1, 0.6, 0.1);
    armGeo.translate(0, -0.3, 0);
    const arm = new THREE.Mesh(armGeo, bodyMat);
    arm.position.set(0.36, 1.02, 0);
    group.add(arm);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.04, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0x5fe0a3, transparent: true, opacity: 0.8 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    ring.visible = false;
    group.add(ring);

    const labelTex = labelTexture(a.isHost ? `Host · ${a.name}` : a.name, a.isHost ? "#e8b04a" : "#4f7cff");
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, depthWrite: false }));
    label.scale.set(1.5, 0.375, 1);
    label.position.y = 1.85;
    group.add(label);

    return {
      group,
      body,
      head,
      arm,
      ring,
      label,
      labelTexture: labelTex,
      phase: Math.random() * Math.PI * 2,
      name: a.name,
      isHost: a.isHost,
      seat: a.seat,
      color: a.color,
      handRaised: a.handRaised,
      speaking: a.speaking,
      armAngle: 0.05,
    };
  }

  private placePerson(person: Person, seat: number) {
    const { seats } = seatLayout(this.capacity || 2);
    const spot = seats[Math.min(seat, seats.length - 1)] ?? seats[0];
    person.seat = seat;
    person.group.position.set(spot.x, 0, spot.z);
    person.group.rotation.y = spot.rotY;
    person.group.userData.placed = true;
  }
}
