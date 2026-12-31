import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { spawn } from '../city/player'
import { creditsForUsd, deonCubFare, formatCredits } from '../city/economy'
import * as api from '../lib/api'
import { live, type Panel, set, toast, use } from '../lib/store'
import { LANDMARK_NAMES } from '../scene/landmarks'
import { Talk, TalkButton } from './Talk'
import { BODIES, EXTRAS, HAIR, OUTFITS, toLook } from '../scene/character'

const open = (panel: Panel) => set({ panel })
const newKey = () => crypto.randomUUID()
const CATEGORIES = ['design', 'software', 'marketing', 'writing', 'video', 'business', 'education', 'other']

export function Frame({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { const before = document.activeElement as HTMLElement | null; ref.current?.focus(); return () => before?.focus?.() }, [])
  return <section ref={ref} tabIndex={-1} role="dialog" aria-label={title} className={`panel${wide ? ' wide' : ''}`}><header><h2>{title}</h2><button className="x" onClick={() => open(null)} aria-label="Close">×</button></header><div className="body">{children}</div></section>
}
/** Runs one action at a time and shows its error next to the button. */
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  return { busy, error: error && <p className="error" role="alert">{error}</p>, run: async (f: () => Promise<unknown>) => { if (busy) return; setBusy(true); setError(''); try { await f() } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong') } finally { setBusy(false) } } }
}
export function useLoad<T>(f: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState('')
  useEffect(() => { let off = false; f().then((d) => !off && setData(d), (e) => !off && setError(e.message)); return () => { off = true } }, deps)
  return { data, setData, note: error ? <p className="error" role="alert">{error}</p> : !data ? <p className="dim">Loading…</p> : null }
}
export const NeedAccount = ({ to }: { to: string }) => <p>Sign in to {to}. <button className="link" onClick={() => open('account')}>Sign in or create an account</button></p>

function Building() {
  const id = use((s) => s.selected)!, deed = use((s) => s.deeds[id]), me = use((s) => s.me), a = useAction()
  const mine = !!me?.buildings.includes(id), [name, setName] = useState(deed?.display_name ?? ''), [ent, setEnt] = useState(deed?.enterprise_id ?? ''), key = useRef(newKey())
  if (LANDMARK_NAMES[id]) return <Frame title={LANDMARK_NAMES[id]}><GoInside id={id} /><p>{({ 'artir-networks': 'The city\'s first supertall tower, 680 m high and home of a fictional network company.', 'venus-tower': 'VenusHQ, the 450 m headquarters of Venuswork.co.ke, where clients hire freelancers and digital services.', 'tech-house': 'A home for makers, classes and events.', 'pruden-industries': 'Builds and runs the ten Pruden satellites that connect Earth 3000. The dish outside is their ground station.', 'deon-industries': 'Headquarters of Deon Industries, 340 m across and 280 m tall, and the mobility hub for every Deon Cub.', 'teravex-labs': 'A 340 m research campus with twin 280 m towers, working on AI for Africa.', 'kito-exchange': 'A fictional trading house.' } as any)[id]}</p>{id === 'venus-tower' && <p><a href="https://venuswork.co.ke" target="_blank" rel="noopener noreferrer">Visit venuswork.co.ke</a></p>}<p className="dim">City landmark. Not for sale.</p><TalkButton id={id} /></Frame>
  if (!deed) return <Frame title="Building"><p>This building is outside the first district and is not for sale yet.</p></Frame>
  const attached = me?.enterprises.find((e) => e.id === deed.enterprise_id)
  return <Frame title={deed.display_name ?? 'Unnamed building'}>
    <p className="dim">ID {id}</p><GoInside id={id} />
    {deed.status === 'available' && <>
      <p><span className="tag green">For sale</span> <b>{formatCredits(deed.price_credits)}</b></p>
      {!me ? <NeedAccount to="buy this building" /> : <form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.buyBuilding(deed, key.current, name.trim() || null, ent || null); toast('The building is yours'); open(null) }) }}>
        {me.enterprises.length > 0 && <label>Use for<select value={ent} onChange={(e) => setEnt(e.target.value)}><option value="">No business, just a name</option>{me.enterprises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>}
        {!ent && <label>Name on the sign<input value={name} maxLength={60} minLength={2} onChange={(e) => setName(e.target.value)} placeholder="You can add this later" /></label>}
        <p className="dim">Your balance: {formatCredits(me.balance)}</p>
        <button disabled={a.busy || me.balance < deed.price_credits}>{me.balance < deed.price_credits ? 'Not enough credits' : `Buy for ${formatCredits(deed.price_credits)}`}</button></form>}
    </>}
    {deed.status === 'reserved' && <p><span className="tag">Reserved</span> Not for sale.</p>}
    {deed.status === 'owned' && !mine && <p><span className="tag blue">Owned</span></p>}
    {mine && <><p><span className="tag gold">Yours</span></p>
      <form onSubmit={(e) => { e.preventDefault(); a.run(async () => { const n = await api.renameBuilding(id, name); toast(n > 1 ? `Renamed on ${n} buildings and assets` : 'Sign updated') }) }}>
        <label>Name on the sign<input required value={name} maxLength={60} minLength={2} onChange={(e) => setName(e.target.value)} /></label>
        {attached && <p className="dim">This sign belongs to {attached.name}. Renaming it changes every building and asset of that business.</p>}<button disabled={a.busy}>Save name</button></form>
      <label>Business in this building<select value={deed.enterprise_id ?? ''} disabled={a.busy} onChange={(e) => a.run(async () => { await api.attachBuilding(id, e.target.value || null); toast('Building updated') })}><option value="">None</option>{me!.enterprises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label></>}
    {a.error}
  </Frame>
}

