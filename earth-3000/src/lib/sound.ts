// The sounds of the city, all made by the browser itself: nothing is downloaded. They start after the first click or key, as browsers require.
import { chances, levels, type Loop, type Scene, stride } from '../city/sound'

const KEY = 'venus-city-sounds'
let off = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '0', ctx: AudioContext | null = null, out: GainNode, white: AudioBuffer, loops: Record<Loop, GainNode> | null = null, slow = 0, walked = 0
export const soundsOn = () => !off
export function setSounds(on: boolean) { off = !on; try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* private window */ } if (on) wake(); if (ctx) out.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.08) }

function build(c: AudioContext) {
  out = c.createGain(); out.gain.value = off ? 0 : 1; const guard = c.createDynamicsCompressor(); guard.threshold.value = -16; out.connect(guard).connect(c.destination)
  white = c.createBuffer(1, c.sampleRate * 4, c.sampleRate); const w = white.getChannelData(0); for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1
  const noise = (type: BiquadFilterType, hz: number, q = 0.7, speed = 1) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = white; s.loop = true; s.playbackRate.value = speed; f.type = type; f.frequency.value = hz; f.Q.value = q; g.gain.value = 0; s.connect(f).connect(g).connect(out); s.start(0, Math.random() * 3); return { f, g } }
  const wave = (p: AudioParam, hz: number, by: number) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = hz; g.gain.value = by; o.connect(g).connect(p); o.start() }
  const tone = (hz: number, type: OscillatorType, to: AudioNode, by: number) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = hz; g.gain.value = by; o.connect(g).connect(to); o.start() }
  const city = noise('lowpass', 210), wind = noise('bandpass', 420, 0.9, 0.7), rain = noise('highpass', 1900, 0.5), room = noise('lowpass', 130), train = noise('lowpass', 320, 1.2), cub = noise('bandpass', 900, 3), burner = noise('bandpass', 260, 0.6)
  wave(wind.f.frequency, 0.11, 160); wave(wind.f.frequency, 0.043, 90); wave(city.f.frequency, 0.07, 50); tone(58, 'sine', train.g, 0.5); tone(178, 'sine', cub.g, 0.5); tone(267, 'sine', cub.g, 0.2)
  // Crickets: a high tone that opens and shuts quickly
  const crickets = { g: c.createGain() }, gate = c.createGain(); crickets.g.gain.value = 0; gate.gain.value = 0.35; wave(gate.gain, 17, 0.35); wave(gate.gain, 0.7, 0.25); tone(4300, 'sine', gate, 0.5); tone(4620, 'sine', gate, 0.3); gate.connect(crickets.g).connect(out)
  loops = { city: city.g, wind: wind.g, rain: rain.g, room: room.g, train: train.g, cub: cub.g, burner: burner.g, crickets: crickets.g }
}
function wake() { if (off || typeof AudioContext === 'undefined') return; try { if (!ctx) { ctx = new AudioContext(); build(ctx) } if (ctx.state === 'suspended' && !document.hidden) void ctx.resume() } catch { ctx = null } }
/** Waits for the first click or key, and stays quiet while the page is hidden. Gives back a way to stop. */
export function startSounds() {
  const hide = () => { if (document.hidden) void ctx?.suspend(); else if (ctx) wake() }; addEventListener('pointerdown', wake); addEventListener('keydown', wake); document.addEventListener('visibilitychange', hide)
  return () => { removeEventListener('pointerdown', wake); removeEventListener('keydown', wake); document.removeEventListener('visibilitychange', hide); void ctx?.close(); ctx = loops = null }
}
/** A short burst of filtered noise. */
function puff(hz: number, loud: number, long: number, wait = 0, type: BiquadFilterType = 'lowpass', to = hz) {
  const c = ctx!, t = c.currentTime + wait, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = white; f.type = type; f.frequency.setValueAtTime(hz, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + long)
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(loud, t + Math.min(0.02, long / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + long); s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 3); s.stop(t + long + 0.05)
}
function note(hz: number, loud: number, long: number, wait = 0, to = hz) { const c = ctx!, t = c.currentTime + wait, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(to, t + long); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(loud, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + long); o.connect(g).connect(out); o.start(t); o.stop(t + long + 0.05) }
const ONCE = {
  coin: () => { note(1046, 0.07, 0.25); note(1568, 0.07, 0.5, 0.09) }, door: () => { puff(700, 0.07, 0.35, 0, 'bandpass', 260); puff(140, 0.14, 0.12, 0.3) }, lift: () => { note(880, 0.06, 0.6); note(660, 0.05, 0.8, 0.22) },
  bird: () => { const hz = 2300 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 4); for (let i = 0; i < n; i++) note(hz, 0.014 + Math.random() * 0.012, 0.09, i * 0.13, hz * (1.15 + Math.random() * 0.35)) },
  firework: () => { const far = 0.03 + Math.random() * 0.06; puff(900, far, 0.5, 0, 'lowpass', 90); for (let i = 0; i < 6; i++) puff(3200, far * 0.2, 0.05, 0.3 + Math.random() * 0.6, 'bandpass') },
  thunder: () => { puff(160, 0.2, 2.6, 0, 'lowpass', 50); puff(90, 0.14, 3.4, 0.5, 'lowpass', 40) }, step: (soft: boolean) => puff(soft ? 420 : 620, soft ? 0.035 : 0.05, 0.07, 0, 'lowpass', 160),
}
const ready = () => !!ctx && ctx.state === 'running' && !off
export const play = (k: 'coin' | 'door' | 'lift') => { if (ready()) ONCE[k]() }
/** Called every frame by the 3D scene. */
export function tickSounds(dt: number, s: Scene) {
  if (!ready() || !loops) return; const t = ctx!.currentTime
  if (s.step > 0.4) { walked += s.step * dt; if (walked > stride(s.step)) { walked = 0; ONCE.step(s.inside) } } else walked = 0.3
  const c = chances(s); for (const k of ['bird', 'firework', 'thunder'] as const) if (Math.random() < (c[k] / 60) * dt) ONCE[k]()
  slow += dt; if (slow < 0.15) return; slow = 0; const l = levels(s); for (const k of Object.keys(l) as Loop[]) loops[k].gain.setTargetAtTime(l[k], t, k === 'burner' ? 0.12 : 0.5)
}
export const soundState = () => ({ state: ctx?.state ?? 'none', on: !off, rain: loops?.rain.gain.value ?? 0, city: loops?.city.gain.value ?? 0 })
