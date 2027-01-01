import { type ReactNode, useRef, useState } from 'react'
import { formatCredits } from '../city/economy'
import { REASONS } from '../city/reasons'
import * as api from '../lib/api'
import { set, toast, use } from '../lib/store'
import { LANDMARK_NAMES } from '../scene/landmarks'
import { MAP, MapView, type Pick } from './MapView'
import { Ads, AtirDesk, Hosts, RecordJob, Transport, Wishes } from './OwnerMore'
import { Frame, KIND, useAction, useLoad } from './Panels'

const TABS = ['City', 'Users', 'Map', 'Offices', 'Prices', 'Transport', 'ATIR', 'Adverts', 'AI hosts', 'Money', 'Businesses', 'Requests', 'Reports', 'History'] as const
/** The owner's control room. Every action here is checked again by the database and written to its log. */
export default function Owner() {
  const me = use((s) => s.me), [tab, setTab] = useState<(typeof TABS)[number]>('City')
  if (!me?.isAdmin) return <Frame title="Control room"><p>City owner access only.</p></Frame>
  const T = { City, Users, Map: Land, Offices, Prices, Transport, ATIR: AtirDesk, Adverts: Ads, 'AI hosts': Hosts, Money, Businesses, Requests: Wishes, Reports, History }[tab]
  return <Frame title="Control room" wide><div className="tabs" role="tablist">{TABS.map((t) => <button key={t} role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}</div><T /></Frame>
}
export const when = (t: string) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const Table = ({ t, head, rows }: { t: string; head: string[]; rows: ReactNode[][] }) => <><h3>{t}</h3>{rows.length ? <div className="scroll"><table><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div> : <p className="dim">Nothing yet.</p>}</>
const n = (v: unknown) => Number(v).toLocaleString('en-US')

function City() {
  const { data, note } = useLoad(api.adminOverview), today = useLoad(api.adminToday), t = today.data, S = ({ t, v }: { t: string; v: ReactNode }) => <div><dt>{t}</dt><dd>{v}</dd></div>
  return <>{note}{data && <dl className="sums"><S t="Users" v={data.players} /><S t="Coins held" v={n(data.credits_held)} /><S t="Buildings owned" v={data.owned_buildings.filter((b: any) => b.status === 'owned').length} /><S t="Businesses" v={data.businesses.length} /></dl>}
    <h3>Today and this week</h3>{today.note}{t && <><dl className="sums"><S t="New Users today" v={n(t.new_today)} /><S t="New Users in 7 days" v={n(t.new_week)} /><S t="Cub rides today" v={n(t.rides_today)} /><S t="Offices rented" v={n(t.offices_let)} /><S t="Locked accounts" v={n(t.locked)} /><S t="Payments to check" v={n(t.review_topups)} /></dl><p className="dim">Coins spent in 7 days: {Object.entries(t.spent_week).map(([k, v]) => `${KIND[k]} ${n(v)}`).join(', ') || 'none yet'}</p></>}
    <Notice /><Doors /><Services /></>
}
/** One message for everyone in the city. */
function Notice() {
  const now = use((s) => s.notice), [text, setText] = useState<string | null>(null), a = useAction(), v = text ?? now
  return <form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.adminSetNotice(v); setText(null); toast(v.trim() ? 'Everyone in the city can see your message' : 'Message removed') }) }}><h3>Message to everyone</h3><label>Shown at the top of the city. Leave it empty to remove it.<input value={v} maxLength={200} onChange={(e) => setText(e.target.value)} /></label><button disabled={a.busy || v === now}>{v.trim() || !now ? 'Show message' : 'Remove message'}</button>{a.error}</form>
}
function Offices() {
  const [tick, setTick] = useState(0), { data, note } = useLoad(api.adminOffices, [tick]), [pick, setPick] = useState(''), [why, setWhy] = useState(''), a = useAction(), o = data?.find((q) => q.building_id + q.office === pick)
  return <><p className="dim">Building owners set their own rents. End a let only when a name or its use breaks the rules. No coins move when you do.</p>{note}
    {o && <form className="sheet" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.adminEndLet(o.building_id, o.office, why); setPick(''); setWhy(''); setTick(tick + 1); toast('Let ended') }) }}><h3>End the let of {o.name}, office {o.office}</h3><label>Reason, kept in your history<input required minLength={3} maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} /></label><div className="row"><button className="danger" disabled={a.busy}>End let</button><button type="button" className="quiet" onClick={() => setPick('')}>Keep it</button></div></form>}{a.error}
    {data && <Table t="Offices rented now" head={['Building', 'Office', 'Name on the door', 'Tenant', 'Building owner', 'Rent', 'Until', '']} rows={data.map((q) => [q.building ?? q.building_id, q.office, q.name, q.tenant, q.owner ?? '', n(q.rent_credits), when(q.ends_at), <button className="link" onClick={() => setPick(q.building_id + q.office)}>End</button>])} />}</>
}
function Users() {
  const [find, setFind] = useState(''), [ask, setAsk] = useState(''), [tick, setTick] = useState(0), { data, note } = useLoad(() => api.adminUsers(ask), [ask, tick]), [who, setWho] = useState<api.Person | null>(null)
  if (who) return <One p={who} done={() => { setWho(null); setTick(tick + 1) }} />
  return <><form className="row" onSubmit={(e) => { e.preventDefault(); setAsk(find) }}><input aria-label="Find a User" placeholder="Name or email" value={find} onChange={(e) => setFind(e.target.value)} /><button>Find</button></form>{note}
    {data?.map((p) => <div className="item" key={p.id}><div><b>{p.display_name}</b> {p.unlimited && <span className="tag gold">Owner</span>}{p.lock_reason && <span className="tag red">Locked</span>}<p className="dim">{p.email} · {p.unlimited ? 'Unlimited' : formatCredits(Number(p.balance))} · {p.buildings} building{Number(p.buildings) === 1 ? '' : 's'}</p></div>{!p.unlimited && <button onClick={() => setWho(p)}>Manage</button>}</div>)}{data && !data.length && <p>No User matches that search.</p>}</>
}
function One({ p, done }: { p: api.Person; done: () => void }) {
  const [amount, setAmount] = useState(1000), [why, setWhy] = useState(''), [lock, setLock] = useState(''), key = useRef(crypto.randomUUID()), a = useAction(), more = useLoad(() => api.adminUserDetail(p.id), [p.id]), d = more.data
  return <><p><button className="link" onClick={done}>All Users</button></p><h3>{p.display_name}</h3><p className="dim">{p.email} · joined {when(p.created_at)} · {formatCredits(Number(p.balance))}</p>
    <form onSubmit={(e) => { e.preventDefault(); a.run(async () => { const left = await api.adminGrant(p.id, amount, why, key.current); toast(`${p.display_name} now has ${formatCredits(left)}`); done() }) }}><h3>Give coins</h3><div className="row"><label>Coins<input type="number" required min={1} max={10000000} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></label><label>Reason<input required minLength={3} maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} /></label></div><button disabled={a.busy}>Give coins</button></form><RecordJob user={p.id} name={p.display_name} />
    {p.lock_reason ? <><h3>Account locked</h3><p>{p.lock_reason}</p><button disabled={a.busy} onClick={() => a.run(async () => { await api.adminLockAccount(p.id, false); toast('Account activated'); done() })}>Activate account</button></>
      : <form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.adminLockAccount(p.id, true, lock); toast('Account locked'); done() }) }}><h3>Lock account</h3><label>Reason, shown to the User<input required minLength={3} maxLength={200} value={lock} onChange={(e) => setLock(e.target.value)} /></label><button className="danger" disabled={a.busy}>Lock account</button></form>}{a.error}
    {more.note}{d && <><h3>Owns</h3>{d.buildings.length + d.businesses.length + d.offices.length === 0 && <p className="dim">No buildings, businesses or offices.</p>}
      {d.buildings.map((b) => <div className="item" key={b.id}><div><b>{b.name ?? 'Unnamed building'}</b><p className="dim">{b.id}</p></div><button className="quiet" onClick={() => set({ panel: 'building', selected: b.id })}>Open</button></div>)}
      {d.businesses.map((b) => <div className="item" key={b.id}><div><b>{b.name}</b><p className="dim">Business{b.suspended ? ' · suspended' : ''}</p></div></div>)}{d.offices.map((o) => <div className="item" key={o.building + o.office}><div><b>{o.name}</b><p className="dim">Office {o.office} in {o.building}, until {when(o.ends_at)}</p></div></div>)}
      <Table t="Last 30 wallet entries" head={['When', 'Type', 'Reference', 'Coins']} rows={d.ledger.map((l) => [when(l.created_at), KIND[l.kind] ?? l.kind, l.note ?? l.reference, n(l.amount)])} /></>}</>
}
function Land() {
  const [pick, setPick] = useState<Pick>({}), [tick, setTick] = useState(0), deeds = use((s) => s.deeds), closed = use((s) => s.closed), shut = use((s) => s.shut), mine = use((s) => s.me?.buildings), owners = useLoad(api.adminOwners, [tick]), a = useAction(), [price, setPrice] = useState('')
  const id = pick.building, d = id ? deeds[id] : undefined, mark = id && !d ? LANDMARK_NAMES[id] : undefined, locked = !!id && (mark ? shut.includes(id) : !!d?.locked), off = !!pick.road && closed.includes(pick.road), act = (f: () => Promise<unknown>, t: string) => a.run(async () => { await f(); setTick(tick + 1); toast(t) })
  return <><p className="dim">Choose a building or a road on the map.</p><MapView mine={mine} chosen={pick} onPick={(p) => { setPick(p); setPrice('') }} /><p className="key"><i style={{ background: MAP.sale }} />For sale <i style={{ background: MAP.owned }} />Owned <i style={{ background: MAP.mine }} />Yours <i style={{ background: MAP.held }} />Held back <i style={{ background: MAP.locked }} />Locked or closed</p>
    {id && <div className="sheet"><h3>{mark ?? d?.display_name ?? 'Unnamed building'}</h3><p className="dim">{id} · {mark ? 'City landmark' : d?.status === 'owned' ? `Owned by ${owners.data?.[id] ?? 'a User'}` : d?.status === 'available' ? `For sale at ${formatCredits(d.price_credits)}` : 'Held back'}{locked ? ' · Locked' : ''}</p>
      <div className="row"><button disabled={a.busy} className={locked ? '' : 'danger'} onClick={() => act(() => api.adminLockBuilding(id, !locked), locked ? 'Building unlocked' : 'Building locked')}>{locked ? 'Unlock building' : 'Lock building'}</button>{!mark && <button className="quiet" onClick={() => set({ panel: 'building', selected: id })}>Open building</button>}</div>
      {d && d.status !== 'owned' && <form className="row" onSubmit={(e) => { e.preventDefault(); const hold = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'hold'; act(() => api.adminSetBuilding(id, Number(price || d.price_credits), !hold), 'Building updated') }}><label>Price in coins<input type="number" min={1} value={price} placeholder={String(d.price_credits)} onChange={(e) => setPrice(e.target.value)} /></label><button disabled={a.busy}>Put on sale</button><button value="hold" className="quiet" disabled={a.busy}>Hold back</button></form>}</div>}
    {pick.road && <div className="sheet"><h3>Road {pick.road.slice(1)}</h3><p className="dim">{off ? 'Closed. Cars go another way and barriers are up.' : 'Open to traffic.'}</p><button disabled={a.busy} className={off ? '' : 'danger'} onClick={() => act(() => api.adminCloseRoad(pick.road!, !off), off ? 'Road opened' : 'Road closed')}>{off ? 'Open road' : 'Close road'}</button></div>}{a.error}</>
}
function Prices() {
  const [tick, setTick] = useState(0), { data, note } = useLoad(api.adminServicesList, [tick])
  return <><p className="dim">Building prices are set on the map. Cub and subway fares are under Transport, and the AI hosts have their own tab.</p>{note}{data?.map((s) => <Price key={s.id + tick} s={s} done={() => setTick(tick + 1)} />)}</>
}
function Price({ s, done }: { s: { id: string; name: string; price_credits: number; active: boolean }; done: () => void }) {
  const [v, setV] = useState(String(s.price_credits)), [on, setOn] = useState(s.active), a = useAction()
  return <form className="item" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.adminSetService(s.id, Number(v), on); toast(`${s.name} updated`); done() }) }}><b>{s.name}</b><input aria-label={`Price of ${s.name}`} type="number" required min={1} value={v} onChange={(e) => setV(e.target.value)} /><label className="check"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />Open</label><button disabled={a.busy}>Save</button>{a.error}</form>
}
function Money() {
  const { data, note } = useLoad(api.adminOverview); if (!data) return note
  return <><Table t="M-Pesa payments" head={['When', 'User', 'US$', 'Paid', 'Status', 'Reference']} rows={data.topups.map((p: any) => [when(p.created_at), p.player, p.usd, `${p.currency} ${n(p.amount_minor / 100)}`, p.status + (p.mode === 'test' ? ' (test)' : ''), p.reference])} />
    <Table t="Purchases" head={['When', 'User', 'Type', 'Item', 'Coins']} rows={data.purchases.map((p: any) => [when(p.created_at), p.player, KIND[p.kind], p.item_id, n(p.credits)])} /><Table t="Wallet ledger" head={['When', 'User', 'Type', 'Reference', 'Coins']} rows={data.ledger.map((p: any) => [when(p.created_at), p.player, KIND[p.kind], p.reference, n(p.amount)])} /></>
}
function Businesses() {
  const [tick, setTick] = useState(0), { data, note } = useLoad(api.adminOverview, [tick]), a = useAction(); if (!data) return note
  return <><Table t="Businesses" head={['Name', 'Owner', 'Category', 'Status', '']} rows={data.businesses.map((b: any) => [b.name, b.owner, b.category, b.suspended ? 'suspended' : b.listed ? 'listed' : 'draft', <button className="link" disabled={a.busy} onClick={() => a.run(async () => { await api.adminSuspend(b.id, !b.suspended); setTick(tick + 1) })}>{b.suspended ? 'Restore' : 'Suspend'}</button>])} />{a.error}</>
}
const WHY = Object.fromEntries(REASONS)
function Reports() {
  const [tick, setTick] = useState(0), { data, note } = useLoad(api.adminReports, [tick]), [pick, setPick] = useState<number | null>(null), [did, setDid] = useState(''), a = useAction(), r = data?.find((q) => q.id === pick)
  return <><p className="dim">What Users have reported. Child safety comes first. Take any action needed, then close the report.</p>{note}
    {r && <form className="sheet" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.adminCloseReport(r.id, did); setPick(null); setDid(''); setTick(tick + 1); toast('Report closed') }) }}><h3>Close the report about {r.label ?? r.target}</h3>{r.details && <p>{r.details}</p>}<label>What you did, kept in your history<input required minLength={3} maxLength={200} value={did} onChange={(e) => setDid(e.target.value)} /></label><div className="row"><button disabled={a.busy}>Close report</button><button type="button" className="quiet" onClick={() => setPick(null)}>Cancel</button></div>{a.error}</form>}
    {data && <Table t="Open reports" head={['When', 'About', 'Reason', 'Details', 'From', '']} rows={data.map((q) => [when(q.created_at), `${q.label ?? q.target} (${q.kind})`, q.reason === 'child_safety' ? <span className="tag red">{WHY[q.reason]}</span> : WHY[q.reason] ?? q.reason, q.details, q.reporter ?? '', <button className="link" onClick={() => setPick(q.id)}>Close</button>])} />}</>
}
const DID: Record<string, string> = { close_report: 'Closed a report', grant_coins: 'Gave coins', lock_account: 'Locked an account', activate_account: 'Activated an account', lock_building: 'Locked a building', unlock_building: 'Unlocked a building', close_road: 'Closed a road', open_road: 'Opened a road', set_service: 'Changed a service', set_building: 'Changed a building', suspend_enterprise: 'Changed a business', set_open: 'Changed who can enter', set_notice: 'Changed the message to everyone', end_let: 'Ended an office let', set_transport: 'Changed transport', set_agent: 'Changed an AI host', record_job: 'Recorded a delivered job', add_ad: 'Uploaded an advert', set_ad: 'Changed an advert', set_content: 'Changed Jasvo AI', atir_deliver: 'Delivered an ATIR order', atir_cancel: 'Cancelled an ATIR order', answer_request: 'Answered a request', atir_offer: 'Changed an ATIR offer' }
function History() { const { data, note } = useLoad(api.adminActions); return <>{note}{data && <Table t="What you changed" head={['When', 'Action', 'On', 'Details']} rows={data.map((l) => [when(l.created_at), DID[l.action] ?? l.action, l.target, Object.entries(l.details ?? {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(', ')])} />}</> }

/** Opens or closes the city to the public. The server also waits for the countdown to finish. */
function Doors() {
  const [n, setN] = useState(0), { data, note } = useLoad(api.cityOpen, [n]), a = useAction()
  if (!data) return note
  const early = Date.now() < new Date(data.opens_at).getTime()
  return <div className="item"><div><b>{data.public_open ? (early ? 'Opens when the countdown ends' : 'Open to everyone') : 'Testers only'}</b><p className="dim">{data.public_open ? 'Anyone can look around once the countdown is over. Buying and riding need an account.' : 'Only you and listed testers can enter.'}</p></div><button disabled={a.busy} onClick={() => a.run(async () => { await api.adminSetOpen(!data.public_open); setN(n + 1) })}>{data.public_open ? 'Close to the public' : 'Open to the public'}</button>{a.error}</div>
}

/** Shows which outside services still need a key, and creates the hosts' voices once ElevenLabs is connected. */
function Services() {
  const [n, setN] = useState(0), { data, note } = useLoad(api.adminServices, [n]), hosts = useLoad(api.listHosts, [n]), a = useAction()
  if (!data) return note
  const Row = ({ t, need, children }: { t: string; need: string[]; children?: ReactNode }) => <div className="item"><div><b>{t}</b><p className="dim">{need.length ? `Add to Edge Function secrets: ${need.join(', ')}` : 'Keys added'}</p></div>{children}</div>
  const ready = hosts.data?.filter((h) => h.voice_ready).length ?? 0, all = hosts.data?.length ?? 0
  return <details open><summary>City services</summary><Row t="Host chat" need={data.chat} /><Row t={`Host voices (${ready} of ${all} created)`} need={data.voice}><button disabled={a.busy || data.voice.length > 0} onClick={() => a.run(async () => { const r = await api.adminSetupVoices(); setN(n + 1); if (r.failed.length) throw new Error(`These voices failed: ${r.failed.join(', ')}`); toast(`${r.done.length} voices are ready`) })}>{a.busy ? 'Working…' : ready ? 'Update voices' : 'Create voices'}</button></Row><Row t="M-Pesa" need={data.mpesa} />{a.error}</details>
}

