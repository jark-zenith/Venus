import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { clampPitch, nextView, viewCamera } from '../city/camera'
import { findStages, onStage, type Stage } from '../city/stages'
import { buildDrones, PATROLS } from './drones'
import { buildStands } from './stands'
import { SolidGrid } from '../city/collision'
import { loadCity } from '../city/data'
import { INTRO_LENGTH, introAt } from '../city/intro'
import { planRide, buildNetwork, poseAt, rideProgress, rideTime } from '../city/routes'
import { startQuality } from '../city/stick'
import { act, tickPad } from '../lib/act'
import { QUALITY as LEVELS, relief, type Strain } from '../city/quality'
import { ramp, rampSpeed } from '../city/intro'
import { buildSea } from './sea'
import { buildLens, type Shot } from './lens'
import { buildShadows } from './shadows'
import { spawn, stepPlayer } from '../city/player'
import type { City, Pt } from '../city/types'
import { get, live, set, setView, toast, use } from '../lib/store'
import { buildCharacter, citizenGeometry, toLook } from './character'
import { along, buildCity, type CityMeshes } from './cityMeshes'
import { crossings, lightAt, tickLights } from './streets'
import { mainRoads, makeRank, pavements, startCars, stepCars } from '../city/traffic'
import { type Doors, findDoors, indoors } from './indoors'
import { Mesher, rng, textTexture } from './geometry'
import { cubFleet, cubKit, deonCub, polishCubs } from './cub'
import { findBoards } from '../city/ads'
import { stationAt, STATIONS } from '../city/subway'
import { buildAds } from './ads'
import { forecourtSolids, onForecourt } from '../city/forecourt'
import { forecourt } from './forecourt'
import { fovFor, newFlight, PAD, planTour, setOwed, stepFlight, type Tour, tourAt } from '../city/balloon'
import { balloons } from './balloon'
import { subway, subwayEntrances } from './subway'
import { CINEMA } from '../city/cinema'
import { cinemaFront } from './cinema'
import { buildLandmarks } from './landmarks'
import { light, paint, setLight, sky } from './materials'
import { lightNow } from '../city/clock'
import { buildSpace } from './space'
import { buildParty } from './party'
import { buildRain } from './rain'
import { soundState, startSounds, tickSounds } from '../lib/sound'
import { speaking } from '../lib/voice'
import { drift, FAIR } from '../city/weather'
import { celebrating } from '../city/launch'

interface World { tour: Tour; air: ReturnType<typeof balloons>; ads: ReturnType<typeof buildAds>; stages: Stage[]; city: City; solids: SolidGrid; meshes: CityMeshes; landmarks: THREE.Group; space: ReturnType<typeof buildSpace>; traffic: ReturnType<typeof buildTraffic>; doors: Doors; sea: ReturnType<typeof buildSea> }
const ease = (k: number) => k * k * (3 - 2 * k)
/** Add ?quality=low to the address on a slow computer. */
const QUALITY = typeof window === 'undefined' ? 'high' : startQuality({ asked: new URLSearchParams(location.search).get('quality'), touch: matchMedia('(pointer: coarse)').matches, memory: (navigator as any).deviceMemory, cores: navigator.hardwareConcurrency, small: Math.min(screen.width, screen.height) }), LOW = QUALITY === 'low', LEVEL = LEVELS[QUALITY], TOP = LEVEL.ratio
polishCubs(LEVEL.polish); sky.defines.CLOUDS = LEVEL.clouds ? 1 : 0
const WAY = new THREE.Vector3()
const CALM = typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const FOG = new THREE.Color().setRGB(0.7, 0.67, 0.64), SPACE = new THREE.Color('#02040a'), WARM = new THREE.Color('#ff8a45'), DAYSKY = new THREE.Color('#cfe0f2')

