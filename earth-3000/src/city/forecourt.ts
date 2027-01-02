// The ground in front of Venus Tower: the gate, its billboard and the two car parks. No drawing here, so it can be tested.
import type { Solid } from './collision'
import type { Board } from './ads'
import { PAD } from './balloon'

export interface Rect { x0: number; x1: number; z0: number; z1: number }
/** Bays run along the north and south edges; cars come in along the lane between them. */
export const LOTS: Rect[] = [{ x0: -698, x1: -660.3, z0: 658, z1: 674 }, { x0: -612, x1: -594.5, z0: 658, z1: 674 }]
export const BAY = { w: 2.9, d: 5 }, GATE = { x: -645.5, z: 682, half: 7.5 }
/** The drive from the road through the gate to the door, and the lanes from it to each car park. */
export const PAVED: Rect[] = [{ x0: -649.5, x1: -641.5, z0: 652, z1: 697 }, { x0: -660.3, x1: -649.5, z0: 663, z1: 669 }, { x0: -641.5, x1: -612, z0: 663, z1: 669 }]
/** The billboard beside the gate. It faces the road on one side and the tower on the other. */
export const GATE_BOARD: Board = { x: -665, z: 682, a: 0, big: true }, BOARD_SIZE = { w: 12, h: 6, y: 3 }
export interface Bay { x: number; z: number; /** The way a car in it faces. */ a: number; full: boolean }
export const BAYS: Bay[] = LOTS.flatMap((l, k) => Array.from({ length: Math.floor((l.x1 - l.x0) / BAY.w) }, (_, i) => [0, 1].map((s): Bay => ({ x: l.x0 + (i + 0.5) * BAY.w, z: s ? l.z1 - BAY.d / 2 : l.z0 + BAY.d / 2, a: s ? Math.PI : 0, full: (i * 7 + s * 3 + k * 2) % 5 < 2 }))).flat())

const rect = (x: number, z: number, w: number, d: number, h: number): Solid => ({ id: '', x, z, r: Math.hypot(w, d) / 2, h, pts: [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]] })
/** What you can bump into: parked Cubs, the gate's pillars and the billboard's legs. */
export const forecourtSolids = (): Solid[] => [...BAYS.filter((b) => b.full).map((b) => rect(b.x, b.z, 1.9, 4.2, 2)), ...[-1, 1].map((s) => rect(GATE.x + s * GATE.half, GATE.z, 1.4, 1.4, 9)), ...[-1, 1].map((s) => rect(GATE_BOARD.x + s * 3.8, GATE_BOARD.z, 0.6, 0.6, 9))]
/** True on any of it or the balloon's pad, so trees, lamps and other boards stay away. */
export const onForecourt = (x: number, z: number, pad = 0) => [...LOTS, ...PAVED, { x0: PAD.x - PAD.r - 2, x1: PAD.x + PAD.r + 2, z0: PAD.z - PAD.r - 2, z1: PAD.z + PAD.r + 2 }, { x0: GATE.x - 9, x1: GATE.x + 9, z0: GATE.z - 1, z1: GATE.z + 1 }, { x0: GATE_BOARD.x - 6.5, x1: GATE_BOARD.x + 6.5, z0: GATE_BOARD.z - 1, z1: GATE_BOARD.z + 1 }].some((r) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad)
