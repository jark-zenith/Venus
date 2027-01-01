import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SolidGrid } from '../src/city/collision'
import { parseCity } from '../src/city/data'
import { BAYS, forecourtSolids, GATE, GATE_BOARD, LOTS, onForecourt, PAVED } from '../src/city/forecourt'
import { type PlayerState, spawn, stepPlayer } from '../src/city/player'
import { findStages, onStage } from '../src/city/stages'
import { STATIONS } from '../src/city/subway'
import { roadCells } from '../src/city/traffic'
import { pickVoice, sentences } from '../src/lib/voice'

const city = parseCity(JSON.parse(readFileSync('public/city/district.json', 'utf8'))), solids = new SolidGrid(city.buildings), roads = roadCells(city, 0), tower = city.landmarks.find((l) => l.id === 'venus-tower')!, cars = new SolidGrid(forecourtSolids())
const walk = (p: PlayerState, x: number, z: number) => { for (let i = 0; i < 900 && Math.hypot(x - p.x, z - p.z) > 0.4; i++) p = stepPlayer(p, { forward: 1, right: 0, run: false, jump: false }, Math.atan2(-(x - p.x), -(z - p.z)), 0.05, cars, [{ x: -645, z: 600, r: 300 }]); return Math.hypot(x - p.x, z - p.z) }

describe('the front of Venus Tower', () => {
  it('keeps the car parks, gate and billboard off roads, buildings, stages and the subway', () => {
    const stages = findStages(city, solids)
    for (const r of [...LOTS, ...PAVED, { x0: GATE.x - 9, x1: GATE.x + 9, z0: GATE.z - 1, z1: GATE.z + 1 }, { x0: GATE_BOARD.x - 6.5, x1: GATE_BOARD.x + 6.5, z0: GATE_BOARD.z - 1, z1: GATE_BOARD.z + 1 }]) for (let x = r.x0; x <= r.x1 + 0.01; x += (r.x1 - r.x0) / 12) for (let z = r.z0; z <= r.z1 + 0.01; z += (r.z1 - r.z0) / 12) {
      const at = `${x.toFixed(1)}, ${z.toFixed(1)}`; expect(roads.inside(x, z), at).toBe(false); expect(solids.inside(x, z), at).toBe(false); expect(onStage(stages, x, z), at).toBe(false); expect(Math.hypot(x - tower.x, z - tower.z), at).toBeGreaterThan(60)
      for (const s of STATIONS) expect(Math.abs(x - s.x) < 3.5 && Math.abs(z - s.z) < 2.7, at).toBe(false)
    }
  })
  it('has room for visitors, with parked Cubs inside their bays', () => { expect(BAYS.length).toBe(38); const free = BAYS.filter((b) => !b.full).length; expect(free).toBeGreaterThan(15); expect(free).toBeLessThan(BAYS.length); for (const b of BAYS) { expect(onForecourt(b.x, b.z)).toBe(true); expect(Math.abs(b.z - 666)).toBeGreaterThan(5) } })
  it('leaves the way open from the road to the door, the car parks and the subway', () => { const from = () => spawn(GATE.x, 696); expect(walk(from(), GATE.x, 653)).toBeLessThan(0.5); for (const l of LOTS) expect(walk(spawn(GATE.x, 666), (l.x0 + l.x1) / 2, 666)).toBeLessThan(0.5); expect(walk(spawn(GATE.x, 656), STATIONS.find((s) => s.id === 'venus-tower')!.x, 662)).toBeLessThan(0.5) })
  it('stops people at parked Cubs and the gate\'s pillars', () => { const b = BAYS.find((q) => q.full)!; expect(cars.inside(b.x, b.z)).toBe(true); expect(cars.inside(GATE.x + GATE.half, GATE.z)).toBe(true); expect(cars.inside(GATE.x, GATE.z)).toBe(false) })
})
describe('the hosts\' voices', () => {
  const v = (name: string, lang: string) => ({ name, lang, localService: true })
  it('fit the host and are always English', () => {
    const all = [v('Google Deutsch', 'de-DE'), v('Microsoft David', 'en-US'), v('Microsoft Zira', 'en-US'), v('Google UK English Female', 'en-GB'), v('Google UK English Male', 'en-GB')]
    expect(pickVoice(all, 'venus-tower')!.name).toBe('Google UK English Female'); expect(pickVoice(all, 'kito-exchange')!.name).toBe('Google UK English Male'); expect(pickVoice([...all, v('Microsoft Asilia Online (Natural)', 'en-KE')], 'venus-tower')!.lang).toBe('en-KE'); expect(pickVoice([all[0]], 'venus-tower')).toBeNull()
  })
  it('read long answers a sentence at a time and lose no words', () => { const t = 'Welcome to Venus Tower. Can I help? Visit venuswork.co.ke for prices!  Thank you'; expect(sentences(t).join(' ').replace(/\s/g, '')).toBe(t.replace(/\s/g, '')); expect(sentences('')).toEqual([]) })
})