/** Way in, from the panel of the building you are next to. */
function GoInside({ id }: { id: string }) { const near = use((s) => s.near === id || s.door === id); return near ? <p><button onClick={() => live.enter(id)}>Go inside</button></p> : null }
/** The lift: every floor of the building you are in. */
function Lift() {
  const q = use((s) => s.inside); if (!q) return null
  return <Frame title={`${q.name}, lift`}><div className="floors">{q.floors.map((f, i) => ({ ...f, i })).reverse().map((f) => <button key={f.i} disabled={f.i === q.at} onClick={() => live.floor(f.i)}><b>{f.label}</b>{f.name}{f.i === q.at && ', you are here'}</button>)}</div></Frame>
}

function Directory() {
  const me = use((s) => s.me), { data, note } = useLoad(api.listBusinesses, [me?.enterprises]), [q, setQ] = useState(''), [cat, setCat] = useState(''), [pick, setPick] = useState<string[]>([])
  const [edit, setEdit] = useState<any>(null)
  if (edit) return <BusinessForm start={edit} done={() => setEdit(null)} />
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const list = (data ?? []).filter((b) => (!cat || b.category === cat) && words.every((w) => `${b.name} ${b.tagline} ${b.description} ${b.category}`.toLowerCase().includes(w))), chosen = (data ?? []).filter((b) => pick.includes(b.id))
  const money = (n: number | null) => (n == null ? 'Ask' : `$${n.toLocaleString('en-US')}`), days = (n: number | null) => (n == null ? 'Ask' : `${n} day${n === 1 ? '' : 's'}`)
  return <Frame title="Business directory" wide>
    <div className="row"><input aria-label="Search businesses" placeholder="Search services" value={q} onChange={(e) => setQ(e.target.value)} /><select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
    {chosen.length > 1 && <table><thead><tr><th>Compare</th>{chosen.map((b) => <th key={b.id}>{b.name}</th>)}</tr></thead><tbody><tr><td>Category</td>{chosen.map((b) => <td key={b.id}>{b.category}</td>)}</tr><tr><td>From</td>{chosen.map((b) => <td key={b.id}>{money(b.starting_price_usd)}</td>)}</tr><tr><td>Delivery</td>{chosen.map((b) => <td key={b.id}>{days(b.delivery_days)}</td>)}</tr></tbody></table>}
    {note}{data && !list.length && <p className="dim">{data.length ? 'No business matches that search.' : 'No businesses are listed yet. Yours could be the first.'}</p>}
    <ul className="cards">{list.map((b) => <li key={b.id}><h3>{b.name}</h3><p>{b.tagline}</p>{b.description && <p className="dim">{b.description}</p>}<p className="dim">{b.category} · from {money(b.starting_price_usd)} · {days(b.delivery_days)}</p>
      <label className="check"><input type="checkbox" checked={pick.includes(b.id)} disabled={!pick.includes(b.id) && pick.length >= 3} onChange={() => setPick(pick.includes(b.id) ? pick.filter((i) => i !== b.id) : [...pick, b.id])} />Compare</label>{b.website && <a href={b.website} target="_blank" rel="noopener noreferrer nofollow">Website</a>}</li>)}</ul>
    <h3>Your businesses</h3>{me ? <>{me.enterprises.map((e) => <p key={e.id}>{e.name} <span className="tag">{e.suspended ? 'suspended' : e.listed ? 'listed' : 'draft'}</span> <button className="link" onClick={() => setEdit(e)}>Edit</button></p>)}<button onClick={() => setEdit({ name: '', tagline: '', description: '', category: 'design', website: '', starting_price_usd: '', delivery_days: '', listed: true })}>Add a business</button></> : <NeedAccount to="list your business" />}
  </Frame>
}
function BusinessForm({ start, done }: { start: any; done: () => void }) {
  const [f, setF] = useState({ ...start, website: start.website ?? '', starting_price_usd: start.starting_price_usd ?? '', delivery_days: start.delivery_days ?? '' }), a = useAction()
  const on = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  return <Frame title={start.id ? 'Edit business' : 'Add a business'}><form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.saveEnterprise(f); toast('Business saved'); done() }) }}>
    <label>Name<input required minLength={2} maxLength={60} value={f.name} onChange={on('name')} /></label><label>Short summary<input maxLength={140} value={f.tagline} onChange={on('tagline')} /></label>
    <label>What you offer<textarea maxLength={2000} rows={4} value={f.description} onChange={on('description')} /></label><label>Category<select value={f.category} onChange={on('category')}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
    <div className="row"><label>Prices from (US$)<input type="number" min={0} max={1000000} value={f.starting_price_usd} onChange={on('starting_price_usd')} /></label><label>Delivery (days)<input type="number" min={1} max={365} value={f.delivery_days} onChange={on('delivery_days')} /></label></div>
    <label>Website<input type="url" pattern="https://.*" placeholder="https://" value={f.website} onChange={on('website')} /></label><label className="check"><input type="checkbox" checked={f.listed} onChange={on('listed')} />Show in the public directory</label>
    {a.error}<div className="row"><button disabled={a.busy}>Save</button><button type="button" className="quiet" onClick={done}>Cancel</button></div></form></Frame>
}

