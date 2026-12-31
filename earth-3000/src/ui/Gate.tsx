import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../lib/api'
import { supabase } from '../lib/supabase'

const loadCity = () => import('./App'), City = lazy(loadCity)
type Pass = 'checking' | 'signed-out' | 'waiting' | 'locked' | 'in' | 'offline'
const PREVIEW = import.meta.env.VITE_LOCAL_PREVIEW === '1'

/** The way into the city. The server decides who may enter, using its own clock and the visitor's Venus Work sign-in, and checks again on every request. */
export default function Gate({ identity }: { identity?: api.Identity }) {
  const [pass, setPass] = useState<Pass>(PREVIEW ? 'in' : 'checking')
  const [open, setOpen] = useState<boolean | null>(null), busy = useRef(false), off = useRef(false)

  const check = useCallback(async () => {
    if (!identity) { setPass('signed-out'); return }
    if (busy.current) return; busy.current = true
    try { const p = await api.enterWith(identity); if (!off.current) setPass(p) } catch (e) { if (!off.current) { api.note.signIn = e instanceof Error ? e.message : ''; setPass('offline') } } finally { busy.current = false }
  }, [identity])
  useEffect(() => {
    if (PREVIEW) return
    off.current = false; check()
    // Signing out of either one signs out of both.
    const stop = identity?.onSignOut(() => { supabase.auth.signOut({ scope: 'local' }); if (!off.current) setPass('signed-out') }), { data } = supabase.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT' && !busy.current && !off.current) setPass('signed-out') })
    return () => { off.current = true; stop?.(); data.subscription.unsubscribe() }
  }, [identity, check])

  // Ask the server whether the public may enter. A failed request is tried again, so a weak connection doesn't shut anyone out.
  useEffect(() => {
    if (PREVIEW) return; let gone = false, id = 0, tries = 0
    const ask = async () => { try { const l = await api.launch(); if (!gone) setOpen(l.open) } catch { if (!gone) id = window.setTimeout(ask, Math.min(1000 * 1.5 ** ++tries, 8000)) } }
    loadCity().catch(() => {}); ask(); return () => { gone = true; clearTimeout(id) }
  }, [])
  // Someone signed in to Venus Work gets their own account. If that takes too long or fails they still get in as a guest.
  const [late, setLate] = useState(false), pending = !!open && (pass === 'checking' || pass === 'waiting')
  useEffect(() => { if (!pending) return; if (pass === 'waiting') check(); const id = setTimeout(() => setLate(true), 8000); return () => clearTimeout(id) }, [pending]) // eslint-disable-line

  const wait = <div className="start"><p className="over">Earth 3000</p><h1>Venus City</h1><p className="dim" role="status">Loading…</p></div>
  const signIn = identity?.signInUrl ?? 'https://venuswork.co.ke/login?next=%2Fvenus-city%2Fworld', out = <button className="link" onClick={() => api.signOut()}>Sign out</button>
  if (pass === 'in' || (open && pass !== 'locked' && (!pending || late))) return <div className="earth3000"><Suspense fallback={wait}><City auto /></Suspense></div>
  if (pass === 'locked') return <div className="earth3000"><div className="start"><h1>Venus City</h1><p role="alert">This account is locked. Contact Venus Work support.</p><p>{out}</p></div></div>
  if (open === false) return <div className="earth3000"><div className="start"><h1>Venus City</h1><p role="status">The city is closed right now. Please come back soon.</p><p>{pass === 'signed-out' ? <a href={signIn}>Sign in</a> : out}</p></div></div>
  return <div className="earth3000">{wait}</div>
}
