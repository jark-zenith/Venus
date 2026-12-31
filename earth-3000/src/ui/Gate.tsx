import { lazy, Suspense, useEffect, useState } from 'react'
import * as api from '../lib/api'
import { supabase } from '../lib/supabase'

// The city is downloaded only after the server says this account may enter.
const City = lazy(() => import('./App'))
type Pass = 'checking' | 'signed-out' | 'waiting' | 'locked' | 'in' | 'offline'

/** Early access, with the visitor's Venus Work sign-in. The database makes the decision and enforces it on every request; this screen only shows the answer. */
export default function Gate({ home = '/', identity }: { home?: string; identity?: api.Identity }) {
  const [why, setWhy] = useState(''), [pass, setPass] = useState<Pass>(import.meta.env.VITE_LOCAL_PREVIEW === '1' ? 'in' : 'checking')
  useEffect(() => {
    if (import.meta.env.VITE_LOCAL_PREVIEW === '1') return
    if (!identity) { setPass('signed-out'); return }
    let off = false, busy = false
    const check = async () => { if (busy) return; busy = true; try { const p = await api.enterWith(identity); if (!off) setPass(p) } catch (e) { if (!off) { setWhy(e instanceof Error ? e.message : ''); setPass('offline') } } finally { busy = false } }
    check()
    // Signing out of either one signs out of both.
    const stop = identity.onSignOut(() => { supabase.auth.signOut({ scope: 'local' }); if (!off) setPass('signed-out') }), { data } = supabase.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT' && !busy && !off) setPass('signed-out') })
    return () => { off = true; stop(); data.subscription.unsubscribe() }
  }, [identity])
  const wait = <div className="start"><p className="over">Earth 3000</p><h1>Venus City</h1><p className="dim">Loading…</p></div>
  return <div className="earth3000">{pass === 'in' ? <Suspense fallback={wait}><City /></Suspense> : pass === 'checking' ? wait
    : <main className="gate"><div><p className="over">Earth 3000</p><h1>Venus City</h1>
      {pass === 'waiting' ? <><p>Venus City is not open yet, and this account is not on the tester list.</p><button className="quiet" onClick={() => api.signOut()}>Use another account</button></>
        : pass === 'locked' ? <><p role="alert">This account is locked. Contact Venus Work support to ask why.</p><button className="quiet" onClick={() => api.signOut()}>Use another account</button></>
        : pass === 'offline' ? <><p role="alert">{why || 'Your access could not be checked. Check your connection and try again.'}</p><button onClick={() => location.reload()}>Try again</button></>
        : <><p>Venus City is in private testing. Approved testers sign in with their Venus Work account.</p><p><a className="button" href={identity?.signInUrl ?? 'https://venuswork.co.ke/login?next=%2Fvenus-city%2Fworld'}>Sign in with Venus Work</a></p></>}
      <p className="back"><a href={home}>Back to {home === '/' ? 'the start' : 'the countdown'}</a></p></div></main>}</div>
}
