import { type FormEvent, lazy, Suspense, useEffect, useState } from 'react'
import * as api from '../lib/api'
import { supabase } from '../lib/supabase'

// The city is downloaded only after the server says this account may enter.
const City = lazy(() => import('./App'))
type Pass = 'checking' | 'signed-out' | 'waiting' | 'in' | 'offline'

/** Early access. The database makes the decision and enforces it on every request; this screen only shows the answer. */
export default function Gate({ home = '/' }: { home?: string }) {
  const [pass, setPass] = useState<Pass>(import.meta.env.VITE_LOCAL_PREVIEW === '1' ? 'in' : 'checking')
  useEffect(() => {
    if (import.meta.env.VITE_LOCAL_PREVIEW === '1') return
    let off = false
    const check = async () => { try { const p = await api.accessState(); if (!off) setPass(p) } catch { if (!off) setPass('offline') } }
    check()
    const { data } = supabase.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') setPass('signed-out'); else if (e === 'SIGNED_IN') setTimeout(check, 0) })
    return () => { off = true; data.subscription.unsubscribe() }
  }, [])
  const wait = <div className="start"><p className="over">Earth 3000</p><h1>Venus City</h1><p className="dim">Loading…</p></div>
  return <div className="earth3000">{pass === 'in' ? <Suspense fallback={wait}><City /></Suspense> : pass === 'checking' ? wait
    : <main className="gate"><div><p className="over">Earth 3000</p><h1>Venus City</h1>
      {pass === 'waiting' ? <><p>Venus City is not open yet, and this account is not on the tester list.</p><button className="quiet" onClick={() => api.signOut()}>Use another account</button></>
        : pass === 'offline' ? <><p role="alert">Your access could not be checked. Check your connection and try again.</p><button onClick={() => location.reload()}>Try again</button></>
        : <><p>Venus City is in private testing. Approved testers can sign in here.</p><Entry /></>}
      <p className="back"><a href={home}>Back to {home === '/' ? 'the start' : 'the countdown'}</a></p></div></main>}</div>
}

function Entry() {
  const [mode, setMode] = useState<'in' | 'up' | 'sent'>('in'), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const d = new FormData(e.currentTarget), v = (k: string) => String(d.get(k) ?? ''); setBusy(true); setError('')
    try { if (mode === 'in') await api.signInOnly(v('email'), v('password')); else if (!(await api.signUp(v('email'), v('password'), v('name')))) setMode('sent') } catch (x) { setError(x instanceof Error ? x.message : 'Something went wrong') } finally { setBusy(false) }
  }
  if (mode === 'sent') return <><p role="status">We sent you an email. Open its link in this browser to confirm your account, then sign in.</p><button onClick={() => setMode('in')}>Sign in</button></>
  return <><form onSubmit={submit}>{mode === 'up' && <label>Name shown in the city<input name="name" required minLength={2} maxLength={40} autoComplete="nickname" /></label>}
    <label>Email<input name="email" type="email" required autoComplete="email" /></label><label>Password<input name="password" type="password" required minLength={mode === 'up' ? 10 : 1} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} /></label>
    {mode === 'up' && <p className="dim">Use at least 10 characters.</p>}{error && <p className="error" role="alert">{error}</p>}<button disabled={busy}>{mode === 'in' ? 'Sign in' : 'Create account'}</button></form>
    <button className="link" onClick={() => { setError(''); setMode(mode === 'in' ? 'up' : 'in') }}>{mode === 'in' ? 'First visit? Create your account' : 'Already have an account? Sign in'}</button></>
}
