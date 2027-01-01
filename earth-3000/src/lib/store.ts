import { useSyncExternalStore } from 'react'
import type { Route } from '../city/routes'
import type { City, Deed } from '../city/types'
import type { Spot } from '../city/interior'
import { clampPitch, type View } from '../city/camera'
import { REST } from '../city/pad'
import type { Flight } from '../city/balloon'
import type { Weather } from '../city/weather'
import { soundsOn } from './sound'
import { spawn } from '../city/player'

export interface Board { id: string; owned: boolean; mine: boolean; letting: boolean; rent: number; offices: { office: string; name: string; ends_at: string; mine: boolean }[] }
export interface Stop { name: string; x: number; z: number }
export type Panel = null | 'building' | 'directory' | 'wallet' | 'travel' | 'account' | 'map' | 'owner' | 'help' | 'talk' | 'lift' | 'office' | 'character' | 'mine' | 'firms' | 'assistants' | 'transactions' | 'settings' | 'cinema' | 'card' | 'requests' | 'subway' | 'atir' | 'jasvo' | 'satellites' | 'homes' | 'adverts' | 'sky'
/** A price waiting for a yes, and then its receipt. */
export interface Pay { what: string; price: number; note?: string; /** Does the buying on the server. */ run: () => Promise<unknown>; /** What the button on the receipt says and does. */ next?: string; then?: () => void }
export interface Me { userId: string; displayName: string; appearance: any; isAdmin: boolean; unlimited: boolean; avatar: string | null; balance: number; buildings: string[]; enterprises: any[] }
export interface State {
  phase: 'loading' | 'ready' | 'intro' | 'city' | 'error'; progress: number; error: string; city: City | null
  deeds: Record<string, Deed>; near: string | null; selected: string | null; panel: Panel; me: Me | null; toast: string; riding: null | string; district: boolean; talk: string
  /** The building the User is inside, and what is within reach. */
  inside: null | { id: string; name: string; at: number; floors: { label: string; name: string }[]; /** Arrived by lift, so no blink. */ smooth?: boolean }; spot: Spot | null; room: string; /** Building whose door is within reach. */ door: string | null
  /** What the lift is doing, in words. */ going: string; /** The owner's message to everyone. */ notice: string; /** Offices of the building the User is in. */ board: Board | null; view: View; /** The Cub stage within reach. */ stage: string | null
  /** Roads and landmarks the owner has closed. */
  closed: string[]; shut: string[]
  pay: Pay | null; /** The subway entrance within reach. */ station: string | null; /** Beside the balloon's pad, and up in the balloon. */ pad: boolean; touring: boolean; /** City sounds on. */ sounds: boolean; /** Nairobi's weather now. */ weather: Weather | null; ticket: { from: string; to: string } | null
  /** Below ground: the station, and what the board says. */ under: null | { id: string; name: string; say: string; spot: 'exit' | 'tickets' | null; riding: boolean }
}
let state: State = { phase: 'loading', progress: 0, error: '', city: null, deeds: {}, near: null, selected: null, panel: null, me: null, toast: '', riding: null, district: false, talk: 'guide', inside: null, spot: null, room: '', going: '', notice: '', board: null, view: 'back', stage: null, door: null, closed: [], shut: [], pay: null, station: null, pad: false, touring: false, sounds: soundsOn(), weather: null, ticket: null, under: null }
const subs = new Set<() => void>()
export const get = () => state
export function set(p: Partial<State>) { state = { ...state, ...('panel' in p && !('pay' in p) ? { pay: null } : null), ...p }; subs.forEach((f) => f()) }
export function use<T>(pick: (s: State) => T): T { return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => pick(state), () => pick(state)) }
let timer: ReturnType<typeof setTimeout>
export function toast(t: string) { set({ toast: t }); clearTimeout(timer); timer = setTimeout(() => set({ toast: '' }), 4200) }

/** Fast-changing values the 3D loop reads and writes every frame, kept out of React. */
export const live = { /** The Deon Cub ride in progress. */ ride: null as null | { route: Route | null; t: number; time: number; to: Stop; yaw: number }, /** Set by the 3D scene: starts a ride between two stops. */ startRide: (_from: Stop, _to: Stop) => {}, /** The balloon tour in progress, and the camera to go back to. */ sky: null as null | { f: Flight; length: number; yaw: number; was: { cam: View; zoom: number; pitch: number } }, startTour: () => {}, land: () => {}, /** Set by the 3D scene: going in and out of buildings, changing floor, and using what is in reach. */ enter: (_id: string) => {}, leave: () => {}, floor: (_at: number) => {}, /** Picks a floor while standing in the lift. */ lift: (_at: number) => {}, /** Loads who rents what in a building, and redraws the doors. */ readBoard: (_id: string) => {}, repaint: (_id: string) => {}, cam: 'back' as View, act: (_down?: boolean) => {}, /** Set by the 3D scene: the subway, and the adverts on the boards. */ down: (_id: string) => {}, up: () => {}, below: () => {}, skip: () => {}, adverts: (_urls: string[]) => {}, player: spawn(-645.5, 655), yaw: 0, pitch: 0.16, zoom: 6.5, introTime: 0, keys: new Set<string>(), /** Touch controls: x right, y forward, each -1 to 1. */ stick: { x: 0, y: 0 }, run: false, jump: false, /** Game controller, read once a frame. */ pad: REST, /** Shows another time of day while checking the light, in milliseconds. */ time: null as null | number, fps: 0, calls: 0, triangles: 0, /** Fixed camera for checking buildings: [eye, target]. */ view: null as null | [number[], number[]] }

if (typeof window !== 'undefined' && new URLSearchParams(location.search).has('debug')) Object.assign(window, { earth: { live, get, set, spawn } })

/** Switches the camera and brings the tilt back into range for it. */
export function setView(v: View) { live.cam = v; live.pitch = v === 'eye' ? 0.16 : clampPitch(live.pitch, v); set({ view: v }) }
