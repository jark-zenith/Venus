import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import "../styles.css";
import { useStage } from "../components/useStage";
import { Fallback3D } from "../components/Fallback3D";
import { Link, navigate } from "../lib/router";
import { introSeen, markIntroSeen, prefersReducedMotion } from "../lib/prefs";
import { config } from "../lib/config";
import { loadCity, buildCity } from "../three/city/CityScene";
import { createVenusTower } from "../three/city/VenusTower";
import { buildJourney, type Chapter } from "../three/city/cinematic";
import { createOutdoorLighting, pickAtmosphereForNow, PRESETS, type Atmosphere } from "../three/atmosphere";
import { buildRoom, type BuiltRoom } from "../three/rooms/RoomBuilder";
import { createRig } from "../three/rig";
import { MEETING_ROOM } from "../data/rooms";

/**
 * Host a meeting: the Nairobi arrival over the city, the Venus Tower entrance, and then the one
 * meeting room. Ported from VenusHQ's HomePage; explore, walk, Uber, Gemma and the other rooms
 * are not part of this flow.
 */

type Phase = "loading" | "intro" | "hold" | "room";

const LABELS: [RegExp, string, number?][] = [
  [/^Kenyatta International/, "KICC"],
  [/^Times Tower$/, "Times Tower"],
  [/^CBK Pension Towers$/, "CBK Pension Towers"],
  [/^Kenya Parliament/, "Parliament Buildings", 56],
  [/^Teleposta Towers$/, "Teleposta Towers"],
  [/^Britam Tower$/, "Britam Tower"],
  [/^UAP Old Mutual Tower$/, "UAP Old Mutual Tower"],
  [/^GTC office Tower$/, "GTC · Westlands"],
];

function disposeGroup(group: THREE.Object3D) {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    }
  });
}

