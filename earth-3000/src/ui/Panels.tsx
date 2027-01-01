import { FIRM } from '../city/tower'
import { play } from '../lib/sound'
import { owed, setOwed, TOUR } from '../city/balloon'
import { createContext, type FormEvent, type ReactNode, useContext, useEffect, useRef, useState } from 'react'

import { CINEMA, CINEMA_HOST, FILMS, player } from '../city/cinema'
import { officeId } from '../city/interior'
import { canPay, creditsForUsd, deonCubFare, formatCredits, purse } from '../city/economy'
import { REASONS } from '../city/reasons'
import * as api from '../lib/api'
import { get, live, type Panel, type Pay, set, toast, use } from '../lib/store'
import { LANDMARK_NAMES } from '../scene/landmarks'
import { Talk, TalkButton } from './Talk'
import { Assistants, Hub, HUB } from './Account'
import { Adverts, Atir, Homes, Jasvo, Satellites, SubwayTickets } from './City'
import { MAP, MapView } from './MapView'
import Owner from './Owner'
import { BODIES, EXTRAS, HAIR, OUTFITS, toLook } from '../scene/character'

const open = (panel: Panel) => set({ panel })
const newKey = () => crypto.randomUUID()
const CATEGORIES = ['design', 'software', 'marketing', 'writing', 'video', 'business', 'education', 'other']

/** Inside the full-screen account, windows drop their own frame. */
export const Bare = createContext(false)
export function Frame(p: { title: string; children: ReactNode; wide?: boolean }) { return useContext(Bare) ? <><h3 className="sub">{p.title}</h3>{p.children}</> : <Window {...p} /> }
function Window({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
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
export const NeedAccount = ({ to }: { to: string }) => <p>You need a free account to {to}. <button className="link" onClick={() => open('account')}>Create one or sign in</button></p>

/** Opens the price window. Nothing is charged until the User says yes there. */
export const ask = (pay: Pay) => set({ pay })
/** Every paid thing in the city goes through here: the price, a yes, then what was deducted and what is left. */
function Checkout({ pay }: { pay: Pay }) {
  const me = use((s) => s.me), a = useAction(), [done, setDone] = useState<{ spent: number; left: number } | null>(null), close = () => set({ pay: null })
  if (!me) return <Window title="Confirm"><NeedAccount to="pay with Venus Coins" /></Window>
  if (done) return <Window title="Receipt"><p role="status"><b>{pay.what}</b></p><table><tbody><tr><td>Coins deducted</td><td className="num">{me.unlimited ? 'None, covered by the owner\'s pass' : formatCredits(done.spent)}</td></tr><tr><td>New balance</td><td className="num">{me.unlimited ? 'Unlimited' : formatCredits(done.left)}</td></tr></tbody></table><button autoFocus onClick={() => { const next = pay.then; close(); next?.() }}>{pay.next ?? 'Done'}</button></Window>
  const left = me.balance - pay.price, enough = canPay(me, pay.price)
  return <Window title="Confirm the price"><p><b>{pay.what}</b></p>{pay.note && <p className="dim">{pay.note}</p>}<table><tbody><tr><td>Price</td><td className="num"><b>{formatCredits(pay.price)}</b></td></tr><tr><td>Your balance</td><td className="num">{purse(me)}</td></tr>{!me.unlimited && enough && <tr><td>Balance after</td><td className="num">{formatCredits(left)}</td></tr>}</tbody></table>
    {!enough && <p>You need {formatCredits(-left)} more. <button className="link" onClick={() => open('wallet')}>Open your wallet</button></p>}{a.error}
    <div className="row"><button disabled={a.busy || !enough} onClick={() => a.run(async () => { const before = get().me!.balance; await pay.run(); const now = get().me!.balance; setDone({ spent: before - now, left: now }); play('coin') })}>{a.busy ? 'Paying…' : `Pay ${formatCredits(pay.price)}`}</button><button className="quiet" disabled={a.busy} onClick={close}>Cancel</button></div></Window>
}

/** Lets a User tell the city's team about something. Only the team sees it. */
export function Report({ kind, target, what }: { kind: api.ReportKind; target: string; what: string }) {
  const me = use((s) => s.me), [on, setOn] = useState(false), [why, setWhy] = useState(''), [more, setMore] = useState(''), a = useAction()
  if (!me) return null
  if (!on) return <p><button className="link" onClick={() => setOn(true)}>Report {what}</button></p>
  return <form className="sheet" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.sendReport(kind, target, why, more); setOn(false); setWhy(''); setMore(''); toast('Report sent. Thank you') }) }}><h3>Report {what}</h3>
    <label>What is wrong?<select required value={why} onChange={(e) => setWhy(e.target.value)}><option value="">Choose a reason</option>{REASONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label><label>Anything to add? You can leave this empty.<textarea rows={2} maxLength={500} value={more} onChange={(e) => setMore(e.target.value)} /></label>
    {why === 'child_safety' && <p>If someone is in danger now, tell an adult you trust or call the police. In Kenya, Childline is free on 116.</p>}<p className="dim">Only the city's team sees this. The other person is not told who sent it.</p>{a.error}<div className="row"><button disabled={a.busy}>Send report</button><button type="button" className="quiet" onClick={() => setOn(false)}>Cancel</button></div></form>
}