/** Deon Cubs on the main roads and townspeople on the pavements. */
function buildTraffic(city: City, solids: SolidGrid, stages: Stage[]) {
  const r = rng(21), HUB = 6, TOTAL = 110; let nodes = mainRoads(city, solids), cars = startCars(nodes, TOTAL, r), rank = makeRank(stages), beats = startCars(nodes, PATROLS, r), posts: Pt[] = []; const stands = buildStands(stages), drones = buildDrones(), barriers = new THREE.Mesh(new THREE.BufferGeometry(), paint)
  const cubs = cubFleet(TOTAL + HUB)
  const ring = city.roads.find((q) => q.kind === 'hub'), loop: { x: number; z: number; a: number }[] = []; if (ring) along(ring.pts, 2, (x, z, dx, dz) => loop.push({ x: x - dz * ring.w * 0.22, z: z + dx * ring.w * 0.22, a: Math.atan2(dx, dz) })) // shuttles round the Deon hub
  const stops = new Map<string, ReturnType<typeof crossings>>(); for (const c of crossings(city)) { const k = `${c.j.x},${c.j.z}`; stops.set(k, [...(stops.get(k) ?? []), c]) }
  const lights = (n: { x: number; z: number }, dx: number, dz: number) => { let best = null, top = 0.6; for (const c of stops.get(`${n.x},${n.z}`) ?? []) { const k = -(c.a.dx * dx + c.a.dz * dz); if (k > top) { top = k; best = c } } return best && { back: best.stop, red: lightAt(best.phase, performance.now() / 1000) > 0 } }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1.1, 1.1, 1.1), none = new THREE.Vector3(0, 0, 0), p = new THREE.Vector3(), size = new THREE.Vector3()
  // People walk to the end of their stretch of pavement, then turn round.
  const walks = pavements(city, solids, (x, z) => onStage(stages, x, z)), metres = walks.reduce((s, w) => s + w.length, 0), pick = () => { let t = r() * metres; for (let i = 0; i < walks.length; i++) { t -= walks[i].length; if (t < 0) return i } return 0 }
  const folk = Array.from({ length: walks.length ? 260 : 0 }, () => { const w = pick(); return { w, at: r() * (walks[w].length - 1), v: (1 + r() * 0.6) * (r() < 0.5 ? -1 : 1), s: 0.95 + r() * 0.1, side: (r() - 0.5) * 0.7, a: 0 } })
  const people = (['female', 'male'] as const).map((b) => { const o = new THREE.InstancedMesh(citizenGeometry(b), paint, folk.length / 2); o.frustumCulled = false; return o })
  const cloth = ['#ffffff', '#ffffff', '#ffffff', '#f0b23c', '#4b8dff', '#58c9b9', '#e8705a']; folk.forEach((_, i) => people[i % 2].setColorAt(i >> 1, new THREE.Color(cloth[Math.floor(r() * cloth.length)])))
  const root = new THREE.Group(); root.add(cubs.root, barriers, stands.root, drones.root, ...people); let t = 0, shut = ''
  /** Closed roads get barriers at both ends, and every car takes another way. */
  const setClosed = (ids: string[]) => {
    const k = [...ids].sort().join(); if (k === shut) return; shut = k; nodes = mainRoads({ ...city, roads: city.roads.filter((q) => !ids.includes(q.id!)) }, solids); cars = startCars(nodes, TOTAL, r); rank = makeRank(stages); beats = startCars(nodes, PATROLS, r); posts = city.roads.filter((q) => ids.includes(q.id!)).map((q) => q.pts[0])
    const g = new Mesher(), red = new THREE.Color('#d23b33'), white = new THREE.Color('#f4f4f0')
    for (const q of city.roads) if (ids.includes(q.id!)) for (const [a, b] of [[q.pts[0], q.pts[1]], [q.pts[q.pts.length - 1], q.pts[q.pts.length - 2]]]) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l, s = Math.min(8, l / 2), x = a[0] + dx * s, z = a[1] + dz * s, rot = Math.atan2(dx, -dz), n = Math.round(q.w)
      for (let i = 0; i < n; i++) { const o = i - (n - 1) / 2; g.box(x - dz * o, 0.75, z + dx * o, 1, 0.35, 0.16, i % 2 ? red : white, rot) } for (const o of [-n / 2 + 0.5, 0, n / 2 - 0.5]) g.box(x - dz * o, 0, z + dx * o, 0.14, 1.1, 0.5, white, rot)
    }
    barriers.geometry.dispose(); barriers.geometry = g.build(); barriers.visible = ids.length > 0
  }
  return { root, setClosed, tick(dt: number) {
    t += dt
    folk.forEach((f, i) => {
      const R = walks[f.w], end = R.length - 1.001; f.at += f.v * dt; if (f.at < 0) { f.at = 0; f.v = Math.abs(f.v) } else if (f.at > end) { f.at = end; f.v = -Math.abs(f.v) }
      const k = Math.floor(f.at), a = R[k], b = R[k + 1], u = f.at - k, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l, want = Math.atan2(dx * Math.sign(f.v), dz * Math.sign(f.v)), off = f.side
      f.a += Math.atan2(Math.sin(want - f.a), Math.cos(want - f.a)) * Math.min(1, dt * 5)
      people[i % 2].setMatrixAt(i >> 1, m.compose(p.set(a[0] + (b[0] - a[0]) * u - dz * off, 0.05 + Math.abs(Math.sin(f.at * 3.6)) * 0.04, a[1] + (b[1] - a[1]) * u + dx * off), q.setFromAxisAngle(up, f.a), size.setScalar(f.s)))
    })
    people.forEach((o) => { o.instanceMatrix.needsUpdate = true })
    stepCars(cars, nodes, dt, r, lights, live.ride || live.sky ? [] : [live.player], rank); stands.tick(dt, rank); stepCars(beats, nodes, dt, r, () => null); drones.tick(dt, beats, posts)
    const put = (i: number, x: number, z: number, a: number) => cubs.set(i, m.compose(p.set(x, 0.05, z), q.setFromAxisAngle(up, a), live.ride && Math.hypot(x - live.player.x, z - live.player.z) < 8 ? none : one))
    cars.forEach((c, i) => put(i, c.x, c.z, c.a + c.slip)); for (let i = 0; i < HUB; i++) { const c = loop.length ? loop[Math.floor(t * 2 + (i * loop.length) / HUB) % loop.length] : null; if (c) put(cars.length + i, c.x, c.z, c.a); else cubs.set(cars.length + i, m.compose(p, q, none)) }
    for (let i = cars.length + HUB; i < TOTAL + HUB; i++) cubs.set(i, m.compose(p, q, none))
    cubs.done()
  } }
}

