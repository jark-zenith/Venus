// The weather over the city, taken from the real Nairobi. No drawing here, so it can be tested.
/** cloud, rain and mist run from 0 to 1; wind is in metres a second and "from" is where it comes from, in degrees. */
export interface Weather { temp: number; cloud: number; rain: number; mist: number; thunder: boolean; wind: number; from: number; at: string; observed: boolean }
/** What the sky is doing at this moment. "wet" is the ground, which dries slowly. */
export interface Sky { cloud: number; rain: number; mist: number; wet: number; /** Metres a second towards the east and the south. */ x: number; z: number }
export const FAIR: Sky = { cloud: 0.4, rain: 0, mist: 0, wet: 0, x: -1.7, z: 1 }
/** Moves the sky towards the real weather a little at a time. Without a report it keeps fair weather. */
export function drift(s: Sky, w: Weather | null, dt: number): Sky {
  const a = w ? (w.from * Math.PI) / 180 : 0, to = w ? { cloud: w.cloud, rain: w.rain, mist: w.mist, x: -Math.sin(a) * w.wind, z: Math.cos(a) * w.wind } : FAIR, k = 1 - Math.exp(-dt / 6), m = (p: number, q: number) => p + (q - p) * k
  const rain = m(s.rain, to.rain); return { cloud: m(s.cloud, to.cloud), rain, mist: m(s.mist, to.mist), x: m(s.x, to.x), z: m(s.z, to.z), wet: rain > 0.02 ? Math.min(1, s.wet + dt * (0.01 + rain * 0.04)) : Math.max(0, s.wet - dt / 600) }
}
export const words = (w: Weather, day: boolean) => w.thunder && w.rain ? 'Thunderstorm' : w.rain >= 0.8 ? 'Heavy rain' : w.rain >= 0.45 ? 'Rain' : w.rain > 0 ? 'Light rain' : w.mist >= 0.3 ? 'Misty' : w.cloud >= 0.9 ? 'Overcast' : w.cloud >= 0.6 ? 'Cloudy' : w.cloud >= 0.3 ? 'Part cloud' : day ? 'Sunny' : 'Clear'
export const valid = (w: any): w is Weather => !!w && ['temp', 'cloud', 'rain', 'mist', 'wind', 'from'].every((k) => Number.isFinite(w[k])) && typeof w.at === 'string'