const KIND: Record<string, string> = { topup: 'Top-up', building: 'Building', service: 'City service', travel: 'Deon Cub ride', refund: 'Refund' }
function Wallet() {
  const me = use((s) => s.me), a = useAction(), [usd, setUsd] = useState(10)
  const pay = useLoad(api.paymentsOpen), ledger = useLoad(() => (me ? api.loadLedger() : Promise.resolve([])), [me?.balance, me?.userId]), services = useLoad(api.listServices)
  if (!me) return <Frame title="City wallet"><NeedAccount to="use the city wallet" /></Frame>
  return <Frame title="City wallet"><p className="big">{formatCredits(me.balance)}</p><p className="dim">$1 = 1,000 city credits. Credits are spent in the city and can't be transferred or cashed out.</p>
    <h3>Top up</h3>{pay.note}{pay.data && (!pay.data.payments_enabled ? <p>Top-ups are not open yet.</p> : pay.data.provider === 'mpesa' ? <Mpesa test={pay.data.payment_mode === 'test'} /> : <form onSubmit={(e) => { e.preventDefault(); a.run(async () => { location.assign(await api.startTopup(usd)) }) }}>{pay.data.payment_mode === 'test' && <p className="tag">Test mode: no real money is taken</p>}<label>Amount (US$)<input type="number" min={1} max={500} step={1} value={usd} onChange={(e) => setUsd(Number(e.target.value))} /></label><button disabled={a.busy}>Get {Number.isInteger(usd) && usd > 0 && usd <= 500 ? formatCredits(creditsForUsd(usd)) : 'credits'}</button></form>)}
    <h3>City services</h3>{services.note}{services.data?.map((s) => <Service key={s.id} s={s} balance={me.balance} />)}
    {a.error}<h3>History</h3>{ledger.note}{ledger.data && !ledger.data.length && <p className="dim">Nothing yet.</p>}
    <table><tbody>{ledger.data?.map((l) => <tr key={l.id}><td>{new Date(l.created_at).toLocaleDateString()}</td><td>{KIND[l.kind]}</td><td className="num">{l.amount > 0 ? '+' : ''}{Number(l.amount).toLocaleString('en-US')}</td></tr>)}</tbody></table></Frame>
}
/** Sends an M-Pesa prompt to the User's phone, then waits for the server to confirm the payment. */
function Mpesa({ test }: { test: boolean }) {
  const [usd, setUsd] = useState(5), [phone, setPhone] = useState(''), [wait, setWait] = useState<{ ref: string; kes: number } | null>(null), [note, setNote] = useState(''), a = useAction()
  useEffect(() => {
    if (!wait) return; let off = false, id = 0; const end = Date.now() + 150_000
    const look = async () => {
      const st = await api.topupStatus(wait.ref).catch(() => 'pending' as const); if (off) return
      if (st === 'pending' && Date.now() < end) { id = window.setTimeout(look, 3000); return }
      setWait(null); setNote({ paid: 'Payment received. Your credits are in your wallet.', failed: 'The payment was cancelled or did not go through. You were not given credits.', review: 'We received a payment that needs checking. The city owner will look at it.', pending: 'M-Pesa has not confirmed yet. If you paid, your credits will appear here soon.' }[st])
      if (st === 'paid') api.loadMe().catch(() => {})
    }
    id = window.setTimeout(look, 4000); return () => { off = true; clearTimeout(id) }
  }, [wait])
  if (wait) return <p role="status">Check your phone and enter your M-Pesa PIN there to pay KSh {wait.kes.toLocaleString('en-US')}. Waiting for confirmation…</p>
  return <form onSubmit={(e) => { e.preventDefault(); setNote(''); a.run(async () => { const r = await api.startMpesa(usd, phone); setWait({ ref: r.reference, kes: r.amount_kes }) }) }}>{test && <p className="tag">Test mode: no real money is taken</p>}
    <div className="row"><label>Amount (US$)<input type="number" required min={1} max={500} step={1} value={usd} onChange={(e) => setUsd(Number(e.target.value))} /></label><label>M-Pesa number<input type="tel" required autoComplete="tel" placeholder="0712 345 678" value={phone} onChange={(e) => setPhone(e.target.value)} /></label></div>
    <p className="dim">You pay in Kenyan shillings at today's rate. Your phone shows the exact amount before you enter your PIN.</p>{note && <p role="status">{note}</p>}{a.error}<button disabled={a.busy}>Get {Number.isInteger(usd) && usd > 0 && usd <= 500 ? formatCredits(creditsForUsd(usd)) : 'credits'}</button></form>
}
function Service({ s, balance }: { s: { id: string; name: string; description: string; price_credits: number }; balance: number }) {
  const a = useAction(), key = useRef(newKey())
  return <div className="item"><div><b>{s.name}</b><p className="dim">{s.description}</p></div><button disabled={a.busy || balance < s.price_credits} onClick={() => a.run(async () => { await api.buyService(s.id, s.price_credits, key.current); key.current = newKey(); toast(`${s.name}: enjoy the view`); live.player = spawn(-645.5, 655); live.pitch = 0.75; live.zoom = 40; open(null) })}>{formatCredits(s.price_credits)}</button>{a.error}</div>
}

