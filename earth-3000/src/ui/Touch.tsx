import { useEffect, useRef, useState } from 'react'
import { stickFrom } from '../city/stick'
import { act } from '../lib/act'
import { live, toast, use } from '../lib/store'

/** The hand at the bottom left, on every device: drag it to walk, tap it to use what is in reach. On touch screens the right thumb also gets Run and Jump; dragging anywhere else looks around and two fingers zoom. */
export function Touch({ keys }: { keys: boolean }) {
  const panel = use((s) => s.panel), reach = use((s) => !!(s.inside ? s.spot : s.door || s.stage || s.near)), base = useRef<HTMLDivElement>(null), knob = useRef<HTMLElement>(null), id = useRef(-1), from = useRef({ x: 0, y: 0, t: 0, far: false }), [run, setRun] = useState(false)
  const rest = () => { id.current = -1; live.stick = { x: 0, y: 0 }; if (knob.current) knob.current.style.transform = '' }
  const use_ = () => { if (!act()) toast('Walk up to a door, a desk or a Cub stage, then tap the hand.') }
  useEffect(() => { if (panel) rest() }, [panel])
  useEffect(() => { live.run = run; return () => { live.run = false } }, [run])
  useEffect(() => { addEventListener('blur', rest); return () => { removeEventListener('blur', rest); rest() } }, [])
  const move = (e: React.PointerEvent) => {
    if (e.pointerId !== id.current) return
    const f = from.current; if (Math.hypot(e.clientX - f.x, e.clientY - f.y) > 8) f.far = true; if (!f.far && performance.now() - f.t < 180) return // still a tap
    const b = base.current!.getBoundingClientRect(), r = b.width / 2, s = stickFrom(e.clientX - b.left - r, e.clientY - b.top - r, r * 0.72); live.stick = { x: s.x, y: s.y }; knob.current!.style.transform = `translate(${s.dx}px,${s.dy}px)`
  }
  if (panel) return null
  return <div className="touch"><div ref={base} className={`stick${reach ? ' ready' : ''}`} role="button" tabIndex={0} aria-label="Hand: drag to walk, press to use what is next to you"
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); use_() } }}
    onPointerDown={(e) => { if (id.current !== -1) return; id.current = e.pointerId; from.current = { x: e.clientX, y: e.clientY, t: performance.now(), far: false }; e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={move}
    onPointerUp={(e) => { if (e.pointerId !== id.current) return; const tap = !from.current.far && performance.now() - from.current.t < 450; rest(); if (tap) use_() }} onPointerCancel={(e) => e.pointerId === id.current && rest()}>
    <i ref={knob}><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 12.5V5.6a1.4 1.4 0 0 1 2.8 0V11m0-6.900a1.400 1.400 0 0 1 2.800 0V11m0-5.400a1.400 1.400 0 0 1 2.800 0V12m0-3.600a1.400 1.400 0 0 1 2.800 0v6.200a6.400 6.400 0 0 1-6.400 6.400h-.9a6 6 0 0 1-4.900-2.600L3.900 14.300a1.450 1.450 0 0 1 2.300-1.750L8 14.600" /></svg></i></div>
    {keys && <div className="keys"><button aria-pressed={run} onClick={() => setRun(!run)}>Run</button><button onPointerDown={() => { live.jump = true }} onClick={(e) => { if (e.detail === 0) live.jump = true }}>Jump</button></div>}</div>
}
