// Floor plans for every building: where the walls, doors, lifts and rooms are. No drawing here, so it can be tested.
// Plans use their own axes: x runs along the front of the building, +z points out of the front door.
import { CINEMA, CINEMA_HOST } from './cinema'
import { type Solid, SolidGrid } from './collision'
import { inPolygon } from './island'
import type { Building, City, Pt } from './types'

/** What the staff in a room do for visitors. The same word names the window that opens. */
export type Work = 'account' | 'directory' | 'wallet' | 'homes' | 'travel' | 'satellites' | 'jasvo' | 'atir' | 'adverts' | 'owner'
export type RoomKind = 'lobby' | 'office' | 'meeting' | 'service' | 'lab' | 'servers' | 'cafe' | 'workshop' | 'studio' | 'lounge' | 'class' | 'kitchen' | 'owner' | 'control' | 'deck' | 'cinema' | 'closed'
export interface Box { x0: number; z0: number; x1: number; z1: number }
export interface Room extends Box { name: string; kind: RoomKind; /** Middle of the doorway, if the room has one. */ door?: { x: number; z: number } }
export type SpotKind = 'exit' | 'lift' | 'cab' | 'stairs' | 'host' | 'screen' | 'desk' | 'closed'
export interface Spot { kind: SpotKind; x: number; z: number; r: number; label: string; /** Desks only: the window it opens. */ opens?: Work }
export interface FloorPlan { w: number; d: number; rooms: Room[]; walls: Box[]; furniture: Piece[]; spots: Spot[]; start: Pt; /** Where you step out of the lift or stairs. */ landing: Pt; /** Middle of the lift doorway. The car is behind it, towards -z. */ lift?: { x: number; z: number }; host?: { x: number; z: number; id: string } }
export interface Piece extends Box { h: number; y?: number; look: string; /** Walk-through pieces, such as rugs. */ soft?: boolean }
export interface FloorInfo { n: number; label: string; name: string; y: number; /** Centre and size of the floor in building axes. */ cx: number; cz: number; w: number; d: number; rooms: [string, RoomKind][]; open?: RoomKind }
export interface Door { x: number; z: number; nx: number; nz: number }
export interface Interior { id: string; x: number; z: number; /** Turns plan axes into city axes. */ turn: number; door: Door; floors: FloorInfo[]; host?: string }

export const CEILING = 3.2, STOREY = 4.4, DOORWAY = 1.7, /** Lift car: width, depth and door width. */ CAR = { w: 3, d: 2.6, door: 1.6 }
const T = 0.1 // half the thickness of a wall

/** City position of a point given in plan axes. */
export const toCity = (i: { x: number; z: number; turn: number }, x: number, z: number): Pt => { const c = Math.cos(i.turn), s = Math.sin(i.turn); return [i.x + x * c + z * s, i.z - x * s + z * c] }
export const toPlan = (i: { x: number; z: number; turn: number }, x: number, z: number): Pt => { const c = Math.cos(i.turn), s = Math.sin(i.turn), a = x - i.x, b = z - i.z; return [a * c - b * s, a * s + b * c] }

// ---------- Doors: on the wall nearest a street
type Seg = { a: Pt; b: Pt; w: number }
export function streetFinder(city: City) {
  const cells = new Map<string, Seg[]>(), S = 60
  for (const r of city.roads) for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i], seg = { a, b, w: r.w }, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 30)), seen = new Set<string>(); for (let k = 0; k <= n; k++) { const c = `${Math.floor((a[0] + ((b[0] - a[0]) * k) / n) / S)},${Math.floor((a[1] + ((b[1] - a[1]) * k) / n) / S)}`; if (!seen.has(c)) { seen.add(c); const l = cells.get(c); if (l) l.push(seg); else cells.set(c, [seg]) } } }
  return (x: number, z: number) => {
    let best = 160; const i = Math.floor(x / S), j = Math.floor(z / S)
    for (let u = i - 2; u <= i + 2; u++) for (let v = j - 2; v <= j + 2; v++) for (const s of cells.get(`${u},${v}`) ?? []) { const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], t = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(x - s.a[0] - dx * t, z - s.a[1] - dz * t) - s.w / 2) }
    return best
  }
}
export function doorOf(b: Building, street: (x: number, z: number) => number, solids: SolidGrid): Door | null {
  let best: Door | null = null, low = Infinity
  b.pts.forEach((p, i) => {
    const q = b.pts[(i + 1) % b.pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 2.6) return
    const x = (p[0] + q[0]) / 2, z = (p[1] + q[1]) / 2; let nx = (q[1] - p[1]) / l, nz = -(q[0] - p[0]) / l; if (inPolygon(x + nx * 0.3, z + nz * 0.3, b.pts)) { nx = -nx; nz = -nz }
    const blocked = solids.inside(x + nx * 0.9, z + nz * 0.9) || solids.inside(x + nx * 1.8, z + nz * 1.8), score = street(x, z) + (blocked ? 500 : 0) - Math.min(l, 20) * 0.35
    if (score < low) { low = score; best = blocked ? null : { x, z, nx, nz } }
  })
  return best
}

