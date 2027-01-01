import { useEffect, useRef, useState } from 'react'
import { INTRO_LENGTH, cloudCover, introAt } from '../city/intro'
import { formatCredits } from '../city/economy'
import { nextView, VIEW_NAMES } from '../city/camera'
import { officeId } from '../city/interior'
import { stationOf } from '../city/subway'
import { rideProgress, rideSpeed } from '../city/routes'
import { loadAds, loadDeeds, loadMe, loadNotice, loadWeather } from '../lib/api'
import { get, live, set, setView, toast, use, type Panel } from '../lib/store'
import { supabase } from '../lib/supabase'
import Game from '../scene/Game'
import { LANDMARK_NAMES } from '../scene/landmarks'
import { Panels } from './Panels'
import { Touch } from './Touch'
import { AccountCircle } from './Account'
import { cityTime, partOfDay } from '../city/clock'
import { celebrating } from '../city/launch'
import { GEMMA } from '../city/tower'
import { ALTITUDE } from '../city/balloon'
import { words } from '../city/weather'
import { setSounds } from '../lib/sound'
import { canSpeak, hush, isQuiet, setQuiet, speak } from '../lib/voice'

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
  useEffect(() => { const f = () => { loadWeather().catch(() => {}) }; f(); const id = setInterval(f, 600000); return () => clearInterval(id) }, [])
  useEffect(() => { const c = new URLSearchParams(location.search).get('topup'); if (c) { toast('Thank you. Coins appear once the payment is confirmed.'); history.replaceState(null, '', location.pathname) } }, [])
  return <main><Game />{phase === 'error' ? <Failed /> : phase === 'loading' || phase === 'ready' ? <Start auto={auto} /> : phase === 'intro' ? <Intro /> : <><Hud /><SoundButton /></>}<Clouds /><Toast /></main>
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
const Credit = () => <p className="credit">Street data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>{use((s) => s.weather) && <> · Weather <a href="https://www.met.no/en" target="_blank" rel="noopener noreferrer">MET Norway</a></>}</p>
const CAPTIONS: Record<string, string> = { orbit: 'Low Earth orbit, year 3000', dive: 'Descending to the East African coast', clouds: '', approach: 'Venus City' }
function Intro() {
  const text = use(() => '')
  useEffect(() => { let id = 0; const f = () => { const el = document.getElementById('caption'); if (el) { const t = CAPTIONS[introAt(live.introTime).stage] ?? ''; if (el.textContent !== t) el.textContent = t } id = requestAnimationFrame(f) }; f(); return () => cancelAnimationFrame(id) }, [])
  return <><p id="caption" className="caption">{text}</p><button className="skip" onClick={() => { live.introTime = INTRO_LENGTH }}>Skip intro (Esc)</button></>
}
/** The Cub's touchscreen: where you are going and how far is left. */
function Ride({ to }: { to: string }) {
  const bar = useRef<HTMLElement>(null), left = useRef<HTMLSpanElement>(null)
  useEffect(() => { let id = 0; const f = () => { const r = live.ride; if (r && bar.current && left.current) { const k = Math.min(1, r.t / r.time), m = r.route ? Math.round((r.route.length * (1 - rideProgress(k))) / 10) * 10 : 0; bar.current.style.width = `${k * 100}%`; left.current.textContent = r.route ? `${Math.round(rideSpeed(r.route.length, Math.min(r.t, r.time)) * 3.6)} km/h (limit 40) · ${m.toLocaleString('en-US')} m to go` : 'Arriving' } id = requestAnimationFrame(f) }; f(); return () => cancelAnimationFrame(id) }, [])
  return <div className="ride"><p role="status"><b>Deon <i>Cub</i></b> Riding to {to}</p><div className="track"><i ref={bar} /></div><div className="row"><span ref={left} /><ViewButton /><button className="quiet" onClick={() => { if (live.ride) live.ride.t = live.ride.time }}>Arrive now (Esc)</button></div></div>
}
/** In the balloon: how high and how far, and every control as a button, so it works by touch too. */
function Sky() {
  const text = useRef<HTMLSpanElement>(null), bar = useRef<HTMLElement>(null), view = use((s) => s.view), [hover, setHover] = useState(false), zoom = (k: number) => { live.zoom = Math.max(2.2, Math.min(40, live.zoom * k)) }
  useEffect(() => { let id = 0; const f = () => { const k = live.sky; if (k && text.current && bar.current) { text.current.textContent = k.f.phase === 'up' ? `Rising, ${Math.round(k.f.y)} m` : k.f.phase === 'down' ? `Landing, ${Math.round(k.f.y)} m` : `${ALTITUDE} m up · ${(Math.round((k.length - k.f.s) / 10) * 10).toLocaleString('en-US')} m to go`; bar.current.style.width = `${(k.f.s / k.length) * 100}%` } id = requestAnimationFrame(f) }; f(); return () => cancelAnimationFrame(id) }, [])
  return <div className="ride sky" role="group" aria-label="Hot air balloon controls"><div className="track"><i ref={bar} /></div><div className="row"><span ref={text} /><button onClick={() => setView(view === 'eye' ? 'back' : 'eye')}>{view === 'eye' ? 'See the balloon' : 'From the basket'}</button><button onClick={() => setView(view === 'top' ? 'eye' : 'top')}>{view === 'top' ? 'Look ahead' : 'Look down'}</button><button aria-label="Zoom in" title="Zoom in" onClick={() => zoom(0.7)}>+</button><button aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1 / 0.7)}>−</button><button aria-pressed={hover} onClick={() => { if (live.sky) { live.sky.f = { ...live.sky.f, hover: !hover }; setHover(!hover) } }}>{hover ? 'Fly on' : 'Hover'}</button><button className="quiet" title="Land now (Esc)" onClick={() => live.land()}>Land now</button></div></div>
}
function Clouds() {
  const on = use((s) => s.phase === 'intro'), ride = use((s) => s.riding)
  useEffect(() => { if (!on) return; let id = 0; const el = document.getElementById('clouds')!; const f = () => { el.style.opacity = String(cloudCover(live.introTime)); id = requestAnimationFrame(f) }; f(); return () => { cancelAnimationFrame(id); el.style.opacity = '0' } }, [on])
  return <><div id="clouds" className="clouds" />{ride && <Ride to={ride} />}</>
}
/** Goes round the four camera views. */
function ViewButton() { const v = use((s) => s.view); return <button className="view" title="Change the camera (V)" onClick={() => setView(nextView(v))} aria-label={`Camera: ${VIEW_NAMES[v]}. Change to ${VIEW_NAMES[nextView(v)]}`}>{VIEW_NAMES[v]}</button> }
/** Turns the sounds of the city on and off. */
function SoundButton() { const on = use((s) => s.sounds); useEffect(() => setSounds(on), [on]); return <button className="sounds" aria-pressed={on} aria-label="City sounds" title={`City sounds: ${on ? 'on' : 'off'} (N)`} onClick={() => set({ sounds: !on })}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.500L12 18.500v-13L7.500 9.500z" />{on ? <path d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11" /> : <path d="M16 9.500l5 5M21 9.500l-5 5" />}</svg></button> }
const Toast = () => <div className="toast" role="status">{use((s) => s.toast)}</div>
/** Real time in Kenya, which also moves the sun. */
function Clock() {
  const [now, setNow] = useState(Date.now()); useEffect(() => { const id = setInterval(() => setNow(live.time ?? Date.now()), 1000); return () => clearInterval(id) }, [])
  const w = use((s) => s.weather), part = partOfDay(now)
  return <div className="clock" title={w ? `Nairobi time. ${w.observed ? 'Weather seen at Nairobi airport' : 'Nairobi weather for this hour'}, ${cityTime(Date.parse(w.at))}. Wind ${Math.round(w.wind * 3.6)} km/h` : 'Nairobi time'}><time><b>{cityTime(now)}</b> {part}</time>{w && <small>{w.temp}°C {words(w, part !== 'Night')}</small>}</div>
}
/** True once the device has shown it is used by touch. */
function useTouch() { const [on, setOn] = useState(() => matchMedia('(pointer: coarse)').matches); useEffect(() => { const f = (e: PointerEvent) => e.pointerType === 'touch' && setOn(true); addEventListener('pointerdown', f); return () => removeEventListener('pointerdown', f) }, []); return on }
const met = new Set<string>() // Gemma greets once at the gate and once at her desk, until the page closes
/** Gemma's welcome, shown and spoken, when someone arrives at Venus Tower and when they come in. */
function Welcome() {
  const where = use((s) => (s.inside ? (s.inside.id === 'venus-tower' && !s.inside.at ? 'desk' : '') : s.under || s.riding || s.touring ? '' : 'gate')) as '' | 'gate' | 'desk', panel = use((s) => s.panel), name = use((s) => s.me?.displayName), [on, setOn] = useState<'' | 'gate' | 'desk'>(''), [quiet, setMute] = useState(isQuiet())
  useEffect(() => {
    if (!where || met.has(where)) { setOn(''); return }
    if (where === 'gate' && Math.hypot(live.player.x + 645.5, live.player.z - 655) > 15) return
    met.add(where); setOn(where); const id = setTimeout(() => setOn(''), 30000)
    // Browsers only allow sound after the visitor has clicked or pressed a key.
    if ((navigator as any).userActivation?.hasBeenActive !== false) void speak(GEMMA[where], 'venus-tower')
    return () => { clearTimeout(id); hush() }
  }, [where])
  useEffect(() => { if (panel && on) { setOn(''); hush() } }, [panel, on])
  if (!on || panel) return null
  return <aside className="greet" aria-label="Welcome from Gemma"><p role="status"><b>Gemma, AI receptionist</b><br />{name ? `Hello ${name}. ` : ''}{GEMMA[on]}</p><div className="row"><button onClick={() => { hush(); set({ panel: 'talk', talk: 'venus-tower' }) }}>Talk to Gemma</button>{canSpeak() && <button className="quiet" onClick={() => { const q = !quiet; setQuiet(q); setMute(q); if (!q) void speak(GEMMA[on], 'venus-tower') }}>{quiet ? 'Sound on' : 'Mute'}</button>}<button className="quiet" onClick={() => { hush(); setOn('') }}>Close</button></div></aside>
}
function Hud() {
  const touch = useTouch()
  const me = use((s) => s.me)
  const notice = use((s) => s.notice), [read, setRead] = useState(''); useEffect(() => { const f = () => { loadNotice().catch(() => {}); loadAds().catch(() => {}) }; f(); const id = setInterval(f, 300000); return () => clearInterval(id) }, [])
  useEffect(() => { if (celebrating(live.time ?? Date.now())) toast('Happy New Year 2027! Welcome to Venus City.') }, [])
  const near = use((s) => s.near), deed = use((s) => (s.near ? s.deeds[s.near] : undefined)), panel = use((s) => s.panel), riding = use((s) => s.riding)
  const B = ({ p, children }: { p: Panel; children: any }) => <button aria-pressed={panel === p} onClick={() => set({ panel: panel === p ? null : p })}>{children}</button>
  const touring = use((s) => s.touring), pad = use((s) => s.pad), door = use((s) => s.door), inside = use((s) => s.inside), station = use((s) => s.station), under = use((s) => s.under), ticket = use((s) => s.ticket), spot = use((s) => s.spot), room = use((s) => s.room), going = use((s) => s.going), stage = use((s) => s.stage), board = use((s) => s.board), office = inside && !LANDMARK_NAMES[inside.id] ? officeId(room) : null, let_ = board?.offices.find((o) => o.office === office), top = inside && inside.at === inside.floors.length - 1
  if (riding) return <Credit />
  if (touring) return <><Sky /><Credit /></>
  return <><nav className={`top${touch ? ' tap' : ''}`}><b className="brand">Venus City</b><Clock /><B p="map">Map</B><B p="directory">Businesses</B><B p="travel">Travel</B><button aria-pressed={panel === 'talk'} onClick={() => set(panel === 'talk' ? { panel: null } : { panel: 'talk', talk: 'guide' })}>Ask Zuri</button><ViewButton /><B p="help">Controls</B>{!me && <button className="join" onClick={() => set({ panel: 'account' })}>Create account</button>}<AccountCircle /></nav>
    {notice && notice !== read && <p className="notice" role="status"><span>{notice}</span><button className="x" aria-label="Close this message" onClick={() => setRead(notice)}>×</button></p>}
    {inside && <>{!inside.smooth && <div key={inside.at + inside.id} className="blink" />}<p className="where" role="status"><b>{inside.name}</b> <span>{going || <>{inside.at ? `Floor ${inside.floors[inside.at].label}` : 'Ground floor'}, {inside.floors[inside.at].name}{room && room !== inside.floors[inside.at].name ? ` · ${room}${let_ ? `, ${let_.name}` : ''}` : ''}</>}</span><button className="quiet" onClick={() => live.leave()}>Leave building</button></p></>}
    {inside && !spot && office && !panel && !going && <button className="near" onClick={() => live.act()}><kbd>E</kbd><span>{let_ ? (let_.mine ? <><b>Office {office}</b> Yours</> : <><b>{let_.name}</b> Office {office}</>) : <><b>Office {office}</b>{board?.letting ? ` To let, ${formatCredits(board.rent)} for 30 days` : ' About this office'}</>}</span></button>}
    {inside && spot && !panel && !going && (spot.kind === 'stairs' && inside.at > 0 && !top ? <div className="near two"><button onClick={() => live.act()}><kbd>E</kbd> Stairs up</button><button onClick={() => live.act(true)}><kbd>Q</kbd> Stairs down</button></div>
      : <button className="near" onClick={() => live.act()}><kbd>E</kbd><span>{{ exit: 'Go out to the street', lift: 'Call the lift', cab: 'Choose a floor', stairs: top && inside.at > 0 ? 'Stairs down' : 'Stairs up', host: 'Talk to the AI host', screen: 'Watch the film', desk: spot.label, closed: `${spot.label} (closed)` }[spot.kind]}</span></button>)}
    {door && !panel && !inside && <button className="near" onClick={() => live.enter(door)}><kbd>E</kbd><span>Go inside <b>{LANDMARK_NAMES[door] ?? (door === near ? deed?.display_name : null) ?? 'this building'}</b></span></button>}
    {under && <p className="where" role="status"><b>Subway · {under.name}</b> <span>{under.say}{ticket ? ` · Ticket to ${stationOf(ticket.to)?.name}` : ''}</span>{under.riding ? <button className="quiet" onClick={() => live.skip()}>Arrive now</button> : <><button onClick={() => set({ panel: 'subway' })}>Tickets</button><button className="quiet" onClick={() => live.up()}>Go up to the street</button></>}</p>}
    {under?.spot && !panel && <button className="near" onClick={() => live.below()}><kbd>E</kbd><span>{under.spot === 'exit' ? 'Go up to the street' : 'Buy a ticket'}</span></button>}
    {station && !door && !inside && !under && !panel && <button className="near" onClick={() => live.down(station)}><kbd>E</kbd><span><b>Subway</b> Go down to {stationOf(station)?.name}</span></button>}
    {stage && !station && !door && !inside && !panel && <button className="near" onClick={() => set({ panel: 'travel' })}><kbd>E</kbd><span><b>Deon Cub stage</b> Take a ride</span></button>}
    {pad && !station && !stage && !door && !inside && !panel && <button className="near" onClick={() => set({ panel: 'sky' })}><kbd>E</kbd><span><b>Hot air balloon</b> Take a sky tour</span></button>}
    {near && !pad && !station && !stage && !door && !inside && !panel && <button className="near" onClick={() => set({ panel: near === 'deon-industries' ? 'travel' : 'building', selected: near })}><kbd>E</kbd><span><b>{LANDMARK_NAMES[near] ?? deed?.display_name ?? 'Unnamed building'}</b>{deed?.status === 'available' ? ` For sale, ${formatCredits(deed.price_credits)}` : ''}</span></button>}
    <Welcome /><Touch keys={touch} />{!panel && !riding && !touch && <p className="hint">W A S D to walk · Shift to run · drag to look</p>}<Credit /><Panels /></>
}
