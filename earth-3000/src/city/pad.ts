import { stickFrom } from './stick'
/** What a game controller asks for, from the browser's standard layout. PlayStation names: Cross 0, Circle 1, Square 2, Triangle 3, L1 4, R1 5, R2 7, Share 8, Options 9, L3 10, pad 12-15. */
export type PadButton = 'jump' | 'back' | 'use' | 'view' | 'travel' | 'map' | 'up' | 'down' | 'left' | 'right'
const PRESS: [number, PadButton][] = [[0, 'jump'], [1, 'back'], [2, 'use'], [3, 'view'], [8, 'travel'], [9, 'map'], [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']]
export interface PadState { x: number; y: number; lookX: number; lookY: number; run: boolean; zoom: number; pressed: PadButton[]; held: boolean[] }
export interface PadLike { axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] }
export const REST: PadState = { x: 0, y: 0, lookX: 0, lookY: 0, run: false, zoom: 0, pressed: [], held: [] }

/** Reads the controller. A button counts once, when it goes down. The sticks have a dead zone, so a worn one doesn't drift. */
export function readPad(p: PadLike, before: boolean[] = []): PadState {
  const on = (i: number) => !!p.buttons[i]?.pressed || (p.buttons[i]?.value ?? 0) > 0.4, held = p.buttons.map((_, i) => on(i)), a = stickFrom(p.axes[0] ?? 0, p.axes[1] ?? 0, 1), b = stickFrom(p.axes[2] ?? 0, p.axes[3] ?? 0, 1)
  return { x: a.x, y: a.y, lookX: b.x, lookY: -b.y, run: on(7) || on(10), zoom: +on(4) - +on(5), pressed: PRESS.filter(([i]) => held[i] && !before[i]).map(([, n]) => n), held }
}
/** Where the highlight goes next in a window with n things to press. */
export const nextFocus = (at: number, n: number, way: 1 | -1) => (n ? (at < 0 ? (way > 0 ? 0 : n - 1) : (at + way + n) % n) : -1)
