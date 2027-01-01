// The weather in Nairobi right now, for everyone in the city. No keys and nothing about the visitor is sent on.
// First choice: what Nairobi's main airport (HKJK) observed in the last 75 minutes, from aviationweather.gov, public domain.
// Otherwise: the Norwegian Meteorological Institute's values for this hour, CC BY 4.0, credited on the page.
const env = (k: string) => Deno.env.get(k) ?? ''
const ORIGINS = ['https://venuswork.co.ke', 'https://www.venuswork.co.ke', 'http://localhost:3000', env('CITY_ORIGIN')].filter(Boolean)
const cors = (req: Request) => { const o = req.headers.get('origin') ?? ''; return { ...(ORIGINS.includes(o) ? { 'access-control-allow-origin': o } : {}), 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', vary: 'origin' } }
/** cloud, rain and mist run from 0 to 1; wind is in metres a second and "from" is where it comes from, in degrees. */
export interface Weather { temp: number; cloud: number; rain: number; mist: number; thunder: boolean; wind: number; from: number; at: string; observed: boolean }
const unit = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 100) / 100

/** Reads an airport report, such as "HKJK 010100Z 07004KT 9999 BKN020 20/17 Q1021". */
export function fromAirport(m: any, now: number): Weather | null {
  if (!m || typeof m.rawOb !== 'string' || typeof m.temp !== 'number' || !(now - m.obsTime * 1000 < 75 * 60000)) return null
  const raw = ` ${m.rawOb.split(/ (?:NOSIG|TEMPO|BECMG|RMK)\b/)[0]} `, sky: Record<string, number> = { FEW: 0.2, SCT: 0.42, BKN: 0.75, OVC: 1, VV: 1 }, cloud = Math.max(0, ...[...raw.matchAll(/ (FEW|SCT|BKN|OVC|VV)[\d/]{3}/g)].map((q) => sky[q[1]]))
  const wet = raw.match(/ (\+|-)?(TS)?(SH)?(RA|DZ)[A-Z]* /), rain = !wet ? 0 : wet[4] === 'DZ' ? 0.15 : wet[1] === '+' ? 1 : wet[1] === '-' ? 0.3 : 0.6
  const far = raw.match(/ (\d{4}) /), metres = far ? Number(far[1]) : 9999, mist = / (BR|FG|HZ|MIFG|BCFG) /.test(raw) || metres < 5000 ? unit(1 - metres / 6000) : 0
  return { temp: Math.round(m.temp), cloud: Math.max(cloud, rain ? 0.6 : 0), rain, mist, thunder: / (?:\+|-)?(?:VC)?TS/.test(raw), wind: Math.round(Number(m.wspd ?? 0) * 5.144) / 10, from: typeof m.wdir === 'number' ? m.wdir : 60, at: new Date(m.obsTime * 1000).toISOString(), observed: true }
}
export function fromForecast(f: any, now: number): Weather | null {
  const all = f?.properties?.timeseries; if (!Array.isArray(all)) return null
  const e = all.filter((q: any) => Date.parse(q.time) <= now).pop() ?? all[0], d = e?.data?.instant?.details, hour = e?.data?.next_1_hours; if (!d || typeof d.air_temperature !== 'number' || Math.abs(now - Date.parse(e.time)) > 3 * 36e5) return null
  const mm = Number(hour?.details?.precipitation_amount ?? 0), name = String(hour?.summary?.symbol_code ?? '')
  return { temp: Math.round(d.air_temperature), cloud: unit(Number(d.cloud_area_fraction ?? 40) / 100), rain: mm >= 0.1 ? unit(0.2 + mm / 6) : 0, mist: /fog/.test(name) ? 0.8 : 0, thunder: /thunder/.test(name), wind: Number(d.wind_speed ?? 2), from: Number(d.wind_from_direction ?? 60), at: e.time, observed: false }
}
const ask = async (url: string) => { const r = await fetch(url, { headers: { 'user-agent': 'weather-display/1.0', accept: 'application/json' }, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`); return r.json() }

let kept: { w: Weather; until: number } | null = null, going: Promise<Weather | null> | null = null
async function look(now: number): Promise<Weather | null> {
  const say = (e: unknown) => { console.error('city-weather', e instanceof Error ? e.message : e); return null }
  const seen = fromAirport((await ask('https://aviationweather.gov/api/data/metar?ids=HKJK&format=json&hours=2').catch(say))?.[0], now); if (seen) return seen
  return fromForecast(await ask('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=-1.29&lon=36.82').catch(say), now)
}
Deno.serve(async (req: Request) => {
  const reply = (status: number, body: unknown, keep = 'no-store') => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'content-type': 'application/json', 'cache-control': keep } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  if (req.method !== 'POST' && req.method !== 'GET') return reply(405, { error: 'Method not allowed' })
  const now = Date.now()
  if (!kept || now > kept.until) {
    // Many visitors at once share one request, and a failure is not tried again for a minute.
    going ??= look(now).finally(() => { going = null }); const w = await going
    if (w) kept = { w, until: now + 10 * 60000 }; else if (kept) kept = now - Date.parse(kept.w.at) < 3 * 36e5 ? { ...kept, until: now + 60000 } : null
  }
  return kept ? reply(200, kept.w, 'public, max-age=300') : reply(503, { error: 'The weather is not available right now' })
})
