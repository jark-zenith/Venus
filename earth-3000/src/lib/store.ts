import { useSyncExternalStore } from 'react'
import type { Route } from '../city/routes'
import type { City, Deed } from '../city/types'
import type { Spot } from '../city/interior'
import { spawn } from '../city/player'

export interface Stop { name: string; x: number; z: number }
export type Panel = null | 'building' | 'directory' | 'wallet' | 'travel' | 'account' | 'map' | 'owner' | 'help' | 'talk' | 'lift' | 'character' | 'mine' | 'firms' | 'assistants' | 'transactions' | 'settings'
export interface Me { userId: string; displayName: string; appearance: any; isAdmin: boolean; unlimited: boolean; avatar: string | null; balance: number; buildings: string[]; enterprises: any[] }
export interface State {
  phase: 'loading' | 'ready' | 'intro' | 'city' | 'error'; progress: number; error: string; city: City | null
  deeds: Record<string, Deed>; near: string | null; selected: string | null; panel: Panel; me: Me | null; toast: string; riding: null | string; district: boolean; talk: string
  /** The building the User is inside, and what is within reach. */
  inside: null | { id: string; name: string; at: number; floors: { label: string; name: string }[] }; spot: Spot | null; room: string; /** Building whose door is within reach. */ door: string | null
  /** Roads and landmarks the owner has closed. */
  closed: string[]; shut: string[]
}
let state: State = { phase: 'loading', progress: 0, error: '', city: null, deeds: {}, near: null, selected: null, panel: null, me: null, toast: '', riding: null, district: false, talk: 'guide', inside: null, spot: null, room: '', door: null, closed: [], shut: [] }
const subs = new Set<() => void>()
export const get = () => state
export function set(p: Partial<State>) { state = { ...state, ...p }; subs.forEach((f) => f()) }
export function use<T>(pick: (s: State) => T): T { return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => pick(state), () => pick(state)) }
let timer: ReturnType<typeof setTimeout>
export function toast(t: string) { set({ toast: t }); clearTimeout(timer); timer = setTimeout(() => set({ toast: '' }), 4200) }

/** Fast-changing values the 3D loop reads and writes every frame, kept out of React. */
export const live = { /** The Deon Cub ride in progress. */ ride: null as null | { route: Route | null; t: number; time: number; to: Stop; yaw: number }, /** Set by the 3D scene: starts a ride between two stops. */ startRide: (_from: Stop, _to: Stop) => {}, /** Set by the 3D scene: going in and out of buildings, changing floor, and using what is in reach. */ enter: (_id: string) => {}, leave: () => {}, floor: (_at: number) => {}, act: (_down?: boolean) => {}, player: spawn(-645.5, 655), yaw: 0, pitch: 0.16, zoom: 6.5, introTime: 0, keys: new Set<string>(), /** Shows another time of day while checking the light, in milliseconds. */ time: null as null | number, fps: 0, calls: 0, triangles: 0, /** Fixed camera for checking buildings: [eye, target]. */ view: null as null | [number[], number[]] }

if (typeof window !== 'undefined' && new URLSearchParams(location.search).has('debug')) Object.assign(window, { earth: { live, get, set, spawn } })