export default function HostMeetingPage() {
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<Phase>("loading");
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [fade, setFade] = useState(false);
  const [atmo, setAtmo] = useState<Atmosphere>(() => pickAtmosphereForNow());
  const [attribution, setAttribution] = useState("");
  const [showLabels, setShowLabels] = useState(true);
  const showLabelsRef = useRef(true);
  showLabelsRef.current = showLabels;
  const atmoRef = useRef(atmo);
  atmoRef.current = atmo;
  const labelsRef = useRef<HTMLDivElement>(null);
  const ctl = useRef<{ enterRoom: () => void; leaveRoom: () => void; replay: () => void; skip: () => void; setAtmo: (a: Atmosphere) => void } | null>(null);

  const { ref, error } = useStage(
    async (stage) => {
      const data = await loadCity((f) => setProgress(f * 0.7));
      setAttribution(data.attribution);
      const lighting = createOutdoorLighting(stage.scene, stage.profile);
      const city = buildCity(data, stage.profile);
      setProgress(0.85);
      const tower = createVenusTower({ shadows: stage.profile.shadows });
      // Venus Tower sits at its Upper Hill site with the entrance facing the CBD.
      const site = new THREE.Vector3(data.venus.x, 0, data.venus.z);
      tower.group.position.copy(site);
      tower.group.rotation.y = Math.atan2(-site.x, -site.z);
      tower.group.updateMatrixWorld(true);
      stage.scene.add(city.group, tower.group);
      void stage.enableBloom(0.45, 0.6, 0.86);

      let mode: Phase = "loading";
      let night = 0;
      const setMode = (m: Phase) => { mode = m; setPhase(m); };
      const outdoorVisible = () => mode !== "room";
      const applyAtmo = (a: Atmosphere) => {
        night = lighting.apply(a, stage.renderer, site).night;
        city.setNight(night);
        const outdoor = outdoorVisible();
        lighting.sky.visible = outdoor && a !== "night";
        lighting.sun.visible = outdoor;
        lighting.hemi.visible = outdoor;
      };
      applyAtmo(atmoRef.current);

      const journey = buildJourney(tower.group.matrixWorld, data.landmarks);
      const holdPos = new THREE.Vector3();
      const holdLook = new THREE.Vector3();
      journey.sample(journey.duration, holdPos, holdLook);

      // Floating landmark labels, projected each frame (DOM written directly for speed).
      const labelPts: { name: string; p: THREE.Vector3; el?: HTMLDivElement }[] = [];
      for (const [re, name, hOverride] of LABELS) {
        const l = data.landmarks.find((x) => re.test(x.n));
        if (l) labelPts.push({ name, p: new THREE.Vector3(l.x, (hOverride ?? l.h) + 10, l.z) });
      }
      const uhuru = data.parks.find((x) => x.n === "Uhuru Park");
      if (uhuru) {
        let x = 0, z = 0;
        const n = uhuru.p.length / 2;
        for (let i = 0; i < n; i++) { x += uhuru.p[2 * i]; z += uhuru.p[2 * i + 1]; }
        labelPts.push({ name: "Uhuru Park", p: new THREE.Vector3(x / n, 12, z / n) });
      }
      labelPts.push({ name: "Venus Tower", p: site.clone().setY(380) });
      const host = labelsRef.current;
      if (host) {
        host.innerHTML = "";
        for (const l of labelPts) {
          const el = document.createElement("div");
          el.className = "absolute left-0 top-0 whitespace-nowrap rounded-full border border-white/20 bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm will-change-transform";
          el.textContent = l.name;
          el.style.display = "none";
          host.appendChild(el);
          l.el = el;
        }
      }
      const proj = new THREE.Vector3();
      const updateLabels = () => {
        const w = stage.container.clientWidth, h = stage.container.clientHeight;
        const show = showLabelsRef.current && mode !== "room" && mode !== "loading";
        for (const l of labelPts) {
          if (!l.el) continue;
          if (!show) { l.el.style.display = "none"; continue; }
          const dist = stage.camera.position.distanceTo(l.p);
          proj.copy(l.p).project(stage.camera);
          const visible = proj.z < 1 && Math.abs(proj.x) < 1.05 && Math.abs(proj.y) < 1.05 && dist < 3200;
          l.el.style.display = visible ? "block" : "none";
          if (visible) {
            l.el.style.transform = `translate(${(proj.x * 0.5 + 0.5) * w}px, ${(-proj.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`;
            l.el.style.opacity = String(Math.min(1, (3200 - dist) / 800));
          }
        }
      };

      // One orbit rig is shared by the city hold view and the meeting room.
      const rig = createRig(stage.camera, stage.renderer.domElement, { minDistance: 20, maxDistance: 3000 });
      rig.controls.autoRotate = !prefersReducedMotion();
      rig.controls.autoRotateSpeed = 0.25;
      rig.controls.target.copy(holdLook);

      let room: BuiltRoom | null = null;
      let busy = false;
      let time = 0;
      let lastChapter = -1;
      const p = new THREE.Vector3();
      const l = new THREE.Vector3();

      const enterHold = () => {
        setMode("hold");
        rig.controls.autoRotate = !prefersReducedMotion();
        stage.camera.position.copy(holdPos);
        rig.controls.minDistance = 20;
        rig.controls.maxDistance = 3000;
        rig.controls.target.copy(holdLook);
        rig.controls.update();
      };

      const enterRoom = () => {
        if (busy || mode === "room") return;
        busy = true;
        setFade(true);
        window.setTimeout(() => {
          city.group.visible = false;
          tower.group.visible = false;
          const built = buildRoom(MEETING_ROOM, atmoRef.current, { shadows: stage.profile.shadows, title: MEETING_ROOM.name });
          room = built;
          stage.scene.add(built.group);
          stage.scene.background = new THREE.Color("#0b0e13");
          applyAtmo(atmoRef.current);
          setMode("room");
          rig.controls.autoRotate = false;
          rig.controls.minDistance = 1;
          rig.controls.maxDistance = 16;
          // Enter from outside the room, then settle into the overview position.
          const start = built.views.overview.pos.clone().multiplyScalar(1.9);
          stage.camera.position.copy(start);
          rig.controls.target.copy(built.views.overview.look);
          rig.flyTo(built.views.overview, 3.6);
          window.setTimeout(() => { busy = false; setFade(false); }, 700);
        }, 900);
      };

      const leaveRoom = () => {
        if (!room || busy) return;
        busy = true;
        setFade(true);
        window.setTimeout(() => {
          const r = room!;
          room = null;
          stage.scene.remove(r.group);
          disposeGroup(r.group);
          city.group.visible = true;
          tower.group.visible = true;
          stage.scene.background = null;
          applyAtmo(atmoRef.current);
          enterHold();
          busy = false;
          setFade(false);
        }, 700);
      };

      stage.onFrame((dt) => {
        if (mode !== "room") { city.update(dt); tower.update(dt, night); }
        if (mode === "intro") {
          time += dt;
          journey.sample(time, p, l);
          stage.camera.position.copy(p);
          stage.camera.lookAt(l);
          let idx = -1;
          for (let i = 0; i < journey.chapters.length; i++) if (journey.chapters[i].at <= time) idx = i;
          if (idx !== lastChapter) { lastChapter = idx; setChapter(journey.chapters[idx]); }
          if (time >= journey.duration) {
            markIntroSeen();
            enterHold();
          }
        } else if (mode === "hold" || mode === "room") {
          rig.update(dt);
        }
        updateLabels();
      });

      ctl.current = {
        enterRoom,
        leaveRoom,
        skip: () => { markIntroSeen(); enterRoom(); },
        replay: () => {
          if (mode !== "hold") return;
          time = 0;
          lastChapter = -1;
          setChapter(null);
          journey.sample(0, p, l);
          stage.camera.position.copy(p);
          setMode("intro");
        },
        setAtmo: (a) => { if (mode !== "room") applyAtmo(a); },
      };

      setProgress(1);
      if (introSeen() || prefersReducedMotion()) {
        enterHold();
      } else {
        time = 0;
        lastChapter = -1;
        setMode("intro");
      }

      return () => {
        ctl.current = null;
        rig.dispose();
        if (room) { stage.scene.remove(room.group); disposeGroup(room.group); }
      };
    },
    [],
    { quality: "high" },
  );

  useEffect(() => { ctl.current?.setAtmo(atmo); }, [atmo]);

  const inCity = phase === "intro" || phase === "hold";

  return (
    <div className="vhq-root relative w-full overflow-hidden bg-[#070b14] text-[#f6f8fb]" style={{ height: "calc(100svh - 68px)", minHeight: 560 }}>
      <div ref={ref} className="absolute inset-0" aria-label="3D view of Nairobi, the Venus Tower and the meeting room" role="img" />
      <div ref={labelsRef} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden />
      {error && <Fallback3D message={error} title="Venus Tower, Nairobi" />}

      {/* Cinematic letterbox and captions */}
      {phase === "intro" && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[7vh] bg-black/85" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[7vh] bg-black/85" />
          {chapter && (
            <div key={chapter.title} className="fade-in pointer-events-none absolute bottom-[11vh] left-6 md:left-12">
              <p className="eyebrow">{chapter.title}</p>
              <p className="display mt-2 max-w-lg text-2xl text-white drop-shadow md:text-4xl">{chapter.caption}</p>
            </div>
          )}
          <div className="absolute right-4 top-[calc(7vh+12px)] flex gap-2 md:right-8">
            <button className="btn-ghost" onClick={() => ctl.current?.skip()}>Skip intro</button>
            <button className="btn-primary" onClick={() => ctl.current?.enterRoom()}>Enter the meeting room</button>
          </div>
        </>
      )}

      {/* Entrance hold: the tower at the end of the arrival */}
      {phase === "hold" && (
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#070b14]/90 via-[#070b14]/40 to-transparent">
          <div className="pointer-events-auto fade-in flex h-full max-w-xl flex-col justify-center px-6 md:px-14">
            <p className="eyebrow">Upper Hill · Nairobi, Kenya</p>
            <h1 className="display mt-4 text-4xl leading-[1.05] md:text-5xl">
              Host your meeting in the Venus Tower.
              <br />
              <span className="text-brand">One room, a real conversation.</span>
            </h1>
            <p className="mt-5 max-w-md text-[#98a3b6]">
              You are at the Venus Tower entrance. Step inside to reach the meeting room, then create a meeting with its own invite code and host key.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button className="btn-primary" onClick={() => ctl.current?.enterRoom()}>Enter the meeting room</button>
              <Link to="/host-meeting/join" className="btn-ghost">Join with a code</Link>
              <button className="btn-ghost" onClick={() => ctl.current?.replay()}>▶ Replay the arrival</button>
            </div>
          </div>
        </div>
      )}

      {/* Meeting room: the actions that come after entering */}
      {phase === "room" && (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-3 p-4 md:p-6">
          <div className="pointer-events-auto panel max-w-sm px-4 py-3">
            <p className="eyebrow">Venus Tower · Meeting room</p>
            <p className="display mt-1 text-lg">{MEETING_ROOM.name}</p>
            <p className="mt-1 text-xs text-[#98a3b6]">{MEETING_ROOM.tagline}</p>
          </div>
          <div className="pointer-events-auto flex flex-wrap gap-2">
            <button className="btn-ghost" onClick={() => ctl.current?.leaveRoom()}>Step back outside</button>
            <Link to="/host-meeting/join" className="btn-ghost">Join with a code</Link>
            <Link to="/host-meeting/new" className="btn-primary">Create a meeting</Link>
          </div>
        </div>
      )}

      {/* Atmosphere and landmarks controls, outdoors only */}
      {inCity && !error && (
        <div className="absolute bottom-3 right-3 flex items-center gap-2 md:bottom-5 md:right-5">
          <button
            className={`panel px-3 py-2 text-xs ${showLabels ? "text-[#f6f8fb]" : "text-[#98a3b6]"}`}
            aria-pressed={showLabels}
            onClick={() => setShowLabels(!showLabels)}
          >
            Landmarks
          </button>
          <div className="panel flex p-1 text-xs" role="radiogroup" aria-label="Time of day">
            {(Object.keys(PRESETS) as Atmosphere[]).map((a) => (
              <button
                key={a}
                role="radio"
                aria-checked={atmo === a}
                onClick={() => setAtmo(a)}
                className={`rounded-lg px-2.5 py-1.5 capitalize ${atmo === a ? "bg-[#1f6fff] text-white" : "text-[#98a3b6] hover:text-[#f6f8fb]"}`}
              >
                {a === "golden" ? "Golden hour" : a}
              </button>
            ))}
          </div>
        </div>
      )}
      {attribution && phase !== "room" && (
        <p className="absolute bottom-1 left-2 text-[10px] text-white/50">{attribution} · Venus Tower is a fictional design for {config.companyName}</p>
      )}

      {phase === "loading" && !error && (
        <div className="absolute inset-0 grid place-items-center bg-[#070b14]">
          <div className="w-64 text-center">
            <p className="display text-xl tracking-[0.3em]">
              VENUS<span className="text-brand">HQ</span>
            </p>
            <p className="mt-2 text-xs text-[#98a3b6]">Building Nairobi…</p>
            <div className="mt-5 h-[2px] w-full overflow-hidden rounded bg-[#232c3d]">
              <div className="h-full bg-[#1f6fff] transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <button className="mt-8 text-xs text-[#98a3b6] underline" onClick={() => navigate("/host-meeting/join")}>
              Skip to joining a meeting
            </button>
          </div>
        </div>
      )}

      <div
        className={`pointer-events-none absolute inset-0 bg-black transition-opacity duration-700 ${fade ? "opacity-100" : "opacity-0"}`}
        aria-hidden
      />
    </div>
  );
}
