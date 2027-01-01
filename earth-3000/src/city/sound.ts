// How loud each sound of the city is. No audio here, so it can be tested.
export interface Scene { inside: boolean; under: boolean; /** On a train that is moving. */ train: boolean; cub: boolean; /** Height of the balloon in metres, or null on the ground. */ sky: number | null; burn: boolean; day: number; cloud: number; rain: number; wind: number; party: boolean; thunder: boolean; /** Someone is speaking, or a film or chat is open. */ talk: boolean; /** Walking speed, 0 when standing or in the air. */ step: number }
export type Loop = 'city' | 'wind' | 'rain' | 'room' | 'train' | 'cub' | 'burner' | 'crickets'
/** Loudness of the steady sounds, each from 0 to 0.3. Everything drops while someone is speaking. */
export function levels(s: Scene): Record<Loop, number> {
  const out = !s.inside && !s.under, h = s.sky ?? 0, k = s.talk ? 0.25 : 1, dry = 1 - Math.min(1, s.rain * 2), all: Record<Loop, number> = {
    city: out ? 0.075 * (0.55 + 0.45 * s.day) * (1 - Math.min(0.75, h / 210)) : s.inside ? 0.012 : 0,
    wind: out ? Math.min(0.12, 0.008 + s.wind * 0.006 + h * 0.00028) : 0,
    rain: s.under ? 0 : s.rain * (s.inside ? 0.035 : 0.16),
    room: s.inside ? 0.016 : s.under ? 0.03 : 0, train: s.train ? 0.16 : 0, cub: s.cub ? 0.035 : 0, burner: s.sky !== null && s.burn ? 0.13 : 0,
    crickets: out && h < 40 ? 0.016 * Math.max(0, 1 - s.day * 2.5) * dry : 0,
  }
  for (const q of Object.keys(all) as Loop[]) all[q] *= k
  return all
}
/** How many times a minute the short sounds come, on average. */
export const chances = (s: Scene) => { const out = !s.inside && !s.under && !s.talk; return { bird: out && (s.sky ?? 0) < 60 ? 14 * Math.max(0, s.day - 0.25) * (1 - Math.min(1, s.rain * 2)) : 0, firework: out && s.party ? 16 : 0, thunder: s.thunder && !s.under && !s.talk ? 2 : 0 } }
/** Metres between footsteps: longer when running. */
export const stride = (speed: number) => 0.62 + Math.min(1.1, speed * 0.14)