function useWorld() {
  const [world, setWorld] = useState<World | null>(null), { gl, scene, camera } = useThree()
  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        const space = buildSpace(); set({ progress: 0.08 })
        const city = await loadCity(); if (off) return
        set({ progress: 0.2, city })
        const marks = buildLandmarks(city.landmarks), solids = new SolidGrid([...city.buildings, ...marks.solids])
        const doors = findDoors(city, solids), stages = findStages(city, solids), meshes = await buildCity(city, solids, doors, stages, LEVEL, (k) => !off && set({ progress: 0.2 + k * 0.7 })); if (off) return
        const front = doors.get(CINEMA); if (front) marks.root.add(cinemaFront(front))
        marks.root.add(subwayEntrances(), forecourt()); const ads = buildAds(findBoards(city, solids, (x, z) => onStage(stages, x, z, 3) || onForecourt(x, z, 8) || STATIONS.some((s) => Math.hypot(s.x - x, s.z - z) < 12) || [...doors.values()].some((q) => Math.hypot(q.x - x, q.z - z) < 7)))
        const tour = planTour(city, [...city.buildings, ...marks.solids]), w: World = { tour, air: balloons(tour), ads, stages, city, solids: new SolidGrid([...city.buildings, ...marks.solids, ...forecourtSolids()]), meshes, landmarks: marks.root, space, traffic: buildTraffic(city, solids, stages), doors, sea: buildSea(city.coast, LEVEL.sea) }
        setWorld(w)
      } catch (e) { if (!off) set({ phase: 'error', error: e instanceof Error ? e.message : 'The city could not load' }) }
    })()
    return () => { off = true }
  }, [])
  useEffect(() => {
    if (!world) return
    const id = setTimeout(() => { gl.toneMapping = THREE.CustomToneMapping; gl.compile(scene, camera); set({ progress: 1, phase: 'ready' }) }, 60)
    return () => clearTimeout(id)
  }, [world, gl, scene, camera])
  return world
}

const approach = (() => {
  const P = (a: number[][]) => new THREE.CatmullRomCurve3(a.map((v) => new THREE.Vector3(...(v as [number, number, number]))))
  return { eye: P([[3600, 2700, 6600], [1900, 1500, 4300], [500, 760, 2500], [-420, 330, 1350], [-630, 120, 860]]), look: P([[-200, 0, -300], [-300, 60, 0], [-500, 160, 300], [-640, 210, 580], [-645, 150, 586]]) }
})()