/** Venus Cinema. Nothing is loaded from YouTube until the visitor presses play. */
function Cinema() {
  const room = use((s) => s.room), inside = use((s) => s.inside), [on, setOn] = useState<string | null>(null), film = FILMS.find((f) => f.video === on)
  return <Frame title="Venus Cinema" wide>{film ? <><h3>{film.title}</h3><div className="film"><iframe src={player(film.video)} title={film.title} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /></div><p className="row"><button className="quiet" onClick={() => setOn(null)}>Back to the films</button><a href={`https://www.youtube.com/watch?v=${film.video}`} target="_blank" rel="noopener noreferrer">Not playing? Open it on YouTube</a></p></>
    : <><p>Free, and suitable for all ages.</p>{[...FILMS].sort((p, q) => +(q.screen === room) - +(p.screen === room)).map((f) => <div className="item" key={f.video}><div><b>{f.title}</b><p className="dim">{f.screen} · {f.by}. {f.about}</p></div><button onClick={() => setOn(f.video)}>Play</button></div>)}
      <p className="dim">Films play from the makers' own YouTube channel. YouTube receives your visit once you press play.</p>{!inside && <GoInside id={CINEMA} />}<TalkButton id={CINEMA_HOST} /></>}</Frame>
}

function Building() {
  const id = use((s) => s.selected)!, deed = use((s) => s.deeds[id]), me = use((s) => s.me), a = useAction()
  const mine = !!me?.buildings.includes(id), [name, setName] = useState(deed?.display_name ?? ''), [ent, setEnt] = useState(deed?.enterprise_id ?? ''), key = useRef(newKey())
  if (id === CINEMA) return <Cinema />
  if (LANDMARK_NAMES[id]) return <Frame title={LANDMARK_NAMES[id]}><GoInside id={id} /><p>{({ 'artir-networks': 'Connect, Browse, Enjoy. The data center of Venus City, 680 m high. Go in to buy data, minutes and SMS with M-Pesa.', 'venus-tower': 'VenusHQ, the 450 m headquarters of Venuswork.co.ke, where clients hire freelancers and digital services.', 'tech-house': 'A home for makers, classes and events.', 'pruden-industries': 'Builds and runs the ten Pruden satellites that connect Earth 3000. The dish outside is their ground station.', 'deon-industries': 'Headquarters of Deon Industries, 340 m across and 280 m tall, and the mobility hub for every Deon Cub.', 'teravex-labs': 'The AI research center of Venus City, 340 m across with twin 280 m towers. Home of Jasvo AI, its first AI release.', 'kito-exchange': 'Where you see your coins and the buildings that are for sale.' } as any)[id]}</p>{id === 'venus-tower' && <div className="sheet"><h3>{FIRM.name}</h3><p>{FIRM.line}. Their offices are in this tower.</p><ul>{FIRM.services.map((s) => <li key={s}>{s}</li>)}</ul><p><a href={FIRM.site} target="_blank" rel="noopener noreferrer">See packages and prices on venuswork.co.ke</a></p></div>}{LANDMARK_WORK[id] && <p><button className="quiet" onClick={() => open(LANDMARK_WORK[id][0])}>{LANDMARK_WORK[id][1]}</button></p>}<p className="dim">City landmark. Not for sale.</p><TalkButton id={id} /></Frame>
  if (!deed && !me) return <Frame title="Building"><GoInside id={id} /><NeedAccount to="see who owns this building or buy it" /></Frame>
  if (!deed) return <Frame title="Building"><p>This building is outside the first district and is not for sale yet.</p></Frame>
  const attached = me?.enterprises.find((e) => e.id === deed.enterprise_id)
  return <Frame title={deed.display_name ?? 'Unnamed building'}>
    <p className="dim">ID {id}</p><GoInside id={id} />
    {deed.status === 'available' && <>
      <p><span className="tag green">For sale</span> <b>{formatCredits(deed.price_credits)}</b></p>
      {!me ? <NeedAccount to="buy this building" /> : <form onSubmit={(e) => { e.preventDefault(); ask({ what: name.trim() && !ent ? `Building, named ${name.trim()}` : 'This building', note: 'The building is yours to name, use and rent out. There are no refunds.', price: deed.price_credits, run: () => api.buyBuilding(deed, key.current, name.trim() || null, ent || null), next: 'See your building' }) }}>
        {me.enterprises.length > 0 && <label>Use for<select value={ent} onChange={(e) => setEnt(e.target.value)}><option value="">No business, just a name</option>{me.enterprises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>}
        {!ent && <label>Name on the sign<input value={name} maxLength={60} minLength={2} onChange={(e) => setName(e.target.value)} placeholder="You can add this later" /></label>}
        <p className="dim">Your balance: {purse(me)}</p>
        <button disabled={a.busy || deed.locked || !canPay(me, deed.price_credits)}>{deed.locked ? 'Locked by the city' : !canPay(me, deed.price_credits) ? 'Not enough coins' : `Buy for ${formatCredits(deed.price_credits)}`}</button></form>}
    </>}
    {deed.status === 'reserved' && <p><span className="tag">Reserved</span> Not for sale.</p>}
    {deed.status === 'owned' && !mine && <p><span className="tag blue">Owned</span></p>}
    {mine && <><p><span className="tag gold">Yours</span></p>
      <form onSubmit={(e) => { e.preventDefault(); a.run(async () => { const n = await api.renameBuilding(id, name); toast(n > 1 ? `Renamed on ${n} buildings and assets` : 'Sign updated') }) }}>
        <label>Name on the sign<input required value={name} maxLength={60} minLength={2} onChange={(e) => setName(e.target.value)} /></label>
        {attached && <p className="dim">This sign belongs to {attached.name}. Renaming it changes every building and asset of that business.</p>}<button disabled={a.busy}>Save name</button></form>
      <label>Business in this building<select value={deed.enterprise_id ?? ''} disabled={a.busy} onChange={(e) => a.run(async () => { await api.attachBuilding(id, e.target.value || null); toast('Building updated') })}><option value="">None</option>{me!.enterprises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label><Rents id={id} /></>}
    {a.error}{deed.status === 'owned' && !mine && deed.display_name && <Report kind="building" target={id} what="this building" />}
  </Frame>
}

/** Way in, from the panel of the building you are next to. */
function GoInside({ id }: { id: string }) { const near = use((s) => s.near === id || s.door === id); return near ? <p><button onClick={() => live.enter(id)}>Go inside</button></p> : null }
/** The lift: every floor of the building you are in. */
function Lift() {
  const q = use((s) => s.inside); if (!q) return null
  return <Frame title={`${q.name}, lift`}><p className="dim">Choose a floor. The doors close and the lift takes you there.</p><div className="floors">{q.floors.map((f, i) => ({ ...f, i })).reverse().map((f) => <button key={f.i} disabled={f.i === q.at} onClick={() => live.lift(f.i)}><b>{f.label}</b>{f.name}{f.i === q.at && ', you are here'}</button>)}</div></Frame>
}

/** One office: rent it, add more days, or see why it cannot be rented. */
function Office() {
  const inside = use((s) => s.inside), room = use((s) => s.room), board = use((s) => s.board), me = use((s) => s.me), key = useRef(newKey()), id = officeId(room)
  const mine = board?.offices.find((o) => o.office === id && o.mine), [name, setName] = useState(mine?.name ?? '')
  if (!inside || !id) return null
  const taken = board?.offices.find((o) => o.office === id && !o.mine), until = (t: string) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  return <Frame title={`Office ${id}`}><p className="dim">{inside.name}, floor {id.split('-')[0]}</p>
    {!me ? <NeedAccount to="rent an office" /> : !board ? <p>Offices here are not open for rent yet.</p> : taken ? <p><span className="tag blue">Rented</span> <b>{taken.name}</b> has this office until {until(taken.ends_at)}.</p>
      : board.mine ? <><p><span className="tag gold">Your building</span> This office is free.</p><p><button onClick={() => set({ panel: 'building', selected: inside.id })}>Set the rent</button></p></>
      : !board.owned ? <><p>Nobody owns this building yet. Once someone buys it, they can rent out its offices.</p><p><button onClick={() => set({ panel: 'building', selected: inside.id })}>See the building</button></p></>
      : !board.letting && !mine ? <p>The owner is not renting out offices here right now.</p>
      : <form onSubmit={(e) => { e.preventDefault(); ask({ what: `Office ${id} for 30 days, as ${name.trim()}`, note: 'The rent goes to the owner of the building. There are no refunds.', price: board.rent, run: () => api.rentOffice(inside.id, id, board.rent, name.trim(), key.current), then: () => open(null) }) }}>
        <p>{mine ? <><span className="tag gold">Yours</span> until {until(mine.ends_at)}</> : <span className="tag green">To let</span>} <b>{formatCredits(board.rent)}</b> for 30 days</p>
        <label>Name on the door<input required value={name} minLength={2} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Your business or team" /></label>
        <p className="dim">The rent goes to the owner of the building. It does not renew by itself, and there are no refunds. Your balance: {purse(me)}</p>
        <button disabled={!board.letting || !canPay(me, board.rent)}>{!canPay(me, board.rent) ? 'Not enough coins' : mine ? 'Add 30 days' : 'Rent this office'}</button></form>}
    {taken && <Report kind="office" target={`${inside.id}/${id}`} what="this office" />}
  </Frame>
}
/** For the building's owner: the rent, and who is in. */
function Rents({ id }: { id: string }) {
  const { data, note } = useLoad(() => api.officeBoard(id), [id]), a = useAction(), [rent, setRent] = useState<number | null>(null), [letting, setLetting] = useState<boolean | null>(null)
  if (!data) return <><h3>Offices for rent</h3>{note}</>
  const r = rent ?? data.rent, on = letting ?? data.letting
  return <><h3>Offices for rent</h3><form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.setOfficeRent(id, r, on); toast(on ? `Offices are to let at ${formatCredits(r)}` : 'Your offices are no longer to let'); live.readBoard(id) }) }}>
    <label className="tick"><input type="checkbox" checked={on} onChange={(e) => setLetting(e.target.checked)} /> Rent out free offices</label><label>Rent for 30 days, 10 to 1,000 coins<input type="number" required min={10} max={1000} step={1} value={r} onChange={(e) => setRent(Number(e.target.value))} /></label><button disabled={a.busy}>Save rent</button>{a.error}</form>
    {data.offices.length ? <table><thead><tr><th>Office</th><th>Tenant</th><th>Until</th></tr></thead><tbody>{data.offices.map((o) => <tr key={o.office}><td>{o.office}</td><td>{o.name}</td><td>{new Date(o.ends_at).toLocaleDateString('en-GB')}</td></tr>)}</tbody></table> : <p className="dim">No tenants yet.</p>}</>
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
      <label className="check"><input type="checkbox" checked={pick.includes(b.id)} disabled={!pick.includes(b.id) && pick.length >= 3} onChange={() => setPick(pick.includes(b.id) ? pick.filter((i) => i !== b.id) : [...pick, b.id])} />Compare</label>{b.website && <a href={b.website} target="_blank" rel="noopener noreferrer nofollow">Website</a>}<Report kind="business" target={b.id} what="this business" /></li>)}</ul>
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

