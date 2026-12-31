// The city keeps real time: Kenya's clock, and the sun where it really is over Nairobi at that moment.
const LAT = (-1.286 * Math.PI) / 180, LON = 36.817, ZONE = 3
/** Height and compass direction of the sun, in radians. Direction runs clockwise from north. */
export function sunAt(ms: number): { height: number; heading: number } {
  const d = new Date(ms), day = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5 + 1, h = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600
  const g = ((2 * Math.PI) / 365) * (day - 1 + (h - 12) / 24)
  const minutes = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  const tilt = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g)
  const turn = ((h + LON / 15 + minutes / 60 - 12) * 15 * Math.PI) / 180, up = Math.sin(LAT) * Math.sin(tilt) + Math.cos(LAT) * Math.cos(tilt) * Math.cos(turn)
  const east = -Math.cos(tilt) * Math.sin(turn), north = Math.sin(tilt) * Math.cos(LAT) - Math.cos(tilt) * Math.sin(LAT) * Math.cos(turn)
  return { height: Math.asin(Math.max(-1, Math.min(1, up))), heading: (Math.atan2(east, north) + 2 * Math.PI) % (2 * Math.PI) }
}
const smooth = (a: number, b: number, v: number) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k) }
export interface Light { /** Towards the sun: x east, y up, z south. */ sun: [number, number, number]; /** 0 at night, 1 in full day. */ day: number; /** 1 while the sun is near the horizon. */ dusk: number }
export function lightNow(ms: number): Light {
  const { height, heading } = sunAt(ms), deg = (height * 180) / Math.PI, c = Math.cos(height)
  return { sun: [c * Math.sin(heading), Math.sin(height), -c * Math.cos(heading)], day: smooth(-7, 9, deg), dusk: smooth(-9, -1, deg) * (1 - smooth(4, 18, deg)) }
}
/** 24-hour city time, such as 18:42. */
export function cityTime(ms: number): string { const d = new Date(ms + ZONE * 36e5); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}` }
export const partOfDay = (ms: number) => { const { day, dusk } = lightNow(ms), h = new Date(ms + ZONE * 36e5).getUTCHours(); return dusk > 0.35 ? (h < 12 ? 'Sunrise' : 'Sunset') : day > 0.5 ? 'Day' : 'Night' }