/** Largest level rectangle inside a footprint, in the plan axes of its door. */
function largestRoom(pts: Pt[], frame: { x: number; z: number; turn: number }, maxW: number, maxD: number): { cx: number; cz: number; w: number; d: number } | null {
  const p = pts.map(([x, z]) => toPlan(frame, x, z)), x0 = Math.min(...p.map((a) => a[0])), x1 = Math.max(...p.map((a) => a[0])), z0 = Math.min(...p.map((a) => a[1])), z1 = Math.max(...p.map((a) => a[1]))
  const S = Math.max(0.5, Math.min(x1 - x0, z1 - z0) / 40), nx = Math.floor((x1 - x0) / S), nz = Math.floor((z1 - z0) / S), run = new Array(nx).fill(0); let best: any = null, top = 0
  const rows = Array.from({ length: nz + 1 }, (_, j) => Array.from({ length: nx + 1 }, (_, i) => inPolygon(x0 + Math.min(i * S, x1 - x0 - 0.02) + 0.01, z0 + Math.min(j * S, z1 - z0 - 0.02) + 0.01, p)))
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) run[i] = rows[j][i] && rows[j][i + 1] && rows[j + 1][i] && rows[j + 1][i + 1] ? run[i] + 1 : 0
    for (let i = 0; i < nx; i++) { let h = Infinity; for (let k = i; k < nx && run[k]; k++) { h = Math.min(h, run[k]); const w = Math.min(maxW, (k - i + 1) * S), d = Math.min(maxD, h * S), a = w * d; if (a > top) { top = a; best = { cx: x0 + ((i + k + 1) / 2) * S, cz: z0 + (j + 1) * S - d / 2, w, d } } } }
  }
  return best && best.w > 3.1 && best.d > 3.1 ? { ...best, w: best.w - 0.5, d: best.d - 0.5 } : null
}

/** Rooms in ordinary buildings that the building's owner rents out carry their floor and number: "Office 12-3". */
export const officeId = (room: string) => /^Office (\d{1,3}-\d{1,2})$/.exec(room)?.[1] ?? null
const OFFICES = ['Design studio', 'Web studio', 'App studio', 'Video editing', 'Marketing', 'Writers\' room', 'Accounts', 'Legal desk', 'Photo studio', 'Data team', 'Translation', 'Support desk', 'Architects', 'Music studio', 'Online school', 'Sales team']
const seed = (id: string) => { let h = 2166136261; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619); return h >>> 0 }
/** Share of the footprint still standing at a given height of a skyscraper. */
const slim = (style: number, k: number) => [k < 0.16 ? 1 : k < 0.36 ? 0.86 : k < 0.74 ? 0.7 : k < 0.87 ? 0.54 : 0.38, k < 0.05 ? 1 : 0.73, k < 0.04 ? 1 : 0.7, k < 0.05 ? 1 : 0.88 - k * 0.24, k < 0.62 ? 0.95 : k < 0.84 ? 0.78 : 0.56][style] ?? 1