function Director({ world }: { world: World }) {
  const { camera, gl, scene } = useThree(), cam = camera as THREE.PerspectiveCamera
  const cityRoot = useRef<THREE.Group>(null), skyRef = useRef<THREE.Mesh>(null), sun = useRef<THREE.DirectionalLight>(null), fill = useRef<THREE.HemisphereLight>(null)
  const look = use((s) => s.me?.appearance), avatar = useMemo(() => { const a = buildCharacter(toLook(look)); a.root.userData.stay = true; return a }, [look])
  useEffect(() => () => avatar.dispose(), [avatar])
  const v = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), clock: 0, slow: 0, frames: 0, sum: 0, ratio: Math.min(window.devicePixelRatio, TOP), detail: LOW ? 0.45 : QUALITY === 'medium' ? 0.7 : 1, land: 0, sun: 0, sky: FAIR, fresh: true, was: null as unknown, now: lightNow(Date.now()) }), [])
  const party = useMemo(() => (celebrating(live.time ?? Date.now()) ? buildParty(matchMedia('(prefers-reduced-motion: reduce)').matches, LOW) : null), []); useEffect(() => () => party?.dispose(), [party])
  const steps = useRef(0); useEffect(() => startSounds(), [])
  const rain = useMemo(() => buildRain(LOW ? 1400 : 3600), []); useEffect(() => () => rain.dispose(), [rain])
  const rooms = useMemo(() => indoors(world.city, world.solids, world.doors, world.landmarks), [world])
  useEffect(() => { Object.assign(live, { enter: rooms.enter, leave: rooms.leave, floor: rooms.go, lift: rooms.ride, repaint: rooms.repaint, act: rooms.act }); return () => { rooms.dispose(); Object.assign(live, { enter: () => {}, leave: () => {}, floor: () => {}, lift: () => {}, repaint: () => {}, act: () => {} }) } }, [rooms])
  // Below ground the city is put away, so nothing shows through and nothing is drawn for no reason.
  const sub = useMemo(() => { let kept: THREE.Object3D[] = []; const s = subway((on) => { const g = cityRoot.current; if (!g) return; if (on) { kept = g.children.filter((o) => o.visible && o !== s.root && !o.userData.stay); for (const o of kept) o.visible = false } else { for (const o of kept) o.visible = true; kept = [] } }); return s }, [world])
  useEffect(() => { Object.assign(live, { down: sub.enter, up: sub.leave, below: sub.act, skip: sub.skip, adverts: world.ads.play }); return () => { sub.dispose(); world.ads.dispose(); Object.assign(live, { down: () => {}, up: () => {}, below: () => {}, skip: () => {}, adverts: () => {} }) } }, [sub, world])
  useEffect(() => { const w = window as any; if (w.earth) Object.assign(w.earth, { sound: soundState, rooms, sub, ads: world.ads, stages: world.stages, scene, ray: (from: number[], to: number[]) => { const a = new THREE.Vector3(...(from as [number, number, number])), r = new THREE.Raycaster(a, new THREE.Vector3(...(to as [number, number, number])).sub(a).normalize()); r.camera = camera; return r.intersectObjects(scene.children, true).slice(0, 8).map((h) => ({ d: h.distance, y: h.point.y, order: h.object.renderOrder, name: h.object.parent?.name, n: (h.object as THREE.Mesh).geometry?.attributes.position.count })) } }) }, [scene, camera, rooms, sub, world]) // ?debug only
  // Rides: plan the way along the streets, then let the frame loop drive it.
  const cub = useMemo(() => { const o = deonCub(); o.visible = false; return o }, [])
  const island = useMemo(() => world.meshes.root.getObjectByName('island'), [world])
  const closed = use((s) => s.closed); useEffect(() => { world.traffic.setClosed(closed) }, [world, closed])
  useEffect(() => {
    const net = buildNetwork(world.city.roads.filter((r) => !closed.includes(r.id!)), world.solids), calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    live.startRide = (from, to) => { rooms.drop(); sub.drop(); if (island) island.visible = true; const route = calm ? null : planRide(net, world.solids, from, to); live.keys.clear(); live.yaw = 0; live.pitch = 0.3; live.ride = { route, t: 0, time: route ? rideTime(route.length) : 1.6, to, yaw: route ? poseAt(route, 2).heading : 0 }; set({ panel: null, near: null, riding: to.name }) }
    return () => { live.startRide = () => {}; live.ride = null }
  }, [world, rooms, sub, closed, island])
  useEffect(() => {
    live.startTour = () => { rooms.drop(); sub.drop(); live.ride = null; if (island) island.visible = true; live.keys.clear(); live.sky = { f: newFlight(), length: world.tour.length, yaw: tourAt(world.tour, 0).heading, was: { cam: live.cam, zoom: live.zoom, pitch: live.pitch } }; live.yaw = 0; live.zoom = 30; setView('back'); live.pitch = 0.2; set({ panel: null, near: null, door: null, stage: null, station: null, pad: false, touring: true }); toast('Drag to look. Scroll or pinch to zoom in on the streets. W is faster, S is slower.') }
    live.land = () => { const k = live.sky; if (!k) return; const me = get().me; if (me) setOwed(me.userId, false); live.sky = null; live.player = spawn(PAD.x + PAD.r + 2, PAD.z + 2, Math.PI / 2); live.yaw = -Math.PI / 2; setView(k.was.cam); live.zoom = k.was.zoom; live.pitch = k.was.pitch; live.keys.clear(); set({ touring: false }); toast('You have landed beside Venus Tower') }
    return () => { live.startTour = live.land = () => {}; live.sky = null }
  }, [world, rooms, sub, island])
  const fog = useMemo(() => new THREE.Fog(FOG, 0, 0), []) // near and far carry the sun's direction and glow, see air.ts
  useEffect(() => { gl.setPixelRatio(v.ratio) }, [gl, v])

  // Shadows, reflections in polished paint, and the lens.
  const kit = useRef<{ shadows: ReturnType<typeof buildShadows>; lens: ReturnType<typeof buildLens> | null } | null>(null), shot = useRef<Shot | null>(null), strain = useRef<Strain>(0)
  useEffect(() => {
    const shadows = buildShadows(sun.current!, gl, LEVEL); scene.add(shadows.root, sun.current!.target); for (const o of [world.meshes.root, world.landmarks, world.traffic.root, cub]) shadows.mark(o)
    kit.current = { shadows, lens: LEVEL.lens === 'off' ? null : buildLens(LEVEL.samples) }; const made = kit.current
    return () => { shadows.off(); scene.remove(shadows.root); made.lens?.dispose(); kit.current = null }
  }, [gl, scene, world, cub])
  useEffect(() => { kit.current?.shadows.mark(avatar.root) }, [avatar])
  const mirror = useMemo(() => {
    if (!LEVEL.polish) return null; const maker = new THREE.PMREMGenerator(gl), stage = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), sky), seen = new THREE.Vector3(9, 9, 9); stage.add(dome); let kept: THREE.WebGLRenderTarget | null = null
    // The sky itself lights the paint. It is captured again only when the sun has moved a few degrees.
    return { update() { if (seen.dot(light.sun.value) > 0.998 && seen.length() < 2) return; seen.copy(light.sun.value); const next = maker.fromScene(stage, 0, 0.1, 100, { size: 64 }), m = cubKit().body as THREE.MeshPhysicalMaterial; m.envMap = next.texture; m.needsUpdate = !kept; kept?.dispose(); kept = next }, dispose() { kept?.dispose(); maker.dispose(); dome.geometry.dispose() } }
  }, [gl]); useEffect(() => () => mirror?.dispose(), [mirror])

  // Draws the frame after everything has moved.
  useFrame(() => { gl.toneMapping = THREE.CustomToneMapping; const l = kit.current?.lens; if (l && relief(strain.current).lens) l.draw(gl, scene, cam, shot.current); else gl.render(scene, cam) }, 1)

  useFrame((_, raw) => {
    tickPad(Math.min(raw, 0.1)); const dt = Math.min(raw, 0.05), s = get(); v.clock += dt
    if (s.phase === 'intro') { live.introTime += Math.min(raw, 0.1); if (live.introTime >= INTRO_LENGTH) { v.land = 1; set({ phase: 'city' }) } }
    const { stage, k } = s.phase === 'city' ? { stage: 'done' as const, k: 1 } : introAt(live.introTime)
    const inSpace = stage === 'orbit' || stage === 'dive' || (stage === 'clouds' && k < 0.5)
    world.space.root.visible = inSpace; cityRoot.current!.visible = !inSpace; skyRef.current!.visible = !inSpace
    shot.current = null; scene.fog = inSpace ? null : fog; scene.background = inSpace ? SPACE : light.haze.value
    if (v.fresh && s.weather) { v.fresh = false; for (let i = 0; i < 20; i++) v.sky = drift(v.sky, s.weather, 5) } v.sky = drift(v.sky, s.weather, dt); light.moved.value.x += v.sky.x * dt * 0.00013; light.moved.value.y += v.sky.z * dt * 0.00013
    v.sun -= raw; if (v.sun <= 0 || live.time !== null || v.was !== s.weather) { v.sun = v.was === s.weather ? 1 : 0.05; v.was = s.weather; v.now = lightNow(live.time ?? Date.now()); setLight(v.now, v.sky); fog.color.copy(light.haze.value); fog.near = Math.atan2(light.sun.value.x, -light.sun.value.z); fog.far = light.veil.value; if (!inSpace) mirror?.update() }
    const { day, dusk } = v.now, moon = day < 0.12
    if (sun.current) { if (inSpace) { sun.current.target.position.set(0, 0, 0); sun.current.target.updateMatrixWorld(); sun.current.position.set(-0.75, 0.35, 0.8); sun.current.color.set('#ffe2bd'); sun.current.intensity = 2.7 } else { const [x, y, z] = v.now.sun; sun.current.userData.way = moon ? WAY.set(0.35, 0.5, -0.6) : WAY.set(x, Math.max(0.12, y), z); sun.current.color.set(moon ? '#9db7e8' : '#ffe2bd').lerp(WARM, moon ? 0 : dusk * 0.8); sun.current.intensity = (moon ? 0.4 : 0.4 + 2.3 * day) * (1 - 0.75 * Math.max(0, v.sky.cloud - 0.35) / 0.65) } }
    if (fill.current && inSpace) fill.current.intensity = 1.55

    if (inSpace) {
      const near = stage === 'orbit'; setLens(cam, 0.5, 7000, 45); world.space.tick(v.clock)
      if (near) { const t = s.phase === 'ready' || s.phase === 'loading' ? 0 : ease(k); cam.position.set(58 - t * 26, 26 - t * 8, 262 - t * 14); cam.lookAt(v.b.set(4 + t * 6, 8 + t * 2, 0)) }
      else { const t = stage === 'dive' ? k * k : 1; if (!CALM && stage === 'dive') shot.current = { focus: 0, at: 100, blur: k * k, rays: 0 }; cam.position.lerpVectors(v.a.set(32, 18, 248), v.b.set(0, -6.5, 104), t); cam.lookAt(v.b.set(10 * (1 - t), 10 * (1 - t) - 6.9 * t, 0)) }
      return
    }

    if (fill.current) { fill.current.intensity = rooms.on || sub.on ? 2.7 : 0.7 + 0.85 * day; fill.current.color.set('#7f9bd6').lerp(DAYSKY, rooms.on || sub.on ? 1 : day); fill.current.groundColor.set(rooms.on || sub.on ? '#c9bfae' : '#8a7a62') }
    light.t.value = v.clock; if (!sub.on) world.traffic.tick(dt); party?.tick(dt, live.player, live.yaw, rooms.on || sub.on || !celebrating(live.time ?? Date.now())); rain.tick(cam.position, v.sky, rooms.on || sub.on); world.ads.near(live.player.x, live.player.z, raw, sub.on); if (!live.sky) world.air.tick(dt, CALM, null)
    const p = live.player
    const ride = live.ride; cub.visible = !!ride?.route
    if (stage === 'done' && ride) {
      ride.t += Math.min(raw, 0.25)
      if (ride.t >= ride.time) { live.ride = null; cub.visible = false; live.player = spawn(ride.to.x, ride.to.z, Math.PI); live.yaw = 0; live.pitch = 0.16; set({ riding: null }); toast(`Welcome to ${ride.to.name}`) }
      else if (ride.route) {
        const at = poseAt(ride.route, rideProgress(ride.t / ride.time) * ride.route.length); live.player = spawn(at.x, at.z, at.heading); cub.position.set(at.x, 0.05, at.z); cub.rotation.y = at.heading
        ride.yaw += Math.atan2(Math.sin(at.heading - ride.yaw), Math.cos(at.heading - ride.yaw)) * Math.min(1, dt * 3.5)
        const c = viewCamera(live.cam, { x: at.x, y: live.cam === 'eye' ? -0.25 : 0, z: at.z }, ride.yaw + Math.PI + live.yaw, live.cam === 'eye' ? live.pitch - 0.02 : live.pitch, Math.max(6, Math.min(14, live.zoom + 2)), world.solids); cub.visible = live.cam !== 'eye'
        setLens(cam, 0.25, 16000, 60); cam.position.set(...c.eye); cam.lookAt(c.look[0], live.cam === 'eye' ? c.look[1] : 1.3, c.look[2]); v.land = 0
      }
      avatar.root.visible = false
    } else if (stage === 'done' && live.sky) {
      // Up in the balloon: it follows its route, and the User looks around, zooms, hurries it or makes it hover.
      const sky = live.sky, key = (...c: string[]) => !s.panel && c.some((q) => live.keys.has(q)), push = Math.max(-1, Math.min(1, +key('KeyW', 'ArrowUp') - +key('KeyS', 'ArrowDown') + live.pad.y))
      sky.f = stepFlight(sky.f, Math.min(raw, 0.25), push, world.tour.length); const at = tourAt(world.tour, sky.f.s), y = sky.f.y + 0.16 + (CALM || sky.f.phase !== 'fly' ? 0 : Math.sin(v.clock * 0.7) * 0.25), inside = live.cam === 'eye', down = live.cam === 'top'
      live.player = spawn(at.x, at.z, at.heading); sky.yaw += Math.atan2(Math.sin(at.heading - sky.yaw), Math.cos(at.heading - sky.yaw)) * Math.min(1, dt * 0.5); const yaw = sky.yaw + Math.PI + live.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw)
      world.air.tick(dt, CALM, { ...at, y, burn: sky.f.phase === 'up' || Math.sin(v.clock * 0.9) > 0.55, seen: !inside && !down })
      if (inside || down) { const a = down ? 1.45 : Math.min(1.5, (live.pitch - 0.16) * 1.3), c = Math.cos(a); setLens(cam, 0.5, 16000, fovFor(live.zoom)); cam.position.set(at.x + fx * 1.7, y + 1.5, at.z + fz * 1.7); cam.lookAt(cam.position.x + fx * c * 10, cam.position.y - Math.sin(a) * 10, cam.position.z + fz * c * 10) }
      else { const c = viewCamera('back', { x: at.x, y: y + 7, z: at.z }, live.cam === 'front' ? yaw + Math.PI : yaw, live.pitch, 24 + live.zoom * 1.6, world.solids, 1); setLens(cam, 0.5, 16000, 60); cam.position.set(...c.eye); cam.lookAt(...c.look) }
      avatar.root.visible = false; v.land = 0; if (sky.f.phase === 'done') live.land()
    } else if (stage === 'done') {
      const free = !s.panel && !s.riding, key = (...c: string[]) => free && c.some((q) => live.keys.has(q))
      const st = free ? { x: live.stick.x + live.pad.x, y: live.stick.y + live.pad.y } : { x: 0, y: 0 }, input = { forward: +key('KeyW', 'ArrowUp') - +key('KeyS', 'ArrowDown') + st.y, right: +key('KeyD', 'ArrowRight') - +key('KeyA', 'ArrowLeft') + st.x, run: key('ShiftLeft', 'ShiftRight') || live.run || live.pad.run, jump: key('Space') || (free && live.jump) }; live.jump = false
      const at = rooms.on ? rooms.tick(raw, input, cam) : sub.on ? sub.tick(raw, input, cam) : null
      if (island) island.visible = !(rooms.on && at && at.y < 3)
      steps.current = at && !at.air ? at.speed : 0
      if (at) { setLens(cam, 0.1, 16000, 62); v.land = 0; avatar.root.visible = at.seen; avatar.root.position.set(at.x, at.y, at.z); avatar.root.rotation.y = at.heading; avatar.animate(at.speed, at.air, dt) } else {
      // Slow frames are split into short steps, so walking speed is the same on every computer.
      let next = p; for (let left = Math.min(raw, 0.5); left > 1e-4; left -= 0.05) next = stepPlayer(next, input, live.yaw, Math.min(left, 0.05), world.solids, world.city.areas)
      live.player = next
      const c = viewCamera(v.land > 0 ? 'back' : live.cam, next, live.yaw, live.pitch, live.zoom, world.solids)
      setLens(cam, 0.25, 16000, 60)
      v.a.set(...c.eye); if (v.land > 0) { v.land = Math.max(0, v.land - dt / 1.6); const e = ease(1 - v.land); v.a.lerpVectors(v.b.copy(approach.eye.getPoint(1)), v.a, e) }
      cam.position.copy(v.a); v.b.set(...c.look)
      if (v.land > 0) v.b.lerp(v.a.set(-645, 150, 586), 1 - ease(1 - v.land)); cam.lookAt(v.b)
      avatar.root.visible = c.seen }
    } else {
      const t = stage === 'clouds' ? 0 : CALM ? ease(k) : ramp(k); setLens(cam, 2, 20000, 50)
      cam.position.copy(approach.eye.getPoint(t)); cam.lookAt(approach.look.getPoint(t, v.b))
      const near = v.b.distanceTo(cam.position); shot.current = { focus: CALM ? 0 : Math.max(0, Math.min(1, (t - 0.45) * 2)) * 0.8 * (1 - Math.max(0, k - 0.88) / 0.12), at: near, blur: CALM ? 0 : rampSpeed(k) * 0.35 * (1 - k), rays: 0.5 }
    }
    if (live.view && stage === 'done') { const [e, t] = live.view; cam.position.set(e[0], e[1], e[2]); cam.lookAt(t[0], t[1], t[2]) }
    const q = live.player; if (!rooms.on && !sub.on) { avatar.root.position.set(q.x, q.y, q.z); avatar.root.rotation.y = q.heading; avatar.animate(Math.hypot(q.vx, q.vz), q.y > 0.05, dt) }
    if (stage === 'done' && LEVEL.lens === 'always' && !rooms.on && !sub.on) shot.current = { focus: 0, at: 100, blur: 0, rays: 0.42 * Math.max(day * 0.45, dusk) }
    if (sun.current && kit.current) { const from = live.view && stage === 'done' ? cam.position : stage === 'done' ? q : v.b; v.a.copy(sun.current.userData.way ?? light.sun.value); kit.current.shadows.on ? kit.current.shadows.follow(from.x, 0, from.z, v.a) : sun.current.position.copy(v.a) }
    world.sea.follow(cam.position.x, cam.position.z); if (stage === 'done' && !rooms.on && !sub.on) world.meshes.grass.follow(live.view ? cam.position.x : q.x, live.view ? cam.position.z : q.z)
    const sky = live.sky, still = !!live.ride || !!sky || stage !== 'done', inner = rooms.on ? steps.current : Math.hypot(q.vx, q.vz)
    tickSounds(Math.min(raw, 0.2), { inside: rooms.on, under: sub.on, train: !!s.under?.riding, cub: !!live.ride, sky: sky ? sky.f.y : null, burn: !!sky && (sky.f.phase === 'up' || Math.sin(v.clock * 0.9) > 0.55), day, cloud: v.sky.cloud, rain: v.sky.rain, wind: Math.hypot(v.sky.x, v.sky.z), party: celebrating(live.time ?? Date.now()), thunder: !!s.weather?.thunder, talk: speaking() || s.panel === 'talk' || s.panel === 'cinema', step: still || (!rooms.on && q.y > 0.05) ? 0 : sub.on ? steps.current : inner })
    skyRef.current!.position.copy(cam.position); tickLights(performance.now() / 1000)

    // A few times a second: show nearby detail only, find the nearest building, and adapt to slow computers.
    v.slow += raw; v.frames++; v.sum += raw
    if (v.slow > 0.25) {
      v.slow = 0; for (const o of world.meshes.ranged) o.object.visible = Math.hypot(o.x - cam.position.x, o.z - cam.position.z) < (o.range * v.detail + 180) * (live.sky ? Math.min(3, 60 / cam.fov) : 1) && cam.position.y < 420
      if (rooms.on) rooms.check()
      else if (sub.on) { /* the subway keeps its own list */ }
      else if (stage === 'done' && !live.ride && !live.sky) { const pad = Math.hypot(q.x - PAD.x, q.z - PAD.z) < PAD.r + 2; if (pad !== s.pad) set({ pad }); const door = rooms.doorAt(q.x, q.z); if (door !== s.door) set({ door }); const n = world.solids.nearest(q.x, q.z, 6)?.solid.id ?? null; if (n !== s.near) set({ near: n }); const st = world.stages.find((g) => onStage([g], q.x, q.z, 1.5))?.id ?? null; if (st !== s.stage) set({ stage: st }); const sn = stationAt(q.x, q.z); if (sn !== s.station) set({ station: sn }) }
    }
    if (v.sum > 2) {
      live.fps = v.frames / v.sum; live.calls = gl.info.render.calls; live.triangles = gl.info.render.triangles; v.frames = 0; v.sum = 0
      // Already at the lowest sharpness and still slow: give up the lens, then thin the grass, then the shadows.
      if (live.fps < 24 && v.ratio <= 0.6 && strain.current < 3 && s.phase === 'city') { strain.current = (strain.current + 1) as Strain; if (!relief(strain.current).grass) world.meshes.grass.thin(); if (!relief(strain.current).shadows) kit.current?.shadows.off() }
      if (live.fps < 26 && v.ratio > 0.6) { v.ratio = Math.max(0.6, v.ratio - 0.2); v.detail = Math.max(0.45, v.detail - 0.2); gl.setPixelRatio(v.ratio) }
      else if (!LOW && live.fps > 55 && v.ratio < Math.min(window.devicePixelRatio, TOP + 0.25)) { v.ratio = Math.min(window.devicePixelRatio, TOP + 0.25, v.ratio + 0.1); v.detail = Math.min(1, v.detail + 0.1); gl.setPixelRatio(v.ratio) }
    }
  })

  return (
    <>
      <hemisphereLight ref={fill} args={['#cfe0f2', '#8a7a62', 1.55]} />
      <directionalLight ref={sun} color="#ffe2bd" intensity={2.7} />
      <primitive object={world.space.root} />
      <group ref={cityRoot} visible={false}>
        <primitive object={world.sea.mesh} />
        <primitive object={world.meshes.root} /><primitive object={world.landmarks} /><primitive object={world.traffic.root} /><primitive object={world.ads.root} /><primitive object={world.air.root} /><primitive object={sub.root} /><primitive object={avatar.root} /><primitive object={cub} /><primitive object={rooms.root} /><primitive object={rain.root} />{party && <primitive object={party.root} />}
        <Signs world={world} /><Marker world={world} />
      </group>
      <mesh ref={skyRef} visible={false} renderOrder={-40} material={sky} frustumCulled={false}><sphereGeometry args={[15000, 24, 16]} /></mesh>
    </>
  )
}
function setLens(c: THREE.PerspectiveCamera, near: number, far: number, fov: number) { if (c.near !== near || c.far !== far || c.fov !== fov) { c.near = near; c.far = far; c.fov = fov; c.updateProjectionMatrix() } }

