import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import "../styles.css";
import { useStage } from "../components/useStage";
import { Fallback3D } from "../components/Fallback3D";
import { Link, navigate } from "../lib/router";
import { markIntroSeen, prefersReducedMotion } from "../lib/prefs";
import { config } from "../lib/config";
import { loadCity, buildCity } from "../three/city/CityScene";
import { createVenusTower } from "../three/city/VenusTower";
import { buildJourney, type Chapter } from "../three/city/cinematic";
import { createOutdoorLighting, pickAtmosphereForNow, PRESETS, type Atmosphere } from "../three/atmosphere";
import { createRig } from "../three/rig";

/**
 * Host a meeting: the Nairobi arrival over the city, then the Venus Tower entrance.
 * Visitors can look at the city but cannot enter the building yet. Hosting starts from
 * the entrance with "Host a meeting", which opens the plan and payment step.
 *
 * Camera limits: the camera orbits a fixed point on the tower, cannot pan, cannot zoom
 * closer than the tower or farther than the city, and cannot go below street level.
 */

type Phase = "loading" | "intro" | "hold";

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

/** Lowest height the camera may reach: keeps it above the street and the ground plane. */
const CAMERA_FLOOR_Y = 24;
/** Closest and farthest the camera may sit from the tower's fixed orbit point. */
const ORBIT_MIN = 120;
const ORBIT_MAX = 1400;

type Controller = {
  skip: () => void;
  replay: () => void;
  setAtmo: (a: Atmosphere) => void;
};