export function interiorOf(b: Building, door: Door): Interior | null {
  const turn = Math.atan2(door.nx, door.nz), frame = { x: b.x, z: b.z, turn }, base = largestRoom(b.pts, frame, 46, 34); if (!base) return null
  if (b.id === CINEMA) return { id: b.id, x: b.x, z: b.z, turn, door, host: CINEMA_HOST, floors: [{ n: 0, label: 'G', name: 'Foyer', y: 0.25, ...base, rooms: [['Screen one', 'cinema'], ['Snack bar', 'cafe'], ['Screen two', 'cinema']] }] }
  const s = seed(b.id), H = b.style === undefined ? b.h : b.h * [0.93, 0.95, 0.95, 0.8, 1][b.style], n = Math.max(1, Math.min(100, Math.floor(H / STOREY))), floors: FloorInfo[] = []
  for (let i = 0; i < n; i++) {
    if (i && b.style !== undefined && b.style !== 3 && slim(b.style, (i * STOREY - 0.3) / b.h) !== slim(b.style, (i * STOREY + CEILING) / b.h)) continue // machine floor where the tower steps in
    const k = b.style === undefined ? 1 : slim(b.style, (i * STOREY + CEILING) / b.h), w = base.w * k - (k < 1 ? 1 : 0), d = base.d * k - (k < 1 ? 1 : 0); if (w < 2.6 || d < 2.6) break
    // Upstairs nearly every room is an office to rent; each floor shares a meeting room and a kitchen.
    const names = Array.from({ length: 16 }, (_, j): [string, RoomKind] => (i && j === 3 ? [`Meeting room ${i}`, 'meeting'] : i && j === 5 ? ['Kitchen', 'kitchen'] : i ? [`Office ${i}-${j + 1}`, 'office'] : [OFFICES[((s + j * 5) >>> 5) % OFFICES.length], 'office']))
    floors.push({ n: i, label: i ? String(i) : 'G', name: i ? `Floor ${i}` : 'Ground floor', y: i * STOREY + 0.25, cx: base.cx * (k < 1 ? k : 1), cz: base.cz * (k < 1 ? k : 1), w, d, rooms: names })
  }
  return floors.length ? { id: b.id, x: b.x, z: b.z, turn, door, floors } : null
}