export const KIND: Record<string, string> = { topup: 'M-Pesa top-up', building: 'Building', service: 'City service', travel: 'Deon Cub ride', refund: 'Refund', grant: 'Given by the city', rent: 'Office rent', rent_income: 'Rent received', subway: 'Subway ticket', ai_chat: 'AI chat' }
/** What each landmark does, for its window in the street. */
const LANDMARK_WORK: Record<string, [NonNullable<Panel>, string]> = { 'venus-tower': ['directory', 'Find a freelancer'], 'tech-house': ['directory', 'Find a team'], 'deon-industries': ['travel', 'Take a Deon Cub'], 'teravex-labs': ['jasvo', 'Meet Jasvo AI'], 'pruden-industries': ['satellites', 'See the satellites'], 'kito-exchange': ['homes', 'Buildings for sale'], 'artir-networks': ['atir', 'Buy data, minutes or SMS'] }
export function Wallet() {
  const me = use((s) => s.me)
  const pay = useLoad(api.paymentsOpen), sums = useLoad(() => (me ? api.myWallet() : Promise.resolve(null)), [me?.balance, me?.userId]), services = useLoad(api.listServices)
  if (!me) return <Frame title="City wallet"><NeedAccount to="use the city wallet" /></Frame>
  const Sum = ({ t, n }: { t: string; n: number }) => <div><dt>{t}</dt><dd>{Number(n).toLocaleString('en-US')}</dd></div>
  return <Frame title="City wallet">{me.unlimited ? <div className="card golden"><small>Venus City · Owner</small><b>Unlimited</b><span>{me.displayName}</span></div> : <div className="card"><small>Venus Coins</small><b>{Math.round(me.balance).toLocaleString('en-US')}</b><span>{me.displayName}</span></div>}
    {me.unlimited && <p className="dim">Everything in the city is covered. Purchases are recorded at full price, and no coins are taken.</p>}
    {!me.unlimited && <WelcomeCoins />}
    {sums.data && <dl className="sums"><Sum t="Topped up" n={sums.data.topped_up} /><Sum t="Given by the city" n={sums.data.granted} />{!!sums.data.rent_income && <Sum t="Rent received" n={sums.data.rent_income} />}<Sum t="Spent" n={sums.data.spent} /></dl>}
    {!me.unlimited && <><h3>Top up with M-Pesa</h3>{pay.note}{pay.data && (pay.data.payments_enabled && pay.data.provider === 'mpesa' ? <Mpesa test={pay.data.payment_mode === 'test'} /> : <p>Top-ups are not open yet.</p>)}<p className="dim">$1 = 1,000 Venus Coins. Coins are spent in the city and can't be transferred or cashed out.</p></>}
    <h3>City services</h3>{services.note}{services.data?.map((s) => <Service key={s.id} s={s} />)}
    <p><button className="link" onClick={() => open('transactions')}>See all transactions</button></p></Frame>
}
/** New players claim 20,000 coins only after Venus Work confirms their phone. The city never stores the SMS code. */
function WelcomeCoins() {
  const welcome = useLoad(api.myWelcome), phone = useLoad(api.phoneStatus, [welcome.data?.claimed])
  const [number, setNumber] = useState(''), [code, setCode] = useState(''), [sentTo, setSentTo] = useState(''), [note, setNote] = useState(''), a = useAction()
  if (welcome.note || !welcome.data || welcome.data.claimed || welcome.data.owner) return welcome.note
  const claim = async () => {
    const r = await api.claimWelcome()
    setNote(r.status === 'granted' ? '20,000 Venus Coins are in your wallet.' : r.status === 'phone_used' ? 'This phone number has already claimed the welcome coins.' : r.status === 'already' ? 'These welcome coins were already claimed.' : '')
    welcome.setData(await api.myWelcome())
  }
  if (!api.phoneReady()) return <p>Verify your phone in Venus Work Settings to claim 20,000 Venus Coins. <a href="/workspace/settings">Open Settings</a></p>
  if (phone.data?.confirmed) return <><p>Your phone is verified. Claim 20,000 Venus Coins once for this number.</p>{note && <p role="status">{note}</p>}{a.error}<button disabled={a.busy} onClick={() => a.run(claim)}>Claim 20,000 coins</button></>
  return <form onSubmit={(e) => { e.preventDefault(); a.run(async () => {
    if (!sentTo) { setSentTo(await api.startPhoneVerify(number)); setNote('We sent a code to that phone.'); return }
    await api.confirmPhone(sentTo, code); phone.setData({ confirmed: true }); await claim()
  }) }}>
    <p><b>Verify your phone to claim 20,000 Venus Coins.</b> Each Kenyan mobile number can claim the gift once.</p>
    {!sentTo ? <label>Kenyan mobile number<input type="tel" required autoComplete="tel" placeholder="0712 345 678" value={number} onChange={(e) => setNumber(e.target.value)} /></label>
      : <label>Verification code<input inputMode="numeric" required autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></label>}
    {note && <p role="status">{note}</p>}{a.error}<button disabled={a.busy}>{sentTo ? 'Verify and claim coins' : 'Send verification code'}</button>
  </form>
}
/** Sends an M-Pesa prompt to the User's phone, then waits for the server to confirm the payment. */
function Mpesa({ test }: { test: boolean }) {
  const [usd, setUsd] = useState(5), [phone, setPhone] = useState(''), [wait, setWait] = useState<{ ref: string; kes: number } | null>(null), [note, setNote] = useState(''), a = useAction()
  useEffect(() => {
    if (!wait) return; let off = false, id = 0; const end = Date.now() + 150_000
    const look = async () => {
      const st = await api.topupStatus(wait.ref).catch(() => 'pending' as const); if (off) return
      if (st === 'pending' && Date.now() < end) { id = window.setTimeout(look, 3000); return }
      setWait(null); setNote({ paid: 'Payment received. Your coins are in your wallet.', failed: 'The payment was cancelled or did not go through. No coins were added.', review: 'We received a payment that needs checking. The city owner will look at it.', pending: 'M-Pesa has not confirmed yet. If you paid, your coins will appear here soon.' }[st])
      if (st === 'paid') api.loadMe().catch(() => {})
    }
    id = window.setTimeout(look, 4000); return () => { off = true; clearTimeout(id) }
  }, [wait])
  if (wait) return <p role="status">Check your phone and enter your M-Pesa PIN there to pay KSh {wait.kes.toLocaleString('en-US')}. Waiting for confirmation…</p>
  return <form onSubmit={(e) => { e.preventDefault(); setNote(''); a.run(async () => { const r = await api.startMpesa(usd, phone); setWait({ ref: r.reference, kes: r.amount_kes }) }) }}>{test && <p className="tag">Test mode: no real money is taken</p>}
    <div className="row"><label>Amount (US$)<input type="number" required min={1} max={500} step={1} value={usd} onChange={(e) => setUsd(Number(e.target.value))} /></label><label>M-Pesa number<input type="tel" required autoComplete="tel" placeholder="0712 345 678" value={phone} onChange={(e) => setPhone(e.target.value)} /></label></div>
    <p className="dim">You pay in Kenyan shillings at today's rate. Your phone shows the exact amount before you enter your PIN. If you are under 18, ask the adult who pays first.</p>{note && <p role="status">{note}</p>}{a.error}<button disabled={a.busy}>Get {Number.isInteger(usd) && usd > 0 && usd <= 500 ? formatCredits(creditsForUsd(usd)) : 'coins'}</button></form>
}
/** What happens once a service is paid for. */
const START: Record<string, () => void> = { [TOUR]: () => live.startTour(), 'sky-deck': () => { open(null); live.enter('venus-tower'); const at = get().inside?.floors.findIndex((f) => f.name === 'Sky deck') ?? -1; if (at > 0) live.floor(at) } }
function Service({ s }: { s: { id: string; name: string; description: string; price_credits: number } }) {
  const me = use((q) => q.me), go = START[s.id] ?? (() => open(null)), paid = s.id === TOUR && !!me && owed(me.userId)
  return <div className="item"><div><b>{s.name}</b><p className="dim">{paid ? 'Paid. Your balloon is ready.' : s.description}</p></div>{paid ? <button onClick={go}>Start your tour</button> : <button onClick={() => { const key = newKey(); ask({ what: s.name, note: s.description, price: s.price_credits, run: async () => { await api.buyService(s.id, s.price_credits, key); if (s.id === TOUR && me) setOwed(me.userId, true) }, next: 'Start', then: go }) }}>{formatCredits(s.price_credits)}</button>}</div>
}
/** The balloon's pad beside Venus Tower. */
function SkyTour() {
  const me = use((s) => s.me), { data, note } = useLoad(() => (me ? api.listServices() : Promise.resolve([])), [me?.userId]), tour = data?.find((s) => s.id === TOUR)
  return <Frame title="Sky tours"><p>Float over Venus City in a hot air balloon, past the cinema, Tech House, Pruden Industries, ATIR Network, Deon Industries and Teravex Labs, and back to Venus Tower. It takes about seven minutes. You can hover, zoom in on the streets, or land at any time.</p>{!me ? <NeedAccount to="take a sky tour" /> : note ?? (tour ? <Service s={tour} /> : <p>Sky tours are closed today.</p>)}</Frame>
}

function Travel() {
  const me = use((s) => s.me), { data, note } = useLoad(api.listStops), t = useLoad(api.transport)
  if (!me) return <Frame title="Deon Cubs"><NeedAccount to="ride" /></Frame>
  if (t.data && !t.data.cabs_open) return <Frame title="Deon Cubs"><p>Deon Cubs are not running right now. The subway and walking are still open.</p></Frame>
  if (!t.data) return <Frame title="Deon Cubs">{t.note}</Frame>
  const { cab_base, cab_per_100m } = t.data
  if (!data?.length) return <Frame title="Deon Cubs">{note ?? <p>No stops are open right now.</p>}</Frame>
  const here = [...data].sort((p, q) => Math.hypot(p.x - live.player.x, p.z - live.player.z) - Math.hypot(q.x - live.player.x, q.z - live.player.z))[0], away = Math.hypot(here.x - live.player.x, here.z - live.player.z)
  return <Frame title="Deon Cubs"><p>Self-driving electric taxis for two, by Deon Industries. Your nearest stop is <b>{here.name}</b>, {Math.round(away)} m away.</p>
    {data.filter((s) => s.id !== here.id).map((s) => { const fare = deonCubFare(here, s, cab_base, cab_per_100m); return <div className="item" key={s.id}><b>{s.name}</b><button onClick={() => { const key = newKey(); ask({ what: `Deon Cub to ${s.name}`, note: `From ${here.name}`, price: fare, run: () => api.ride(here.id, s.id, key, fare), next: 'Get in', then: () => live.startRide(here, s) }) }}>{formatCredits(fare)}</button></div> })}
    <p><button className="quiet" onClick={() => open('sky')}>Hot air balloon sky tours</button></p><p className="dim">Your balance: {purse(me)}. Walking is always free.</p><TalkButton id="deon-industries" /></Frame>
}

function Account() {
  return <SignIn />
}
/** On the site everyone arrives signed in from Venus Work. This form is only for the local preview. */
function SignIn() {
  const a = useAction()
  if (import.meta.env.VITE_LOCAL_PREVIEW !== '1') return <Frame title="Join Venus City">{api.note.signIn && <p role="alert">{api.note.signIn}</p>}<p><b>Verify your phone to claim 20,000 free Venus Coins.</b> One free Venus Work account gives you a city profile, a wallet, rides and your own buildings. Each phone number can claim the gift once.</p><p><a className="button" href="/signup?next=%2Fvenus-city%2Fworld">Create a free account</a></p><p>Already have a Venus Work account? <a href="/login?next=%2Fvenus-city%2Fworld">Sign in</a></p><p className="dim">If you sign up with email, open the link we send you, then come back here and sign in. After that, verify your phone in the wallet or in Venus Work Settings.</p></Frame>
  return <Frame title="Sign in"><p className="dim">Local preview only. On venuswork.co.ke you sign in with your Venus Work account.</p><form onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const d = new FormData(e.currentTarget); a.run(async () => { await api.signIn(String(d.get('email')), String(d.get('password'))); toast('Welcome back'); open(null) }) }}><label>Email<input name="email" type="email" required autoComplete="email" /></label><label>Password<input name="password" type="password" required autoComplete="current-password" /></label>{a.error}<button disabled={a.busy}>Sign in</button></form></Frame>
}
function Character() {
  const me = use((s) => s.me), [look, setLook] = useState(toLook(me?.appearance)), a = useAction()
  if (!me) return <Frame title="Your character"><NeedAccount to="change your character" /></Frame>
  const colour = (k: 'skin' | 'hair' | 'top' | 'bottom' | 'shoes', t: string) => <label className="colour">{t}<input type="color" value={look[k]} onChange={(e) => setLook({ ...look, [k]: e.target.value })} /></label>
  const pick = (k: 'body' | 'outfit' | 'hairStyle' | 'accessory', t: string, all: readonly string[]) => <label>{t}<select value={look[k]} onChange={(e) => setLook(k === 'body' ? { ...look, body: e.target.value as any, hairStyle: e.target.value === 'male' ? 'fade' : 'braids' } : { ...look, [k]: e.target.value } as any)}>{all.map((v) => <option key={v}>{v}</option>)}</select></label>
  return <Frame title="Your character"><form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.saveLook(look); toast('Character saved') }) }}>
    <div className="row">{pick('body', 'Venus Citizen', BODIES)}{pick('outfit', 'Clothes', OUTFITS)}</div>
    <div className="swatches">{colour('skin', 'Skin')}{colour('hair', 'Hair')}{look.outfit !== 'uniform' && <>{colour('top', 'Top')}{colour('bottom', 'Trousers')}{colour('shoes', 'Shoes')}</>}</div>
    <div className="row">{pick('hairStyle', 'Hair style', HAIR)}{pick('accessory', 'Accessory', EXTRAS)}</div>
    {a.error}<button disabled={a.busy}>Save character</button></form></Frame>
}

