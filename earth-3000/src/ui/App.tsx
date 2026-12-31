import { useEffect, useRef, useState } from 'react'
import { INTRO_LENGTH, cloudCover, introAt } from '../city/intro'
import { formatCredits } from '../city/economy'
import { rideProgress } from '../city/routes'
import { loadDeeds, loadMe } from '../lib/api'
import { get, live, set, toast, use, type Panel } from '../lib/store'
import { supabase } from '../lib/supabase'
import Game from '../scene/Game'
import { LANDMARK_NAMES } from '../scene/landmarks'
import { Panels } from './Panels'
import { AccountCircle } from './Account'
import { cityTime, partOfDay } from '../city/clock'
import { celebrating } from '../city/launch'

/** `auto` starts the descent by itself once the city is ready. */
export default function App({ auto = false }: { auto?: boolean }) {
  const phase = use((s) => s.phase)
  useEffect(() => {
    // Building records are for people with an account; guests just explore.
    const records = () => loadDeeds().catch(() => toast('City records are offline. You can still explore.'))
    supabase.auth.getSession().then(({ data }) => { if (data.session) { records(); loadMe().catch(() => {}) } })
    const { data } = supabase.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') set({ me: null }); if (e === 'SIGNED_IN' && !get().me) setTimeout(() => { records(); loadMe().catch(() => {}) }, 0) })
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => { const c = new URLSearchParams(location.search).get('topup'); if (c) { toast('Thank you. Coins appear once the payment is confirmed.'); history.replaceState(null, '', location.pathname) } }, [])
  return <main><Game />{phase === 'error' ? <Failed /> : phase === 'loading' || phase === 'ready' ? <Start auto={auto} /> : phase === 'intro' ? <Intro /> : <Hud />}<Clouds /><Toast /></main>
}
const Failed = () => <div className="start"><h1>Venus City</h1><p role="alert">The city could not load: {use((s) => s.error)}</p><button onClick={() => location.reload()}>Try again</button></div>
function Start({ auto }: { auto: boolean }) {
  const ready = use((s) => s.phase === 'ready'), k = use((s) => s.progress)
  useEffect(() => { if (auto && ready) { live.introTime = 0; set({ phase: 'intro' }) } }, [auto, ready])
  return <div className="start"><p className="over">Earth 3000</p><h1>Venus City</h1>
    {ready ? <div className="row"><button autoFocus onClick={() => { live.introTime = 0; set({ phase: 'intro' }) }}>Begin the descent</button><button className="quiet" onClick={() => { live.introTime = INTRO_LENGTH; set({ phase: 'intro' }) }}>Go straight to the city</button></div>
      : <div className="bar" role="progressbar" aria-label="Loading the city" aria-valuenow={Math.round(k * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${k * 100}%` }} /></div>}
    <p className="dim">{ready ? 'Ready' : `Building the city, ${Math.round(k * 100)}%`}</p><Credit /></div>
}
const Credit = () => <p className="credit">Street data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a></p>
const CAPTIONS: Record<string, string> = { orbit: 'Low Earth orbit, year 3000', dive: 'Descending to the East African coast', clouds: '', approach: 'Venus City' }
function Intro() {
  const text = use(() => '')
  useEffect(() => { let id = 0; const f = () => { const el = document.getElementById('caption'); if (el) { const t = CAPTIONS[introAt(live.introTime).stage] ?? ''; if (el.textContent !== t) el.textContent = t } id = requestAnimationFrame(f) }; f(); return () => cancelAnimationFrame(id) }, [])
  return <><p id="caption" className="caption">{text}</p><button className="skip" onClick={() => { live.introTime = INTRO_LENGTH }}>Skip intro (Esc)</button></>
}
/** The Cub's touchscreen: where you are going and how far is left. */
function Ride({ to }: { to: string }) {
  const bar = useRef<HTMLElement>(null), left = useRef<HTMLSpanElement>(null)
  useEffect(() => { let id = 0; const f = () => { const r = live.ride; if (r && bar.current && left.current) { const k = Math.min(1, r.t / r.time), m = r.route ? Math.round((r.route.length * (1 - rideProgress(k))) / 10) * 10 : 0; bar.current.style.width = `${k * 100}%`; left.current.textContent = r.route ? `${m.toLocaleString('en-US')} m to go` : 'Arriving' } id = requestAnimationFrame(f) }; f(); return () => cancelAnimationFrame(id) }, [])
  return <div className="ride"><p role="status"><b>Deon <i>Cub</i></b> Riding to {to}</p><div className="track"><i ref={bar} /></div><div className="row"><span ref={left} /><button className="quiet" onClick={() => { if (live.ride) live.ride.t = live.ride.time }}>Arrive now (Esc)</button></div></div>
}
function Clouds() {
  const on = use((s) => s.phase === 'intro'), ride = use((s) => s.riding)
  useEffect(() => { if (!on) return; let id = 0; const el = document.getElementById('clouds')!; const f = () => { el.style.opacity = String(cloudCover(live.introTime)); id = requestAnimationFrame(f) }; f(); return () => { cancelAnimationFrame(id); el.style.opacity = '0' } }, [on])
  return <><div id="clouds" className="clouds" />{ride && <Ride to={ride} />}</>
}
const Toast = () => <div className="toast" role="status">{use((s) => s.toast)}</div>
/** Real time in Kenya, which also moves the sun. */
function Clock() {
  const [now, setNow] = useState(Date.now()); useEffect(() => { const id = setInterval(() => setNow(live.time ?? Date.now()), 1000); return () => clearInterval(id) }, [])
  return <time className="clock" title="Nairobi time"><b>{cityTime(now)}</b> {partOfDay(now)}</time>
}
function Hud() {
  const me = use((s) => s.me)
  useEffect(() => { if (celebrating(live.time ?? Date.now())) toast('Happy New Year 2027! Welcome to Venus City.') }, [])
  const near = use((s) => s.near), deed = use((s) => (s.near ? s.deeds[s.near] : undefined)), panel = use((s) => s.panel), riding = use((s) => s.riding)
  const B = ({ p, children }: { p: Panel; children: any }) => <button aria-pressed={panel === p} onClick={() => set({ panel: panel === p ? null : p })}>{children}</button>
  const door = use((s) => s.door), inside = use((s) => s.inside), spot = use((s) => s.spot), room = use((s) => s.room), top = inside && inside.at === inside.floors.length - 1
  if (riding) return <Credit />
  return <><nav className="top"><b className="brand">Venus City</b><Clock /><B p="map">Map</B><B p="directory">Businesses</B><B p="travel">Travel</B><button aria-pressed={panel === 'talk'} onClick={() => set(panel === 'talk' ? { panel: null } : { panel: 'talk', talk: 'guide' })}>Ask Zuri</button><B p="help">Controls</B>{!me && <button className="join" onClick={() => set({ panel: 'account' })}>Create account</button>}<AccountCircle /></nav>
    {inside && <><div key={inside.at + inside.id} className="blink" /><p className="where" role="status"><b>{inside.name}</b> <span>{inside.at ? `Floor ${inside.floors[inside.at].label}` : 'Ground floor'}, {inside.floors[inside.at].name}{room && room !== inside.floors[inside.at].name ? ` · ${room}` : ''}</span><button className="quiet" onClick={() => live.leave()}>Leave building</button></p></>}
    {inside && spot && !panel && (spot.kind === 'stairs' && inside.at > 0 && !top ? <div className="near two"><button onClick={() => live.act()}><kbd>E</kbd> Stairs up</button><button onClick={() => live.act(true)}><kbd>Q</kbd> Stairs down</button></div>
      : <button className="near" onClick={() => live.act()}><kbd>E</kbd><span>{{ exit: 'Go out to the street', lift: 'Call the lift', stairs: top && inside.at > 0 ? 'Stairs down' : 'Stairs up', host: 'Talk to the AI host', closed: `${spot.label} (closed)` }[spot.kind]}</span></button>)}
    {door && !panel && !inside && <button className="near" onClick={() => live.enter(door)}><kbd>E</kbd><span>Go inside <b>{LANDMARK_NAMES[door] ?? (door === near ? deed?.display_name : null) ?? 'this building'}</b></span></button>}
    {near && !door && !inside && !panel && <button className="near" onClick={() => set({ panel: near === 'deon-industries' ? 'travel' : 'building', selected: near })}><kbd>E</kbd><span><b>{LANDMARK_NAMES[near] ?? deed?.display_name ?? 'Unnamed building'}</b>{deed?.status === 'available' ? ` For sale, ${formatCredits(deed.price_credits)}` : ''}</span></button>}
    {!panel && !riding && <p className="hint">W A S D to walk · Shift to run · drag to look</p>}<Credit /><Panels /></>
}