function Travel() {
  const me = use((s) => s.me), { data, note } = useLoad(api.listStops), a = useAction(), key = useRef(newKey())
  if (!data) return <Frame title="Deon Cubs">{note}</Frame>
  const here = [...data].sort((p, q) => Math.hypot(p.x - live.player.x, p.z - live.player.z) - Math.hypot(q.x - live.player.x, q.z - live.player.z))[0], away = Math.hypot(here.x - live.player.x, here.z - live.player.z)
  return <Frame title="Deon Cubs"><p>Self-driving electric taxis for two, by Deon Industries. Your nearest stop is <b>{here.name}</b>, {Math.round(away)} m away.</p>{!me && <NeedAccount to="ride" />}
    {data.filter((s) => s.id !== here.id).map((s) => { const fare = deonCubFare(here, s); return <div className="item" key={s.id}><b>{s.name}</b><button disabled={!me || a.busy || me.balance < fare} onClick={() => a.run(async () => { await api.ride(here.id, s.id, key.current); key.current = newKey(); live.startRide(here, s) })}>{formatCredits(fare)}</button></div> })}
    {me && <p className="dim">Your balance: {formatCredits(me.balance)}. Walking is always free.</p>}{a.error}<TalkButton id="deon-industries" /></Frame>
}

function Account() {
  const me = use((s) => s.me); return me ? <Profile /> : <SignIn />
}
function SignIn() {
  const [mode, setMode] = useState<'in' | 'up'>('in'), [sent, setSent] = useState(false), a = useAction()
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const d = new FormData(e.currentTarget), v = (k: string) => String(d.get(k) ?? ''); a.run(async () => { if (mode === 'in') { await api.signIn(v('email'), v('password')); toast('Welcome back'); open(null) } else if (await api.signUp(v('email'), v('password'), v('name'))) { toast('Welcome to Venus City') } else setSent(true) }) }
  if (sent) return <Frame title="Check your email"><p>We sent you a link. Open it to confirm your account, then sign in here.</p><button onClick={() => { setSent(false); setMode('in') }}>Sign in</button></Frame>
  return <Frame title={mode === 'in' ? 'Sign in' : 'Create an account'}><form onSubmit={submit}>{mode === 'up' && <label>Name shown in the city<input name="name" required minLength={2} maxLength={40} autoComplete="nickname" /></label>}<label>Email<input name="email" type="email" required autoComplete="email" /></label><label>Password<input name="password" type="password" required minLength={mode === 'up' ? 10 : 1} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>{mode === 'up' && <p className="dim">Use at least 10 characters.</p>}{a.error}<button disabled={a.busy}>{mode === 'in' ? 'Sign in' : 'Create account'}</button></form>
    <button className="link" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'New here? Create an account' : 'Already have an account? Sign in'}</button></Frame>
}
function Profile() {
  const me = use((s) => s.me)!, [name, setName] = useState(me.displayName), [look, setLook] = useState(toLook(me.appearance)), a = useAction()
  const colour = (k: 'skin' | 'hair' | 'top' | 'bottom' | 'shoes', t: string) => <label className="colour">{t}<input type="color" value={look[k]} onChange={(e) => setLook({ ...look, [k]: e.target.value })} /></label>
  const pick = (k: 'body' | 'outfit' | 'hairStyle' | 'accessory', t: string, all: readonly string[]) => <label>{t}<select value={look[k]} onChange={(e) => setLook(k === 'body' ? { ...look, body: e.target.value as any, hairStyle: e.target.value === 'male' ? 'fade' : 'braids' } : { ...look, [k]: e.target.value } as any)}>{all.map((v) => <option key={v}>{v}</option>)}</select></label>
  return <Frame title="Your character"><form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.saveProfile(name, look); toast('Character saved') }) }}><label>Name shown in the city<input value={name} required minLength={2} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
    <div className="row">{pick('body', 'Venus Citizen', BODIES)}{pick('outfit', 'Clothes', OUTFITS)}</div>
    <div className="swatches">{colour('skin', 'Skin')}{colour('hair', 'Hair')}{look.outfit !== 'uniform' && <>{colour('top', 'Top')}{colour('bottom', 'Trousers')}{colour('shoes', 'Shoes')}</>}</div>
    <div className="row">{pick('hairStyle', 'Hair style', HAIR)}{pick('accessory', 'Accessory', EXTRAS)}</div>
    {a.error}<button disabled={a.busy}>Save character</button></form><p>You own {me.buildings.length} building{me.buildings.length === 1 ? '' : 's'}.</p><div className="row">{me.isAdmin && <button onClick={() => open('owner')}>Control room</button>}<button className="quiet" onClick={() => a.run(api.signOut)}>Sign out</button></div></Frame>
}