/** Name boards on every named building, taken from the database. */
function Signs({ world }: { world: World }) {
  const deeds = use((s) => s.deeds)
  const group = useMemo(() => {
    const g = new THREE.Group()
    for (const b of world.city.buildings) {
      const name = b.central && deeds[b.id]?.display_name; if (!name) continue
      let best = 0, A: Pt = b.pts[0], B: Pt = b.pts[1]
      b.pts.forEach((p, i) => { const q = b.pts[(i + 1) % b.pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best) { best = l; A = p; B = q } })
      let nx = (B[1] - A[1]) / best, nz = -(B[0] - A[0]) / best; const x = (A[0] + B[0]) / 2, z = (A[1] + B[1]) / 2; if (nx * (x - b.x) + nz * (z - b.z) < 0) { nx = -nx; nz = -nz }
      const w = Math.min(best * 0.85, 16), o = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 6), new THREE.MeshBasicMaterial({ map: textTexture(name, { w: 768, h: 128, bg: '#102a43' }) }))
      o.position.set(x + nx * 0.35, Math.min(b.h - w / 12, 5.2), z + nz * 0.35); o.rotation.y = Math.atan2(nx, nz); g.add(o)
    }
    return g
  }, [deeds, world])
  useEffect(() => () => group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); const m = o.material as THREE.MeshBasicMaterial; m.map?.dispose(); m.dispose() } }), [group])
  return <primitive object={group} />
}

