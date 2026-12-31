import { useEffect, useRef, useState } from 'react'
import { stickFrom } from '../city/stick'
import { live, use } from '../lib/store'

/** Phone and tablet controls. The left thumb walks; dragging anywhere else looks around; two fingers zoom. */
export function Touch() {
  const panel = use((s) => s.panel), base = useRef<HTMLDivElement>(null), knob = useRef<HTMLElement>(null), id = useRef(-1), [run, setRun] = useState(false)
  const rest = () => { id.current = -1; live.stick = { x: 0, y: 0 }; if (knob.current) knob.current.style.transform = '' }
  useEffect(() => { if (panel) rest() }, [panel])
  useEffect(() => { live.run = run; return () => { live.run = false } }, [run])
  useEffect(() => { addEventListener('blur', rest); return () => { removeEventListener('blur', rest); rest() } }, [])
  const move = (e: React.PointerEvent) => { if (e.pointerId !== id.current) return; const b = base.current!.getBoundingClientRect(), r = b.width / 2, s = stickFrom(e.clientX - b.left - r, e.clientY - b.top - r, r * 0.72); live.stick = { x: s.x, y: s.y }; knob.current!.style.transform = `translate(${s.dx}px,${s.dy}px)` }
  if (panel) return null
  return <div className="touch"><div ref={base} className="stick" role="group" aria-label="Walk" onPointerDown={(e) => { if (id.current !== -1) return; id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); move(e) }} onPointerMove={move} onPointerUp={(e) => e.pointerId === id.current && rest()} onPointerCancel={(e) => e.pointerId === id.current && rest()}><i ref={knob} /></div>
    <div className="keys"><button aria-pressed={run} onClick={() => setRun(!run)}>Run</button><button onPointerDown={() => { live.jump = true }} onClick={(e) => { if (e.detail === 0) live.jump = true }}>Jump</button></div></div>
}