function CityMap() {
  const ref = useRef<HTMLCanvasElement>(null), city = use((s) => s.city), deeds = use((s) => s.deeds), me = use((s) => s.me)
  useEffect(() => {
    const c = ref.current?.getContext('2d'); if (!c || !city) return
    const S = 720, side = (q: 'x' | 'z') => [Math.min(...city.areas.map((a) => a[q] - a.r)), Math.max(...city.areas.map((a) => a[q] + a.r))], [x0, x1] = side('x'), [z0, z1] = side('z'), k = S / (Math.max(x1 - x0, z1 - z0) + 80), X = (x: number) => S / 2 + (x - (x0 + x1) / 2) * k, Y = (z: number) => S / 2 + (z - (z0 + z1) / 2) * k
    const poly = (p: [number, number][]) => { c.beginPath(); p.forEach(([x, z], i) => (i ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z)))) }
    c.fillStyle = '#10212e'; c.fillRect(0, 0, S, S); c.fillStyle = '#1f3d2e'; for (const p of city.parks) { poly(p); c.fill() }
    c.strokeStyle = '#4b5f6d'; for (const r of city.roads) { poly(r.pts); c.lineWidth = Math.max(1, r.w * k); c.stroke() }
    for (const b of city.buildings) if (b.central) { const d = deeds[b.id]; c.fillStyle = me?.buildings.includes(b.id) ? '#ffc93c' : d?.status === 'owned' ? '#5aa9ff' : d?.status === 'available' ? '#3ddc84' : '#7a8894'; poly(b.pts); c.fill() }
    c.font = '600 15px system-ui'; c.textAlign = 'center'; for (const l of city.landmarks) { c.fillStyle = '#fff'; c.beginPath(); c.arc(X(l.x), Y(l.z), 7, 0, 7); c.fill(); c.fillText(LANDMARK_NAMES[l.id], X(l.x), Y(l.z) - 12) }
    const p = live.player; c.save(); c.translate(X(p.x), Y(p.z)); c.rotate(-p.heading); c.fillStyle = '#ff5a4a'; c.beginPath(); c.moveTo(0, 13); c.lineTo(8, -8); c.lineTo(-8, -8); c.fill(); c.restore()
  }, [city, deeds, me])
  return <Frame title="Central district" wide><canvas ref={ref} width={720} height={720} aria-label="Map of the central district" /><p className="key"><i style={{ background: '#3ddc84' }} />For sale <i style={{ background: '#5aa9ff' }} />Owned <i style={{ background: '#ffc93c' }} />Yours <i style={{ background: '#ff5a4a' }} />You</p></Frame>
}

