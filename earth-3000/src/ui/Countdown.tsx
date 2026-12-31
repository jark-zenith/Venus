import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import { type ServerClock, serverTime, timeLeft } from '../city/launch'
import { Fireworks } from './Fireworks'

// Original drawings. They are inspired by today's AI helpers and are not anyone's logo.
const Burst = () => <svg viewBox="0 0 100 100" fill="none" stroke="#e8825f" strokeWidth="7" strokeLinecap="round">{[44, 34, 41, 30, 45, 36, 40, 31, 43, 35, 39].map((r, i) => { const a = (i / 11) * Math.PI * 2; return <path key={i} d={`M${50 + Math.cos(a) * 9} ${50 + Math.sin(a) * 9}L${50 + Math.cos(a) * r} ${50 + Math.sin(a) * r}`} /> })}</svg>
const Orbit = () => <svg viewBox="0 0 100 100" fill="none" stroke="#a9c9f5" strokeWidth="3"><ellipse cx="50" cy="50" rx="44" ry="17" transform="rotate(-28 50 50)" /><ellipse cx="50" cy="50" rx="44" ry="17" transform="rotate(38 50 50)" opacity=".55" /><circle cx="50" cy="50" r="8" fill="#e8f2ff" stroke="none" /><circle cx="88" cy="30" r="4.500" fill="#e8825f" stroke="none" /></svg>
/** A dark robot with one slanted light for a face. */
const Slash = () => <svg viewBox="0 0 100 120"><path d="M50 16V6" stroke="#8ea3bd" strokeWidth="3" /><circle cx="50" cy="5" r="4" fill="#e9f1fb" /><rect x="16" y="16" width="68" height="52" rx="17" fill="#141c2b" stroke="#8ea3bd" strokeWidth="2.500" /><rect x="25" y="26" width="50" height="32" rx="10" fill="#05080f" /><path d="M39 52 61 32" stroke="#f3f8ff" strokeWidth="5" strokeLinecap="round" /><circle cx="37" cy="36" r="3" fill="#8fc3f7" /><circle cx="63" cy="49" r="3" fill="#8fc3f7" /><rect x="28" y="73" width="44" height="30" rx="12" fill="#1c273a" stroke="#8ea3bd" strokeWidth="2.500" /><path d="M27 82 14 93M73 82l13-9" stroke="#8ea3bd" strokeWidth="5" strokeLinecap="round" /><path d="M42 110h16" stroke="#8fc3f7" strokeWidth="4" strokeLinecap="round" opacity=".7" /></svg>
/** A small warm robot with a burst on its chest. */
const Ember = () => <svg viewBox="0 0 100 120"><rect x="14" y="14" width="72" height="54" rx="25" fill="#e8825f" /><rect x="23" y="26" width="54" height="29" rx="14" fill="#2a1512" /><path d="M35 43q5-8 10 0M55 43q5-8 10 0" stroke="#ffe6d3" strokeWidth="4" strokeLinecap="round" fill="none" /><rect x="29" y="72" width="42" height="33" rx="15" fill="#c9664a" /><path d="M50 80v16M42 88h16M44.500 82.500l11 11M55.500 82.500l-11 11" stroke="#ffe6d3" strokeWidth="2.600" strokeLinecap="round" /><path d="M27 84 15 76M73 84l12 8" stroke="#c9664a" strokeWidth="6" strokeLinecap="round" /></svg>
/** A round scout with a single eye and side fins. */
const Scout = () => <svg viewBox="0 0 100 100"><path d="M18 40 4 28v36l14-8zM82 40l14-12v36l-14-8z" fill="#5f86bd" /><circle cx="50" cy="48" r="35" fill="#dfeafa" /><circle cx="50" cy="48" r="21" fill="#0b1a33" /><circle cx="50" cy="48" r="10" fill="#57b0ff" /><circle cx="54" cy="44" r="3.500" fill="#fff" /><path d="M38 90h24" stroke="#57b0ff" strokeWidth="4" strokeLinecap="round" opacity=".6" /></svg>

// [drawing, left %, top %, size, seconds, depth]. All of them keep to the top and bottom, or the far sides, so the digits stay clear.
type Floater = [() => ReactNode, number, number, number, number, number]
const WIDE: Floater[] = [[Slash, 7, 20, 112, 15, 26], [Ember, 85, 17, 104, 18, 30], [Burst, 25, 9, 58, 26, 12], [Orbit, 69, 8, 76, 30, 14], [Scout, 88, 65, 78, 13, 20], [Burst, 8, 68, 92, 34, 24], [Ember, 26, 79, 56, 17, 10], [Slash, 67, 78, 62, 20, 12], [Orbit, 47, 84, 48, 24, 8]]
const NARROW: Floater[] = [[Slash, 7, 9, 62, 15, 0], [Burst, 42, 6, 38, 28, 0], [Ember, 72, 12, 58, 18, 0], [Orbit, 10, 74, 52, 26, 0], [Scout, 71, 71, 50, 14, 0]]

const two = (n: number) => String(n).padStart(2, '0')
const useMedia = (q: string) => { const [on, set] = useState(() => matchMedia(q).matches); useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [q]); return on }

/** The launch screen. It only shows the time; the server decides when anyone may enter. */
export default function Countdown({ clock, opensAt, children }: { clock: ServerClock | null; opensAt: number; children: ReactNode }) {
  const [, tick] = useState(0), still = useMedia('(prefers-reduced-motion:reduce)'), narrow = useMedia('(max-width:700px)'), sky = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!clock) return; let id = 0
    // Wake just after each server second changes, so everyone's digits turn together.
    const next = () => { tick((n) => n + 1); id = window.setTimeout(next, ((opensAt - serverTime(clock, performance.now())) % 1000 + 1000) % 1000 + 8) }
    next(); return () => clearTimeout(id)
  }, [clock, opensAt])
  useEffect(() => {
    if (still || narrow) return
    const move = (e: PointerEvent) => { sky.current?.style.setProperty('--mx', String(e.clientX / innerWidth - 0.5)); sky.current?.style.setProperty('--my', String(e.clientY / innerHeight - 0.5)) }
    addEventListener('pointermove', move, { passive: true }); return () => removeEventListener('pointermove', move)
  }, [still, narrow])
  const t = clock && timeLeft(opensAt, serverTime(clock, performance.now()))
  const units: [string, number | undefined][] = [...(t && t.days > 0 ? [['Days', t.days] as [string, number]] : []), ['Hours', t?.hours], ['Minutes', t?.minutes], ['Seconds', t?.seconds]]
  return <main className="launch"><Fireworks still={still} />
    <div ref={sky} className={still ? 'floaters still' : 'floaters'} aria-hidden="true">{(narrow ? NARROW : WIDE).map(([Art, x, y, size, time, depth], i) => <span key={`${narrow}${i}`} style={{ left: `${x}%`, top: `${y}%`, width: size, '--d': `${depth}px` } as CSSProperties}><i style={{ animationDuration: `${time}s`, animationDelay: `${-i * 3.7}s` }}><Art /></i></span>)}</div>
    <section className="count"><h1>Venus City opens in</h1>
      <div className="digits" role="timer" aria-label={t ? `${t.days ? `${t.days} days, ` : ''}${t.hours} hours, ${t.minutes} minutes` : 'Checking the time'}>{units.map(([name, n]) => <div key={name} aria-hidden="true"><b>{n === undefined ? '--' : two(n)}</b><span>{name}</span></div>)}</div>
    </section>
    <footer>{children}</footer></main>
}