/** Rooms in the landmarks where visitors get something done, and what the button says. */
export const DESKS: Record<string, [Work, string]> = {
  'New member desk': ['account', 'Open your account'], 'Website booking': ['directory', 'Find someone to build a website'], 'App booking': ['directory', 'Find someone to build an app'], 'Video editing booking': ['directory', 'Find a video editor'], 'Design booking': ['directory', 'Find a designer'], 'Ads reception': ['adverts', 'Adverts in the city'], 'City control room': ['owner', 'Open the control room'],
  'Jasvo AI room': ['jasvo', 'Meet Jasvo AI'], 'Travel desk': ['travel', 'Take a Deon Cub'], 'Satellite gallery': ['satellites', 'See the satellites'], 'Find-a-team corner': ['directory', 'Find a freelancer or a team'],
  'Coin desk': ['wallet', 'Open your wallet'], 'Buildings desk': ['homes', 'See buildings for sale'], 'Data shop': ['atir', 'Buy data, minutes or SMS'],
}
// ---------- The landmarks have their own floors and rooms
const list = (names: string, kind: RoomKind): [string, RoomKind][] => names.split('|').map((n) => [n, kind])
const V = { cx: 18, cz: 0, w: 38, d: 27 }, POD = { cx: 0, cz: 0, w: 60, d: 38 }
type Def = Partial<FloorInfo> & { name: string; rooms: [string, RoomKind][] }
const LANDMARK_FLOORS: Record<string, { host: string; size: { cx: number; cz: number; w: number; d: number }; floors: Def[] }> = {
  'venus-tower': { host: 'venus-tower', size: POD, floors: [
    { name: 'Reception', rooms: [...list('Visitor lounge', 'lounge'), ...list('Help desk|New member desk', 'service'), ...list('Cafe', 'cafe'), ...list('Post room|First aid|Security', 'closed')] },
    { name: 'Service centre', rooms: [...list('Website booking|App booking|Video editing booking|Design booking', 'service'), ...list('Client lounge', 'lounge'), ...list('Project desk|Quality desk', 'office'), ...list('Call booths|Archive', 'closed'), ...list('Video suite', 'studio'), ...list('Kitchen', 'kitchen')] },
    { name: 'Meeting rooms', rooms: [...list('Nairobi room|Mombasa room|Kisumu room|Nakuru room|Eldoret room|Lamu room', 'meeting'), ...list('Waiting lounge', 'lounge'), ...list('Boardroom', 'meeting'), ...list('Live 3D meetings, opening soon|Phone booths', 'closed')] },
    { name: 'Ads office', rooms: [...list('Ads reception', 'service'), ...list('Creative studio|Billboard studio', 'studio'), ...list('Approvals desk|Campaign desk', 'office'), ...list('Pitch room', 'meeting'), ...list('Print room|Archive', 'closed')], y: 19.2 },
    { name: 'Staff offices', rooms: [...list('Design team|Engineering team|Video team|Writing team|Customer care|Finance|People and hiring|Safety and reports', 'office'), ...list('Team meeting room', 'meeting'), ...list('Staff kitchen', 'kitchen'), ...list('Training room', 'class')], y: 23.6 },
    ...Array.from({ length: 12 }, (_, i): Def => ({ ...V, n: 10 + i * 5, name: `Freelancers ${i + 1}`, y: 40 + i * 21, rooms: [...list(`Freelancer office ${i + 1}A|Freelancer office ${i + 1}B|Freelancer office ${i + 1}C`, 'office'), ...list('Shared studio', 'studio'), ...list('Meeting room', 'meeting'), ...list(`Office ${i + 1}D, to let|Office ${i + 1}E, to let|Office ${i + 1}F, to let`, 'closed'), ...list('Kitchen', 'kitchen')] })),
    { ...V, n: 72, name: 'Owner\'s floor', y: 300, rooms: [...list('Owner\'s office', 'owner'), ...list('Private meeting room', 'meeting'), ...list('Assistant', 'office'), ...list('Lounge', 'lounge'), ...list('City control room', 'control')] },
    { name: 'Sky deck', n: 80, cx: -14, cz: 0, w: 46, d: 34, y: 356.6, rooms: [], open: 'deck' }] },
  'teravex-labs': { host: 'teravex-labs', size: { cx: 0, cz: 0, w: 58, d: 36 }, floors: [
    { name: 'Reception', rooms: [...list('Visitor lounge', 'lounge'), ...list('Jasvo AI room', 'lab'), ...list('Cafe', 'cafe'), ...list('Security', 'closed')] },
    { name: 'AI research', rooms: [...list('Language lab|Vision lab|Speech lab|Robotics lab', 'lab'), ...list('Paper room', 'meeting'), ...list('Research desk', 'office'), ...list('Clean room', 'closed')] },
    { name: 'Computing', rooms: [...list('Server hall A|Server hall B|Server hall C', 'servers'), ...list('Network control', 'control'), ...list('Power room', 'closed')] },
    { name: 'Learning', rooms: [...list('Class one|Class two|Class three', 'class'), ...list('Library', 'lounge'), ...list('Mentors', 'office')] }] },
  'deon-industries': { host: 'deon-industries', size: { cx: 0, cz: 0, w: 58, d: 36 }, floors: [
    { name: 'Dispatch hall', rooms: [...list('Rider lounge', 'lounge'), ...list('Dispatch room', 'control'), ...list('Travel desk', 'service'), ...list('Charging bay', 'closed')] },
    { name: 'Workshop', rooms: [...list('Cub assembly|Battery bench|Wheel bench', 'workshop'), ...list('Test control', 'control'), ...list('Paint shop', 'closed')] },
    { name: 'Design', rooms: [...list('Design studio', 'studio'), ...list('Engineering|Route planning', 'office'), ...list('Review room', 'meeting'), ...list('Kitchen', 'kitchen')] }] },
  'pruden-industries': { host: 'pruden-industries', size: { cx: 0, cz: 0, w: 40, d: 28 }, floors: [
    { name: 'Reception', rooms: [...list('Visitor lounge', 'lounge'), ...list('Satellite gallery', 'lab')] },
    { name: 'Ground station', rooms: [...list('Flight control|Signals', 'control'), ...list('Orbit planning', 'office'), ...list('Briefing room', 'meeting'), ...list('Antenna room', 'closed')] },
    { name: 'Satellite works', rooms: [...list('Assembly bench|Solar panel bench', 'workshop'), ...list('Test lab', 'lab'), ...list('Clean room', 'closed')] }] },
  'tech-house': { host: 'tech-house', size: { cx: 0, cz: 0, w: 38, d: 26 }, floors: [
    { name: 'Cyber cafe', rooms: [...list('Coffee bar', 'cafe'), ...list('Computer room', 'office'), ...list('Find-a-team corner', 'lounge')], open: 'cafe' },
    { name: 'Makers', rooms: [...list('Maker space|Electronics bench', 'workshop'), ...list('Class one|Class two', 'class'), ...list('Recording booth', 'studio')] },
    { name: 'Startups', rooms: [...list('Startup desk one|Startup desk two|Startup desk three', 'office'), ...list('Pitch room', 'meeting'), ...list('Desk four, to let', 'closed')] }] },
  'kito-exchange': { host: 'kito-exchange', size: { cx: 0, cz: 0, w: 30, d: 22 }, floors: [
    { name: 'Exchange hall', rooms: [...list('Coin desk|Buildings desk', 'service')] },
    { name: 'Offices', rooms: [...list('Records', 'office'), ...list('Meeting room', 'meeting'), ...list('Vault', 'closed')] }] },
  'artir-networks': { host: 'artir-networks', size: { cx: 0, cz: 0, w: 36, d: 26 }, floors: [
    { name: 'Data center', rooms: [...list('Data shop', 'service'), ...list('Server hall', 'servers'), ...list('Visitor lounge', 'lounge'), ...list('Network control', 'control')] },
    { name: 'Server halls', rooms: [...list('Server hall A|Server hall B|Server hall C', 'servers'), ...list('Control room', 'control'), ...list('Cooling and power', 'closed'), ...list('Engineers', 'office')] },
    { name: 'Offices', rooms: [...list('Planning|Field teams|Research', 'office'), ...list('Meeting room', 'meeting'), ...list('Kitchen', 'kitchen')] }] },
}
export function landmarkInterior(l: { id: string; x: number; z: number; r: number }, solids: SolidGrid): Interior | null {
  const def = LANDMARK_FLOORS[l.id]; if (!def) return null
  let z = l.z + l.r + 14; while (z > l.z && !solids.near(l.x, z, 0.1).some((s) => s.id === l.id && inPolygon(l.x, z, s.pts))) z -= 0.1
  return { id: l.id, x: l.x, z: l.z, turn: 0, door: { x: l.x, z, nx: 0, nz: 1 }, host: def.host, floors: def.floors.map((f, i) => { const n = f.n ?? i; return { ...def.size, y: i * STOREY + 0.2, ...f, n, label: n ? String(n) : 'G' } }) }
}

