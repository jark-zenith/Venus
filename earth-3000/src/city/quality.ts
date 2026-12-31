// What each graphics level draws. The city starts at the level that suits the device, then adjusts to the measured frame rate.
export type Tier = 'low' | 'medium' | 'high'
export interface Quality { tier: Tier; /** Screen sharpness at the start. */ ratio: number; /** Shadow map sizes for near and far; 0 is no shadows. */ shadows: [number, number]; /** Half-width in metres of the near and far shadow areas. */ reach: [number, number]
  grass: number; /** Rings and sides of the sea surface. */ sea: [number, number]; clouds: boolean; /** Polished paint that mirrors the sky. */ polish: boolean; /** Lens effects: never, only in the arrival, or also sun rays while exploring. */ lens: 'off' | 'arrival' | 'always'; samples: number; /** Balconies, rooftop plant and other close detail. */ extras: boolean }
export const QUALITY: Record<Tier, Quality> = {
  low: { tier: 'low', ratio: 0.6, shadows: [0, 0], reach: [0, 0], grass: 0, sea: [44, 40], clouds: false, polish: false, lens: 'off', samples: 0, extras: false },
  medium: { tier: 'medium', ratio: 1, shadows: [1024, 1024], reach: [55, 420], grass: 1400, sea: [80, 72], clouds: true, polish: true, lens: 'arrival', samples: 0, extras: true },
  high: { tier: 'high', ratio: 1.25, shadows: [2048, 2048], reach: [75, 620], grass: 4200, sea: [120, 112], clouds: true, polish: true, lens: 'always', samples: 4, extras: true },
}
/** Steps taken, in order, when the frame rate stays low even at the lowest sharpness. */
export type Strain = 0 | 1 | 2 | 3
export const relief = (s: Strain) => ({ lens: s < 1, grass: s < 2, shadows: s < 3 })
