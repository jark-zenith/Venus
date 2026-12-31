import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../lib/api'
import { type ServerClock, nextCheck, serverTime, syncClock } from '../city/launch'
import { supabase } from '../lib/supabase'
import Countdown from './Countdown'

// The city's code is fetched when the server lets this visitor in, or in the last minute so it is ready at midnight.
const loadCity = () => import('./App'), City = lazy(loadCity)
type Pass = 'checking' | 'signed-out' | 'waiting' | 'locked' | 'in' | 'offline'
const PREVIEW = import.meta.env.VITE_LOCAL_PREVIEW === '1'
/** Shown only until the server answers: 1 January 2027, 00:00 in Nairobi. */
const MIDNIGHT = Date.UTC(2026, 11, 31, 21)

/** The countdown, then the city. The server decides who may enter, using its own clock and the visitor's Venus Work sign-in, and checks again on every request. */
export default function Gate({ identity }: { identity?: api.Identity }) {
  const [pass, setPass] = useState<Pass>(PREVIEW ? 'in' : 'checking'), [why, setWhy] = useState('')
  const [open, setOpen] = useState(false), [clock, setClock] = useState<ServerClock | null>(null), [opensAt, setOpensAt] = useState(MIDNIGHT), busy = useRef(false), off = useRef(false)

  const check = useCallback(async () => {
    if (!identity) { setPass('signed-out'); return }
    if (busy.current) return; busy.current = true
    try { const p = await api.enterWith(identity); if (!off.current) setPass(p) } catch (e) { if (!off.current) { setWhy(e instanceof Error ? e.message : ''); setPass('offline') } } finally { busy.current = false }
  }, [identity])
  useEffect(() => {
    if (PREVIEW) return
    off.current = false; check()
    // Signing out of either one signs out of both.
    const stop = identity?.onSignOut(() => { supabase.auth.signOut({ scope: 'local' }); if (!off.current) setPass('signed-out') }), { data } = supabase.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT' && !busy.current && !off.current) setPass('signed-out') })
    return () => { off.current = true; stop?.(); data.subscription.unsubscribe() }
  }, [identity, check])

  // Ask the server for the time and whether the city is open, until it is.
  useEffect(() => {
    if (PREVIEW || open) return
    let gone = false, asking = false, id = 0, warm = 0, tries = 0, c: ServerClock | null = null, end = MIDNIGHT
    const ask = async () => {
      if (gone || asking) return; asking = true; clearTimeout(id)
      try {
        const sent = performance.now(), l = await api.launch(); if (gone) return
        if (l.open) { setOpen(true); return }
        c = syncClock(l.now, sent, performance.now()); end = l.opens_at; setClock(c); setOpensAt(end)
        const left = end - serverTime(c, performance.now()); tries = left > 0 ? 0 : tries + 1
        if (left > 0 && left < 150_000 && !warm) warm = window.setTimeout(() => { loadCity().catch(() => {}) }, Math.max(0, left - 60_000) + Math.random() * Math.min(left, 40_000))
        id = window.setTimeout(ask, nextCheck(left, tries))
      } catch { if (!gone) id = window.setTimeout(ask, nextCheck(0, ++tries)) } finally { asking = false }
    }
    // A sleeping laptop or phone can pause timers, so check again as soon as the page is seen.
    const seen = () => { if (!document.hidden) ask() }
    ask(); document.addEventListener('visibilitychange', seen); addEventListener('online', seen)
    return () => { gone = true; clearTimeout(id); clearTimeout(warm); document.removeEventListener('visibilitychange', seen); removeEventListener('online', seen) }
  }, [open])
  // Someone who was signed in and waiting gets their own account when the doors open. If that fails they still get in as a guest.
  const [late, setLate] = useState(false), pending = open && (pass === 'checking' || pass === 'waiting')
  useEffect(() => { if (!pending) return; if (pass === 'waiting') check(); const id = setTimeout(() => setLate(true), 8000); return () => clearTimeout(id) }, [pending]) // eslint-disable-line

  const wait = <div className="start"><p className="over">Earth 3000</p><h1>Venus City</h1><p className="dim" role="status">Loading…</p></div>
  const signIn = identity?.signInUrl ?? 'https://venuswork.co.ke/login?next=%2Fvenus-city%2Fworld'
  if (pass === 'in' || (open && pass !== 'locked' && (!pending || late))) return <div className="earth3000"><Suspense fallback={wait}><City auto={open} /></Suspense></div>
  if (open && pass !== 'locked') return <div className="earth3000">{wait}</div>
  return <div className="earth3000"><Countdown clock={clock} opensAt={opensAt}>
    {pass === 'locked' ? <><span role="alert">This account is locked. Contact Venus Work support.</span><button className="link" onClick={() => api.signOut()}>Sign out</button></>
      : pass === 'waiting' ? <><span role="status">This account can't enter early.</span><button className="link" onClick={() => api.signOut()}>Use another account</button></>
      : pass === 'offline' ? <><span role="alert">{why || 'Your access could not be checked.'}</span><button className="link" onClick={() => { setPass('checking'); check() }}>Try again</button></>
      : <a href={signIn}>Administrator entrance</a>}
  </Countdown></div>
}