// ---------- One floor
/** Lays out a floor: lobby or offices either side of a corridor, with lift and stairs by the west wall. */
export function planFloor(f: FloorInfo, floors: number, host?: string): FloorPlan {
  const { w, d } = f, X = w / 2, Z = d / 2, ground = f.n === 0, rooms: Room[] = [], walls: Box[] = [], spots: Spot[] = [], wall = (x0: number, z0: number, x1: number, z1: number) => { if (x1 - x0 > 0.05 || z1 - z0 > 0.05) walls.push({ x0: Math.min(x0, x1) - T, z0: Math.min(z0, z1) - T, x1: Math.max(x0, x1) + T, z1: Math.max(z0, z1) + T }) }
  const big = w >= 18 && d >= 13, mid = !big && w >= 11 && d >= 8, up = floors > 1
  let names = [...f.rooms]; const next = (): [string, RoomKind] => names.shift() ?? ['Store room', 'closed']
  /** A row of rooms between x0 and x1, with doors in the wall at "front". */
  const row = (x0: number, x1: number, back: number, front: number, size: number) => {
    const n = Math.max(1, Math.floor((x1 - x0) / size)), step = (x1 - x0) / n; let from = x0
    for (let i = 0; i < n; i++) {
      const a = x0 + i * step, b = a + step, c = (a + b) / 2, [name, kind] = next(); rooms.push({ name, kind, x0: a, x1: b, z0: Math.min(back, front), z1: Math.max(back, front), door: { x: c, z: front } })
      if (i) wall(a, back, a, front)
      if (kind === 'closed') spots.push({ kind: 'closed', x: c, z: front, r: 1.6, label: name }); else { wall(from, front, c - DOORWAY / 2, front); from = c + DOORWAY / 2 }
    }
    wall(from, front, x1, front)
  }
  let landing: Pt = [0, Z - 1.6], core = -X, lifted: FloorPlan['lift']
  const lifts = (z: number, back: number, lift: boolean) => { // lift car and stairwell; you use them from the corridor
    let x = -X; if (lift) { // a real car you walk into, with sliding doors; its west wall is the glass of the building
      const c = x + CAR.w / 2; rooms.push({ name: 'Lift', kind: 'closed', x0: x, x1: x + CAR.w, z0: z - CAR.d, z1: z }); spots.push({ kind: 'lift', x: c, z: z + 0.8, r: 1.7, label: 'Lift' }, { kind: 'cab', x: c, z: z - 1.4, r: 1.25, label: 'Lift' }); lifted = { x: c, z }
      wall(x, z, c - CAR.door / 2, z); wall(c + CAR.door / 2, z, x + CAR.w, z); wall(x, z - CAR.d, x + CAR.w, z - CAR.d); x += CAR.w; wall(x, back, x, z)
    }
    rooms.push({ name: 'Stairs', kind: 'closed', x0: x, x1: x + 3, z0: back, z1: z }); spots.push({ kind: 'stairs', x: x + 1.5, z: z + 0.8, r: 1.4, label: 'Stairs' }); x += 3; wall(x, back, x, z); wall(lift ? -X + CAR.w : -X, z, x, z); landing = [-X + 1.5, z + 1.3]; core = x
  }
  const hall = f.open ?? 'lobby'
  if (f.open === 'deck') { lifts(-Z + 4, -Z, true); rooms.push({ name: f.name, kind: 'deck', x0: -X, x1: X, z0: -Z + 4, z1: Z }); wall(core, -Z, core, -Z + 4) }
  else if (big) {
    if (up) lifts(-1.6, -Z, true)
    row(core, X, -Z, -1.6, f.rooms.some((q) => q[1] === 'cinema') ? w / 3 - 0.01 : 6.4)
    if (ground) rooms.push({ name: f.name, kind: hall, x0: -X, x1: X, z0: -1.6, z1: Z }); else row(-X, X, Z, 1.6, 7)
  } else if (mid) {
    const z = Math.max(-Z + 4, Z - (ground ? Math.max(3.4, d * 0.5) : 2.6)); if (up) lifts(z, -Z, true); row(core, X, -Z, z, 5); rooms.push({ name: f.name, kind: ground ? hall : 'lounge', x0: -X, x1: X, z0: z, z1: Z })
  } else {
    if (up) { spots.push({ kind: 'stairs', x: -X + 1.4, z: -Z + 1.2, r: 1.5, label: 'Stairs' }); landing = [-X + 1.6, -Z + 1.8] }
    const [name, kind] = ground ? [f.name, 'service' as RoomKind] : f.rooms.find((q) => q[1] !== 'closed')!; rooms.push({ name, kind, x0: -X, x1: X, z0: -Z, z1: Z })
  }
  // Outer walls, with the front door on the ground floor
  wall(-X, -Z, X, -Z); wall(-X, -Z, -X, Z); wall(X, -Z, X, Z); if (ground) { wall(-X, Z, -1.1, Z); wall(1.1, Z, X, Z); walls.push({ x0: -1.1, x1: 1.1, z0: Z + 0.1, z1: Z + 0.3 }); spots.push({ kind: 'exit', x: 0, z: Z - 0.5, r: 1.5, label: 'Way out' }) } else wall(-X, Z, X, Z)
  for (const r of rooms) if (r.kind === 'cinema') spots.push({ kind: 'screen', x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, r: Math.min(r.x1 - r.x0, r.z1 - r.z0) / 2 - 0.6, label: r.name })
  for (const r of rooms) { const job = r.door && DESKS[r.name]; if (job) { const cx = (r.x0 + r.x1) / 2, away = r.door!.z > (r.z0 + r.z1) / 2 ? 1 : -1; spots.push({ kind: 'desk', x: cx, z: (away > 0 ? r.z0 : r.z1) + away * Math.min(3.9, (r.z1 - r.z0) * 0.6), r: 2.3, label: job[1], opens: job[0] }) } }
  const furniture: Piece[] = []; for (const r of rooms) furnish(r, furniture)
  let who: FloorPlan['host'], start = Z - 1.5
  if (ground) { const r = (rooms.find((q) => !q.door && q.name === f.name) ?? rooms[0]), z = big ? r.z0 + (r.z1 - r.z0) * 0.34 : r.z0 + 1.2, desk = Math.min(4, w * 0.3); if (big) start = Math.min(start, Math.max(Z - 4.6, z + 2.6)); if (big || mid) { furniture.push({ x0: -desk / 2, x1: desk / 2, z0: z + 0.7, z1: z + 1.5, h: 1.1, look: 'desk' }, { x0: -desk / 2 + 0.3, x1: -desk / 2 + 0.9, z0: z + 0.9, z1: z + 1, y: 1.1, h: 0.4, look: 'screen', soft: true }) } if (host) { who = { x: 0, z, id: host }; spots.push({ kind: 'host', x: 0, z: z + (big || mid ? 1.8 : 0.8), r: 2.2, label: '' }) } }
  // Nothing may stand in a doorway, by the lift or in the way in
  const keep = [...rooms.filter((r) => r.door && r.kind !== 'closed').map((r) => ({ ...r.door!, r: 1.35 })), ...spots.filter((s) => s.kind !== 'closed' && s.kind !== 'host' && s.kind !== 'screen' && s.kind !== 'desk').map((s) => ({ x: s.x, z: s.z, r: 1.5 })), { x: landing[0], z: landing[1], r: 0.9 }]
  const clear = furniture.filter((p) => p.soft || !keep.some((k) => Math.hypot(Math.max(p.x0 - k.x, 0, k.x - p.x1), Math.max(p.z0 - k.z, 0, k.z - p.z1)) < k.r))
  return { w, d, rooms, walls, furniture: clear, spots, start: [0, start], landing, lift: lifted, host: who }
}

