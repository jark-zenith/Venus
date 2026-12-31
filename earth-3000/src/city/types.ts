export type Pt = [number, number]
export interface Building { id: string; pts: Pt[]; h: number; x: number; z: number; r: number; central: boolean; /** Skyscrapers only: 0 stepped stone, 1 glass slab, 2 pencil, 3 slanted crown, 4 brick */ style?: number }
export interface Road { pts: Pt[]; w: number; kind: string; /** Fixed name used when the owner closes a road. */ id?: string }
export interface Landmark { id: string; x: number; z: number; r: number }
/** A circle where people can walk. */
export interface Area { x: number; z: number; r: number }
export interface City { areas: Area[]; attribution: string; centre: Pt; radius: number; buildings: Building[]; roads: Road[]; parks: Pt[][]; landmarks: Landmark[]; coast: Pt[] }
/** What the database says about a building. */
export interface Deed { id: string; price_credits: number; status: 'available' | 'owned' | 'reserved'; enterprise_id: string | null; display_name: string | null; locked?: boolean }