/** A glowing outline around the building you are next to. Green = for sale, gold = yours, blue = taken. */
function Marker({ world }: { world: World }) {
  const near = use((s) => s.near), deed = use((s) => (s.near ? s.deeds[s.near] : undefined)), mine = use((s) => !!s.near && !!s.me?.buildings.includes(s.near))
  const g = useMemo(() => { const b = world.city.buildings.find((q) => q.id === near); if (!b) return null; const m = new Mesher(); m.ribbon(b.pts, 0.7, 0.14, new THREE.Color('#ffffff'), true); return m.build() }, [near, world])
  useEffect(() => () => g?.dispose(), [g])
  return g && <mesh geometry={g}><meshBasicMaterial color={mine ? '#ffc93c' : deed?.status === 'available' ? '#3ddc84' : '#5aa9ff'} /></mesh>
}

function Scene() { const w = useWorld(); return w && <Director world={w} /> }

export default function Game() {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement).closest?.('input,textarea,select,button,a')
    const down = (e: KeyboardEvent) => {
      const s = get()
      if (s.phase === 'intro' && (e.code === 'Escape' || e.code === 'Enter')) { live.introTime = INTRO_LENGTH; return }
      if (e.code === 'Escape' && live.ride) { live.ride.t = live.ride.time; return }
      if (e.code === 'Escape' && live.sky && !s.panel) { live.land(); return }
      if (e.code === 'Escape' && s.panel) { set({ panel: null }); return }
      if (s.phase !== 'city' || s.panel || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
      if (e.code === 'KeyE' || e.code === 'KeyQ') act(e.code === 'KeyQ')
      else if (e.code === 'KeyM') set({ panel: 'map' })
      else if (e.code === 'KeyN') set({ sounds: !s.sounds })
      else if (e.code === 'KeyV') setView(nextView(s.view))
      else { live.keys.add(e.code); if (e.code === 'Space' && !e.repeat) live.jump = true } // a quick tap counts, even between two slow frames
    }
    const up = (e: KeyboardEvent) => live.keys.delete(e.code), clear = () => live.keys.clear()
    addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', clear)
    return () => { removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', clear) }
  }, [])
  useEffect(() => {
    // One finger or the mouse looks around, two fingers zoom. The walking stick is a separate control, so both thumbs work at once.
    const el = box.current!, at = new Map<number, { x: number; y: number }>(), zoom = (k: number) => { live.zoom = Math.max(2.2, Math.min(40, live.zoom * k)) }, gap = () => { const [a, b] = [...at.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1 }
    const d = (e: PointerEvent) => { if (at.size > 1) return; at.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId); (document.activeElement as HTMLElement)?.blur?.() }
    const m = (e: PointerEvent) => {
      const p = at.get(e.pointerId); if (!p) return
      if (at.size === 1) { const k = (e.pointerType === 'touch' ? 1.5 : 1) * (live.sky && (live.cam === 'eye' || live.cam === 'top') ? fovFor(live.zoom) / 60 : 1); live.yaw -= (e.clientX - p.x) * 0.005 * k; live.pitch = clampPitch(live.pitch + (e.clientY - p.y) * 0.004 * k, live.cam); p.x = e.clientX; p.y = e.clientY } else { const was = gap(); p.x = e.clientX; p.y = e.clientY; zoom(was / gap()) }
    }
    const u = (e: PointerEvent) => { at.delete(e.pointerId) }, w = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)) }
    el.addEventListener('pointerdown', d); el.addEventListener('pointermove', m); el.addEventListener('pointerup', u); el.addEventListener('pointercancel', u); el.addEventListener('wheel', w, { passive: false })
    return () => { el.removeEventListener('pointerdown', d); el.removeEventListener('pointermove', m); el.removeEventListener('pointerup', u); el.removeEventListener('pointercancel', u); el.removeEventListener('wheel', w) }
  }, [])
  return <div ref={box} className="stage"><Canvas dpr={1} gl={{ antialias: QUALITY === 'high', powerPreference: 'high-performance' }} camera={{ position: [58, 26, 262], fov: 45, near: 0.5, far: 7000 }}><Scene /></Canvas></div>
}