function furnish(r: Room, out: Piece[]) {
  const w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, south = r.door ? r.door.z > cz : true, back = south ? r.z0 : r.z1, into = south ? 1 : -1
  const put = (x: number, z: number, a: number, b: number, h: number, look: string, y = 0, soft = y > 0) => { const p = { x0: x - a / 2, x1: x + a / 2, z0: z - b / 2, z1: z + b / 2, h, look, y, soft }; if (p.x0 > r.x0 + 0.12 && p.x1 < r.x1 - 0.12 && p.z0 > r.z0 + 0.12 && p.z1 < r.z1 - 0.12) out.push(p) }
  const desk = (x: number, z: number) => { put(x, z, 1.6, 0.75, 0.74, 'wood'); put(x, z - 0.2 * into, 0.6, 0.06, 0.42, 'screen', 0.78); put(x, z + 0.75 * into, 0.5, 0.5, 0.9, 'chair') }
  const sofa = (x: number, z: number) => { put(x, z, 2, 0.8, 0.45, 'sofa'); put(x, z - 0.32 * into, 2, 0.16, 0.45, 'sofa', 0.45) }
  const plant = (x: number, z: number) => { put(x, z, 0.45, 0.45, 0.5, 'pot'); put(x, z, 0.75, 0.75, 0.9, 'leaf', 0.5) }
  const rows = (sx: number, sz: number, f: (x: number, z: number) => void, from = 1.4) => { const nx = Math.max(1, Math.floor((w - 1) / sx)), nz = Math.max(1, Math.floor((d - from - 1.6) / sz)); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) f(cx + (i - (nx - 1) / 2) * sx, back + into * (from + j * sz)) }
  const board = (look = 'board') => put(cx, back + 0.17 * into, Math.min(2.6, w - 1), 0.08, 1.2, look, 1.1)
  switch (r.kind) {
    case 'office': rows(2.5, 2.3, desk); plant(r.x0 + 0.6, back + 0.7 * into); break
    case 'meeting': { board('screen'); const l = Math.min(w - 2.4, 4.6), b = Math.min(1.5, d * 0.3); put(cx, cz, l, b, 0.74, 'wood'); for (let x = -l / 2 + 0.5; x <= l / 2 - 0.4; x += 0.95) for (const s of [-1, 1]) put(cx + x, cz + s * (b / 2 + 0.45), 0.5, 0.5, 0.9, 'chair'); break }
    case 'service': put(cx, back + 1.9 * into, Math.min(3.4, w - 2), 0.8, 1.05, 'desk'); put(cx - 0.6, back + 1.9 * into, 0.6, 0.08, 0.42, 'screen', 1.05); board(); for (const s of [-1, 1]) put(cx + s * 0.8, back + 3.6 * into, 0.5, 0.5, 0.9, 'chair'); plant(r.x1 - 0.7, back + 0.7 * into); break
    case 'lab': rows(3, 2.6, (x, z) => { put(x, z, 2.2, 0.8, 0.92, 'white'); put(x - 0.5, z, 0.5, 0.06, 0.4, 'screen', 0.92); put(x + 0.5, z, 0.3, 0.3, 0.35, 'glow', 0.92) }); board('screen'); break
    case 'servers': rows(1.6, 2.4, (x, z) => { put(x, z, 0.9, 1, 2.1, 'rack'); put(x, z + 0.52 * into, 0.6, 0.03, 1.5, 'glow', 0.3) }, 1.2); break
    case 'control': board('screen'); put(r.x0 + 1.6, back + 0.17 * into, Math.min(1.6, w / 4), 0.08, 1, 'screen', 1.2); put(r.x1 - 1.6, back + 0.17 * into, Math.min(1.6, w / 4), 0.08, 1, 'screen', 1.2); rows(2.5, 2.2, desk, 2.4); break
    case 'workshop': rows(3.2, 2.8, (x, z) => { put(x, z, 2.4, 1, 0.9, 'bench'); put(x - 0.6, z, 0.5, 0.4, 0.25, 'amber', 0.9); put(x + 0.4, z, 0.7, 0.3, 0.18, 'metal', 0.9) }); board(); break
    case 'studio': rows(2.8, 2.6, desk); board('amber'); put(r.x1 - 0.8, back + into, 0.5, 0.5, 1.7, 'metal'); break
    case 'lounge': sofa(cx, back + 0.9 * into); put(cx, back + 2.2 * into, 1.1, 0.6, 0.4, 'wood'); put(cx, back + 1.8 * into, Math.min(3.4, w - 1), 2.6, 0.02, 'rug', 0, true); plant(r.x0 + 0.7, back + 0.7 * into); plant(r.x1 - 0.7, back + 0.7 * into); break
    case 'class': board('screen'); rows(1.9, 1.7, (x, z) => { put(x, z, 1.2, 0.5, 0.72, 'wood'); put(x, z + 0.6 * into, 0.45, 0.45, 0.85, 'chair') }, 2.2); break
    case 'kitchen': put(cx, back + 0.5 * into, w - 1, 0.65, 0.92, 'white'); put(r.x1 - 1, back + 0.5 * into, 0.8, 0.7, 2, 'metal'); put(cx, cz + 0.6 * into, 1.4, 0.9, 0.74, 'wood'); for (const s of [-1, 1]) put(cx + s * 1.05, cz + 0.6 * into, 0.45, 0.45, 0.85, 'chair'); break
    case 'owner': put(cx, back + 2 * into, 2.4, 1, 0.78, 'dark'); put(cx, back + 1.9 * into, 0.8, 0.06, 0.45, 'screen', 0.8); put(cx, back + 0.95 * into, 0.7, 0.7, 1.25, 'dark'); board('gold'); put(cx, back + 2.4 * into, Math.min(4.4, w - 1), 3.6, 0.02, 'rug', 0, true); for (const s of [-1, 1]) { put(cx + s * 0.8, back + 3.4 * into, 0.6, 0.6, 0.9, 'sofa'); plant(cx + s * (w / 2 - 0.7), back + 0.7 * into) } break
    case 'cafe': { const tz = r.door ? d : d; put(r.x1 - 1, cz, 0.8, Math.min(5, tz - 3), 1.1, 'desk'); for (let x = r.x0 + 2; x < r.x1 - 3; x += 3) for (let z = r.z0 + 2.2; z < r.z1 - 1.4; z += 3) { if (Math.abs(x - cx) < 2.6 && !r.door) continue; put(x, z, 0.85, 0.85, 0.74, 'wood'); put(x - 0.85, z, 0.45, 0.45, 0.85, 'chair'); put(x + 0.85, z, 0.45, 0.45, 0.85, 'chair') } break }
    case 'lobby': put(cx, r.z1 - d * 0.28, 2.4, d * 0.5, 0.015, 'carpet', 0, true); for (const s of [-1, 1]) { const x = s * Math.min(w / 2 - 2.4, Math.max(5, w * 0.3)); if (w > 13) { put(x, r.z1 - 3.4, 3.4, 3, 0.02, 'rug', 0, true); put(x, r.z1 - 4.4, 2, 0.8, 0.45, 'sofa'); put(x, r.z1 - 2.2, 2, 0.8, 0.45, 'sofa'); put(x, r.z1 - 3.3, 1, 0.55, 0.4, 'wood') } plant(s * (w / 2 - 0.7), r.z1 - 0.8); plant(s * 1.9, r.z1 - 0.8) } break
    case 'cinema': put(cx, back + 0.2 * into, Math.min(8.4, w - 2), 0.1, 2.35, 'film', 0.5); rows(1.05, 1.5, (x, z) => { if (Math.abs(x - cx) > 0.95) put(x, z, 0.75, 0.7, 1, 'seat') }, 4.6); break
    case 'deck': for (let x = r.x0 + 4; x < r.x1 - 3; x += 7) { put(x, r.z1 - 2, 2.2, 0.6, 0.45, 'wood'); put(x + 3, r.z1 - 1.2, 0.3, 0.3, 1.25, 'metal'); plant(x, r.z0 + 1.4) } break
  }
}

/** Everything you can bump into on a floor. Furniture is lower, so the camera can look over it. */
export function floorSolids(p: FloorPlan, doorsOpen = false): SolidGrid {
  const box = (b: Box, h?: number): Solid => ({ id: '', x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, r: Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2, h, pts: [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]] })
  const l = p.lift, doors = l && !doorsOpen ? [box({ x0: l.x - CAR.door / 2, x1: l.x + CAR.door / 2, z0: l.z - T, z1: l.z + T })] : []
  return new SolidGrid([...p.walls.map((b) => box(b)), ...doors, ...p.furniture.filter((f) => !f.soft).map((f) => box(f, f.h)), ...(p.host ? [box({ x0: p.host.x - 0.25, x1: p.host.x + 0.25, z0: p.host.z - 0.25, z1: p.host.z + 0.25 }, 1.8)] : [])], 4)
}