export default function HostMeetingPage() {
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<Phase>("loading");
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [atmo, setAtmo] = useState<Atmosphere>(() => pickAtmosphereForNow());
  const [attribution, setAttribution] = useState("");
  const [showLabels, setShowLabels] = useState(true);
  const showLabelsRef = useRef(true);
  showLabelsRef.current = showLabels;
  const atmoRef = useRef(atmo);
  atmoRef.current = atmo;
  const labelsRef = useRef<HTMLDivElement>(null);
  const ctl = useRef<Controller | null>(null);

  const { ref, error } = useStage(
    async (stage) => {
      const data = await loadCity((f) => setProgress(f * 0.7));
      // React StrictMode and fast navigation can dispose this stage while the city is loading.
      // A disposed stage must not register handlers, or the buttons would drive a dead scene.
      if (stage.isDisposed) return;
      setAttribution(data.attribution);

      const lighting = createOutdoorLighting(stage.scene, stage.profile);
      const city = buildCity(data, stage.profile);
      setProgress(0.85);
      const tower = createVenusTower({ shadows: stage.profile.shadows });
      // The tower sits at its Upper Hill site, entrance facing the CBD.
      const site = new THREE.Vector3(data.venus.x, 0, data.venus.z);
      tower.group.position.copy(site);
      tower.group.rotation.y = Math.atan2(-site.x, -site.z);
      tower.group.updateMatrixWorld(true);
      stage.scene.add(city.group, tower.group);
      void stage.enableBloom(0.45, 0.6, 0.86);

      let mode: Phase = "loading";
      let night = 0;
      const setMode = (m: Phase) => {
        mode = m;
        setPhase(m);
      };
      const applyAtmo = (a: Atmosphere) => {
        night = lighting.apply(a, stage.renderer, site).night;
        city.setNight(night);
      };
      applyAtmo(atmoRef.current);

      const journey = buildJourney(tower.group.matrixWorld, data.landmarks);
      const holdPos = new THREE.Vector3();
      const holdLook = new THREE.Vector3();
      journey.sample(journey.duration, holdPos, holdLook);

      // Fixed orbit point: the middle of the tower, so orbiting and zooming always pivot on the building.
      const orbitTarget = site.clone().setY(70);

      // Camera bounds: the city footprint, never below the floor, never above the sky limit.
      const cityBox = new THREE.Box3().setFromObject(city.group);
      cityBox.min.y = CAMERA_FLOOR_Y;
      cityBox.max.y = 1400;

      // Floating landmark labels, projected each frame (DOM written directly for speed).
      const labelPts: { name: string; p: THREE.Vector3; el?: HTMLDivElement }[] = [];
      for (const [re, name, hOverride] of LABELS) {
        const l = data.landmarks.find((x) => re.test(x.n));
        if (l) labelPts.push({ name, p: new THREE.Vector3(l.x, (hOverride ?? l.h) + 10, l.z) });
      }
      const uhuru = data.parks.find((x) => x.n === "Uhuru Park");
      if (uhuru) {
        let x = 0,
          z = 0;
        const n = uhuru.p.length / 2;
        for (let i = 0; i < n; i++) {
          x += uhuru.p[2 * i];
          z += uhuru.p[2 * i + 1];
        }
        labelPts.push({ name: "Uhuru Park", p: new THREE.Vector3(x / n, 12, z / n) });
      }
      labelPts.push({ name: "Venus Tower", p: site.clone().setY(380) });
      const host = labelsRef.current;
      if (host) {
        host.innerHTML = "";
        for (const l of labelPts) {
          const el = document.createElement("div");
          el.className =
            "absolute left-0 top-0 whitespace-nowrap rounded-full border border-white/20 bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm will-change-transform";
          el.textContent = l.name;
          el.style.display = "none";
          host.appendChild(el);
          l.el = el;
        }
      }
      const proj = new THREE.Vector3();
      const updateLabels = () => {
        const w = stage.container.clientWidth,
          h = stage.container.clientHeight;
        const show = showLabelsRef.current && (mode === "hold" || mode === "intro");
        for (const l of labelPts) {
          if (!l.el) continue;
          if (!show) {
            l.el.style.display = "none";
            continue;
          }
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

      const holdDistance = holdPos.distanceTo(orbitTarget);
      const rig = createRig(stage.camera, stage.renderer.domElement, {
        fixedTarget: true,
        minDistance: ORBIT_MIN,
        maxDistance: Math.max(ORBIT_MAX, holdDistance * 1.2),
        minPolarAngle: 0.2,
        maxPolarAngle: 1.42,
        bounds: cityBox,
      });
      rig.controls.autoRotateSpeed = 0.25;
      rig.controls.target.copy(orbitTarget);

      const p = new THREE.Vector3();
      const l = new THREE.Vector3();
      let time = 0;
      let lastChapter = -1;

      const enterHold = () => {
        setMode("hold");
        setChapter(null);
        rig.controls.enabled = true;
        rig.controls.autoRotate = !prefersReducedMotion();
        rig.controls.target.copy(orbitTarget);
        stage.camera.position.copy(holdPos);
        rig.controls.update();
      };

      const startIntro = () => {
        time = 0;
        lastChapter = -1;
        setChapter(null);
        rig.controls.enabled = false;
        rig.controls.autoRotate = false;
        journey.sample(0, p, l);
        stage.camera.position.copy(p);
        stage.camera.lookAt(l);
        setMode("intro");
      };

      stage.onFrame((dt) => {
        city.update(dt);
        tower.update(dt, night);
        if (mode === "intro") {
          time += dt;
          journey.sample(time, p, l);
          stage.camera.position.copy(p);
          stage.camera.lookAt(l);
          let idx = -1;
          for (let i = 0; i < journey.chapters.length; i++) if (journey.chapters[i].at <= time) idx = i;
          if (idx !== lastChapter) {
            lastChapter = idx;
            setChapter(idx >= 0 ? journey.chapters[idx] : null);
          }
          if (time >= journey.duration) {
            markIntroSeen();
            enterHold();
          }
        } else if (mode === "hold") {
          rig.update(dt);
        }
        updateLabels();
      });

      // Dev-only hook so browser tests can read the camera and orbit limits.
      if (import.meta.env.DEV) (window as unknown as { __hostMeeting?: unknown }).__hostMeeting = { camera: stage.camera, controls: rig.controls, floorY: CAMERA_FLOOR_Y, orbitMin: ORBIT_MIN };

      const myController: Controller = {
        skip: () => {
          markIntroSeen();
          enterHold();
        },
        replay: () => {
          if (mode !== "hold") return;
          startIntro();
        },
        setAtmo: (a) => applyAtmo(a),
      };
      ctl.current = myController;

      setProgress(1);
      if (prefersReducedMotion()) {
        enterHold();
      } else {
        startIntro();
      }

      return () => {
        if (ctl.current === myController) ctl.current = null;
        rig.dispose();
      };
    },
    [],
    { quality: "high" },
  );

  useEffect(() => {
    ctl.current?.setAtmo(atmo);
  }, [atmo]);

  const outdoor = phase === "intro" || phase === "hold";

  return (
    <div
      className="vhq-root relative w-full overflow-hidden bg-[#070b14] text-[#f6f8fb]"
      style={{ height: "calc(100svh - 68px)", minHeight: 560 }}
    >
      <div ref={ref} className="absolute inset-0" aria-label="3D view of Nairobi and the Venus Tower" role="img" />
      <div ref={labelsRef} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden />
      {error && <Fallback3D message={error} title="Venus Tower, Nairobi" />}

      {/* Cinematic letterbox and captions while the arrival plays */}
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
            <button className="btn-ghost" onClick={() => ctl.current?.skip()}>
              Skip intro
            </button>
            <Link to="/host-meeting/new" className="btn-primary">
              Host a meeting
            </Link>
          </div>
        </>
      )}

      {/* Tower entrance: where hosting starts */}
      {phase === "hold" && (
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#070b14]/90 via-[#070b14]/40 to-transparent">
          <div className="pointer-events-auto fade-in flex h-full max-w-xl flex-col justify-center px-6 md:px-14">
            <p className="eyebrow">Upper Hill · Nairobi, Kenya</p>
            <h1 className="display mt-4 text-4xl leading-[1.05] md:text-5xl">
              Host your meeting from the Venus Tower.
              <br />
              <span className="text-brand">Pay only for the time you use.</span>
            </h1>
            <p className="mt-5 max-w-md text-[#98a3b6]">
              Hosting costs $5 USD per hour. Choose a prepaid duration or pay as you go, then share an invite code with your guests. The
              building interior is not open yet.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/host-meeting/new" className="btn-primary">
                Host a meeting
              </Link>
              <Link to="/host-meeting/join" className="btn-ghost">
                Join with a code
              </Link>
              <button className="btn-ghost" onClick={() => ctl.current?.replay()}>
                ▶ Replay the arrival
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Landmarks and time-of-day controls, outdoors only */}
      {outdoor && !error && (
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
      {attribution && outdoor && (
        <p className="absolute bottom-1 left-2 text-[10px] text-white/50">
          {attribution} · Venus Tower is a fictional design for {config.companyName}
        </p>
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
            <button className="mt-8 text-xs text-[#98a3b6] underline" onClick={() => navigate("/host-meeting/new")}>
              Skip to hosting a meeting
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
