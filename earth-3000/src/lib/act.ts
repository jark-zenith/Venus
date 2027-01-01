import { clampPitch, nextView } from '../city/camera'
import { officeId } from '../city/interior'
import { INTRO_LENGTH } from '../city/intro'
import { nextFocus, readPad, REST } from '../city/pad'
import { get, live, set, setView, toast } from './store'

/** Uses whatever is in reach: a door, the lift, a desk, a Cub stage or the building beside you. The E key, the hand and the controller all come here. */
export function act(down = false): boolean {
  const s = get(); if (s.phase !== 'city' || s.panel || live.ride || live.sky) return false
  if (s.under) { if (!down) live.below(); return !!s.under.spot }
  if (s.inside) { live.act(down); return !!s.spot || !!officeId(s.room) }
  if (down) return false
  if (s.door) live.enter(s.door)
  else if (s.station) live.down(s.station)
  else if (s.stage) set({ panel: 'travel' })
  else if (s.pad) set({ panel: 'sky' })
  else if (s.near) set({ panel: s.near === 'deon-industries' ? 'travel' : 'building', selected: s.near })
  else return false
  return true
}

let held: boolean[] = [], known = ''
/** Reads the first connected controller once per frame. */
export function tickPad(dt: number) {
  const all = typeof navigator !== 'undefined' && navigator.getGamepads ? [...navigator.getGamepads()].filter((p): p is Gamepad => !!p?.connected) : [], pad = all.find((p) => p.mapping === 'standard')
  if (!pad) {
    if (all[0] && known !== all[0].id) { known = all[0].id; toast('This browser doesn’t know that controller. Try Chrome or Edge.') } else if (!all[0]) known = ''
    if (held.length) { held = []; live.pad = REST } return
  }
  if (known !== pad.id) { known = pad.id; toast('Controller connected. Left stick walks, Square uses things.') }
  const p = readPad(pad, held), s = get(); held = p.held; live.pad = p
  const hit = (b: (typeof p.pressed)[number]) => p.pressed.includes(b)
  if (s.phase === 'intro') { if (hit('jump') || hit('map')) live.introTime = INTRO_LENGTH; return }
  if (s.phase !== 'city') return
  if (s.panel) { // in a window: the arrows move the highlight, Cross presses, Circle closes
    if (hit('back')) { set({ panel: null }); return }
    const box = document.querySelector('.panel'), list = box ? [...box.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')].filter((e) => e.offsetParent !== null) : [], now = list.indexOf(document.activeElement as HTMLElement)
    if (hit('up') || hit('down')) { const i = nextFocus(now, list.length, hit('down') ? 1 : -1); list[i]?.focus(); list[i]?.scrollIntoView({ block: 'nearest' }) }
    if (hit('jump') && now >= 0) list[now].click()
    if (p.lookY && box) (box.querySelector('.body') ?? box).scrollBy(0, p.lookY * 900 * dt)
    return
  }
  live.yaw -= p.lookX * 2.6 * dt; live.pitch = clampPitch(live.pitch + p.lookY * 1.7 * dt, live.cam)
  if (p.zoom) live.zoom = Math.max(2.2, Math.min(40, live.zoom * Math.exp(p.zoom * 1.2 * dt)))
  if (hit('view')) setView(nextView(s.view))
  if (live.ride) { if (hit('back')) live.ride.t = live.ride.time; return }
  if (live.sky) { if (hit('back')) live.land(); return }
  if (hit('jump')) live.jump = true
  if (hit('use')) act(); else if (hit('down')) act(true)
  if (hit('map')) set({ panel: 'map' }); else if (hit('travel')) set({ panel: 'travel' })
}