function CityMap() {
  const me = use((s) => s.me)
  return <Frame title="Central district" wide><MapView mine={me?.buildings} /><p className="key"><i style={{ background: MAP.sale }} />For sale <i style={{ background: MAP.owned }} />Owned <i style={{ background: MAP.mine }} />Yours <i style={{ background: '#e5484d' }} />You</p></Frame>
}

const Help = () => <Frame title="Controls"><table><tbody>{[['W A S D or arrows', 'Walk'], ['Shift', 'Run'], ['Space', 'Jump'], ['Drag the mouse', 'Look around'], ['Scroll', 'Zoom'], ['V', 'Change the camera: back, eye, front or top view'], ['E', 'Go inside, call the lift, use the stairs or desk, rent an office, take a Cub at a stage, go down to the subway, or open the building next to you'], ['Q', 'Stairs down'], ['M', 'Map'], ['N', 'City sounds on or off'], ['Esc', 'Close a window'], ['The hand', 'Drag it to walk, tap it to use what is next to you'], ['On a phone', 'Drag to look, two fingers zoom'], ['PlayStation controller', 'Left stick walks, right stick looks, R2 runs, Cross jumps, Square uses things, Triangle changes the camera, L1 and R1 zoom, Options opens the map, Circle closes']].map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}</tbody></table><p>Is something missing? <button className="link" onClick={() => open('requests')}>Request an upgrade</button></p></Frame>
const PANELS: Record<string, () => ReactNode> = { building: Building, directory: Directory, wallet: Account, travel: Travel, account: Account, map: CityMap, owner: Owner, help: Help, talk: Talk, lift: Lift, office: Office, character: Character, mine: Account, firms: Directory, assistants: Assistants, transactions: Account, settings: Account, card: Account, requests: Account, cinema: Cinema, subway: SubwayTickets, atir: Atir, jasvo: Jasvo, satellites: Satellites, homes: Homes, adverts: Adverts, sky: SkyTour }
export function Panels() { const p = use((s) => s.panel), sel = use((s) => s.selected), talk = use((s) => s.talk), pay = use((s) => s.pay), me = use((s) => s.me); if (!p) return null; if (pay) return <Checkout pay={pay} />; if (me && HUB.includes(p)) return <Hub tab={p} />; const P = PANELS[p]; return <P key={p === 'building' ? sel : p === 'talk' ? talk : p} /> }