function Owner() {
  const me = use((s) => s.me), deeds = use((s) => s.deeds), [tick, setTick] = useState(0), { data, note } = useLoad(() => (me?.isAdmin ? api.adminOverview() : Promise.reject(new Error('City owner access only'))), [tick]), a = useAction()
  const [id, setId] = useState(use((s) => s.selected) ?? ''), [price, setPrice] = useState(''), d = deeds[id.trim()]
  if (!data) return <Frame title="Control room">{note}</Frame>
  const doors = <Doors />
  const Table = ({ t, head, rows }: { t: string; head: string[]; rows: ReactNode[][] }) => <details open={rows.length > 0}><summary>{t} ({rows.length})</summary><div className="scroll"><table><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div></details>
  const when = (t: string) => new Date(t).toLocaleString()
  return <Frame title="Control room" wide><p>{data.players} User{data.players === 1 ? '' : 's'} · {formatCredits(Number(data.credits_held))} held in wallets</p>{doors}<Services />
    <form className="row" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.adminSetBuilding(id.trim(), Number(price || d?.price_credits), (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'sale'); toast('Building updated'); setTick(tick + 1) }) }}><label>Building ID<input required value={id} onChange={(e) => setId(e.target.value)} /></label><label>Price in credits<input type="number" min={1} value={price} placeholder={d ? String(d.price_credits) : ''} onChange={(e) => setPrice(e.target.value)} /></label><button value="sale" disabled={a.busy || !d}>Put on sale</button><button value="hold" className="quiet" disabled={a.busy || !d}>Hold back</button></form>{a.error}
    <Table t="Buildings owned or held" head={['Building', 'Name', 'Owner', 'Status', 'Price']} rows={data.owned_buildings.map((b: any) => [b.id, b.name, b.owner, b.status, Number(b.price_credits).toLocaleString('en-US')])} />
    <Table t="Businesses" head={['Name', 'Owner', 'Category', 'Status', '']} rows={data.businesses.map((b: any) => [b.name, b.owner, b.category, b.suspended ? 'suspended' : b.listed ? 'listed' : 'draft', <button className="link" disabled={a.busy} onClick={() => a.run(async () => { await api.adminSuspend(b.id, !b.suspended); setTick(tick + 1) })}>{b.suspended ? 'Restore' : 'Suspend'}</button>])} />
    <Table t="Purchases" head={['When', 'User', 'Type', 'Item', 'Credits']} rows={data.purchases.map((p: any) => [when(p.created_at), p.player, KIND[p.kind], p.item_id, Number(p.credits).toLocaleString('en-US')])} />
    <Table t="Top-ups" head={['When', 'User', 'US$', 'Status', 'Mode']} rows={data.topups.map((p: any) => [when(p.created_at), p.player, p.usd, p.status, p.mode])} />
    <Table t="Wallet ledger" head={['When', 'User', 'Type', 'Reference', 'Credits']} rows={data.ledger.map((p: any) => [when(p.created_at), p.player, KIND[p.kind], p.reference, Number(p.amount).toLocaleString('en-US')])} /></Frame>
}

/** Opens or closes the city to the public. The server also waits for the countdown to finish. */
function Doors() {
  const [n, setN] = useState(0), { data, note } = useLoad(api.cityOpen, [n]), a = useAction()
  if (!data) return note
  const early = Date.now() < new Date(data.opens_at).getTime()
  return <div className="item"><div><b>{data.public_open ? (early ? 'Opens when the countdown ends' : 'Open to everyone') : 'Testers only'}</b><p className="dim">{data.public_open ? 'Anyone with an account can enter once the countdown is over.' : 'Only you and listed testers can enter.'}</p></div><button disabled={a.busy} onClick={() => a.run(async () => { await api.adminSetOpen(!data.public_open); setN(n + 1) })}>{data.public_open ? 'Close to the public' : 'Open to the public'}</button>{a.error}</div>
}

/** Shows which outside services still need a key, and creates the hosts' voices once ElevenLabs is connected. */
function Services() {
  const [n, setN] = useState(0), { data, note } = useLoad(api.adminServices, [n]), hosts = useLoad(api.listHosts, [n]), a = useAction()
  if (!data) return note
  const Row = ({ t, need, children }: { t: string; need: string[]; children?: ReactNode }) => <div className="item"><div><b>{t}</b><p className="dim">{need.length ? `Add to Edge Function secrets: ${need.join(', ')}` : 'Keys added'}</p></div>{children}</div>
  const ready = hosts.data?.filter((h) => h.voice_ready).length ?? 0, all = hosts.data?.length ?? 0
  return <details open><summary>City services</summary><Row t="Host chat" need={data.chat} /><Row t={`Host voices (${ready} of ${all} created)`} need={data.voice}><button disabled={a.busy || data.voice.length > 0} onClick={() => a.run(async () => { const r = await api.adminSetupVoices(); setN(n + 1); if (r.failed.length) throw new Error(`These voices failed: ${r.failed.join(', ')}`); toast(`${r.done.length} voices are ready`) })}>{a.busy ? 'Working…' : ready ? 'Update voices' : 'Create voices'}</button></Row><Row t="M-Pesa" need={data.mpesa} />{a.error}</details>
}

const Help = () => <Frame title="Controls"><table><tbody>{[['W A S D or arrows', 'Walk'], ['Shift', 'Run'], ['Space', 'Jump'], ['Drag the mouse', 'Look around'], ['Scroll', 'Zoom'], ['E', 'Go inside, use the lift, stairs or desk, or open the building next to you'], ['Q', 'Stairs down'], ['M', 'Map'], ['Esc', 'Close a window']].map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}</tbody></table></Frame>
const PANELS: Record<string, () => ReactNode> = { building: Building, directory: Directory, wallet: Wallet, travel: Travel, account: Account, map: CityMap, owner: Owner, help: Help, talk: Talk, lift: Lift }
export function Panels() { const p = use((s) => s.panel), sel = use((s) => s.selected), talk = use((s) => s.talk); if (!p) return null; const P = PANELS[p]; return <P key={p === 'building' ? sel : p === 'talk' ? talk : p} /> }
