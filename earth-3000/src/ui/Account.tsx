import { useEffect, useRef, useState } from 'react'
import { formatCredits, purse } from '../city/economy'
import * as api from '../lib/api'
import { type Panel, set, toast, use } from '../lib/store'
import { supabase } from '../lib/supabase'
import { Bare, Frame, KIND, NeedAccount, useAction, useLoad, Wallet } from './Panels'

export function Avatar({ size = 44 }: { size?: number }) {
  const me = use((s) => s.me), style = { width: size, height: size, fontSize: size * 0.4 }
  return <span className={`face${me?.unlimited ? ' gold' : ''}`} style={style} aria-hidden="true">{me?.avatar ? <img src={me.avatar} alt="" /> : me ? me.displayName.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() : <svg viewBox="0 0 24 24" width="60%" fill="currentColor"><circle cx="12" cy="8" r="4.4" /><path d="M3.5 21c.6-4.6 4-7 8.500-7s7.900 2.400 8.500 7z" /></svg>}</span>
}
/** The circle in the top-right corner. It opens your account on the whole screen. */
export function AccountCircle() {
  const me = use((s) => s.me), panel = use((s) => s.panel), on = !!panel && HUB.includes(panel)
  return <div className="me"><button className="circle" aria-label={me ? `Your account, ${me.displayName}` : 'Sign in'} title={me ? 'Your account' : 'Signed out. Sign in'} aria-expanded={on} onClick={() => set({ panel: on ? null : 'account' })}><Avatar />{me && <i className="on" />}</button></div>
}
const TABS: [NonNullable<Panel>, string][] = [['account', 'Profile'], ['wallet', 'Wallet'], ['card', 'Wealth Card'], ['transactions', 'History'], ['mine', 'My buildings'], ['requests', 'Requests'], ['settings', 'Settings']]
export const HUB: string[] = ['account', 'wallet', 'card', 'transactions', 'mine', 'requests', 'settings']
/** Everything about you, on the whole screen. */
export function Hub({ tab }: { tab: NonNullable<Panel> }) {
  const me = use((s) => s.me)!, box = useRef<HTMLElement>(null), a = useAction(), T = { account: Profile, wallet: Wallet, card: WealthCard, transactions: Transactions, mine: Mine, requests: Requests, settings: Settings }[tab as 'account'] ?? Profile
  useEffect(() => { box.current?.focus() }, [])
  return <section ref={box} tabIndex={-1} role="dialog" aria-label="Your account" className="panel hub"><header><div className="who"><Avatar size={44} /><div><b>{me.displayName}</b><span>{purse(me)}</span></div></div><button className="x" aria-label="Close" onClick={() => set({ panel: null })}>×</button></header>
    <div className="tabs" role="tablist" aria-label="Your account">{TABS.map(([k, t]) => <button key={k} role="tab" aria-selected={k === tab} onClick={() => set({ panel: k })}>{t}</button>)}{me.isAdmin && <button className="boss" onClick={() => set({ panel: 'owner' })}>Control room</button>}</div>
    <div className="body" role="tabpanel"><Bare.Provider value={true}><T key={tab} /></Bare.Provider>{tab === 'account' && <><h3>More</h3><div className="row more"><button className="quiet" onClick={() => set({ panel: 'character' })}>My character</button><button className="quiet" onClick={() => set({ panel: 'firms' })}>My businesses</button><button className="quiet" onClick={() => set({ panel: 'assistants' })}>My AI assistants</button><button className="quiet" disabled={a.busy} onClick={() => a.run(api.signOut)}>Sign out</button></div>{a.error}</>}</div></section>
}
export const TOPICS: [api.Topic, string][] = [['city', 'The city'], ['buildings', 'Buildings and offices'], ['transport', 'Cubs and the subway'], ['account', 'My account or wallet'], ['ai', 'The AI hosts'], ['other', 'Something else']]
export const ANSWERS: Record<api.Wish['status'], [string, string]> = { new: ['Sent', ''], planned: ['Planned', 'blue'], done: ['Done', 'green'], declined: ['Not for now', ''] }
/** Users ask for upgrades here and read the owner's answers. */
function Requests() {
  const { data, note, setData } = useLoad(api.myWishes), [topic, setTopic] = useState<api.Topic | ''>(''), [body, setBody] = useState(''), a = useAction()
  return <Frame title="Request an upgrade"><p>Tell us what would make Venus City better for you. The city owner reads every request and answers here.</p>
    <form className="sheet" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.sendWish(topic as api.Topic, body); setBody(''); setTopic(''); setData(await api.myWishes()); toast('Request sent. Thank you') }) }}><label>What is it about?<select required value={topic} onChange={(e) => setTopic(e.target.value as api.Topic)}><option value="">Choose one</option>{TOPICS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label><label>What would you like?<textarea required rows={4} minLength={5} maxLength={600} value={body} onChange={(e) => setBody(e.target.value)} /></label><p className="dim">Please leave out passwords, PINs and phone numbers.</p>{a.error}<button disabled={a.busy}>Send request</button></form>
    <h3>Your requests</h3>{note}{data && !data.length && <p className="dim">None yet.</p>}{data?.map((w) => <div className="item" key={w.id}><div><b>{TOPICS.find(([k]) => k === w.topic)?.[1]}</b> <span className={`tag ${ANSWERS[w.status][1]}`}>{ANSWERS[w.status][0]}</span><p>{w.body}</p>{w.answer && <p className="dim">Answer: {w.answer}</p>}<p className="dim">{day(w.created_at)}</p></div></div>)}</Frame>
}
const COLOURS: Record<string, [string, string, string]> = { navy: ['#0b2f73', '#2f7de0', '#fff'], sky: ['#1784c7', '#7fd0ff', '#06243a'], teal: ['#0b6b6b', '#3fc4b4', '#fff'], green: ['#0f6b35', '#37b46a', '#fff'], lime: ['#8cc63f', '#d8f08a', '#1d3000'], gold: ['#d9a11f', '#f7dd8a', '#3b2a00'], orange: ['#d9601a', '#ffb067', '#2e1200'], red: ['#8f1d1d', '#e5484d', '#fff'], rose: ['#b83b6f', '#ffb3cd', '#3a0620'], purple: ['#4a2f8f', '#9a7bff', '#fff'], silver: ['#98a4b0', '#edf1f5', '#15202b'], black: ['#0a0d12', '#3b4450', '#fff'] }
/** Levels come from finished work only. Coins can never buy one. */
export const LEVELS: [number, string][] = [[0, 'Starter'], [1, 'Bronze'], [5, 'Silver'], [15, 'Gold'], [40, 'Platinum'], [100, 'Diamond']]
function WealthCard() {
  const me = use((s) => s.me)!, { data, note, setData } = useLoad(api.wealthCard), a = useAction(); if (!data) return <Frame title="Wealth Card">{note}</Frame>
  const at = LEVELS.reduce((k, [n], i) => (data.jobs >= n ? i : k), 0), next = LEVELS[at + 1], [from, to, ink] = COLOURS[data.colour] ?? COLOURS.navy
  return <Frame title="Wealth Card"><div className="card wealth" style={{ background: `linear-gradient(135deg,${from},${to})`, color: ink }}><small>Venus City · Wealth Card</small><b>{LEVELS[at][1]}</b><span>{me.displayName}</span><span>{data.jobs} confirmed job{data.jobs === 1 ? '' : 's'}</span></div>
    <p>{next ? `${next[0] - data.jobs} more confirmed job${next[0] - data.jobs === 1 ? '' : 's'} to reach ${next[1]}.` : 'This is the highest level.'} A level rises only when a client confirms work you delivered. Coins cannot buy it.</p>
    <h3>Card colour</h3><div className="dots" role="group" aria-label="Card colour">{Object.entries(COLOURS).map(([k, [f, t]]) => <button key={k} aria-label={k} title={k} aria-pressed={k === data.colour} disabled={a.busy} style={{ background: `linear-gradient(135deg,${f},${t})` }} onClick={() => a.run(async () => { await api.setCardColour(k); setData({ ...data, colour: k }) })} />)}</div>{a.error}
    <h3>Confirmed jobs</h3>{data.recent.length ? <table><tbody>{data.recent.map((j, i) => <tr key={i}><td>{j.title}</td><td>{j.client}</td><td>{day(j.confirmed_at)}</td></tr>)}</tbody></table> : <p className="dim">None yet.</p>}</Frame>
}

const LANDS = 'KE UG TZ RW BI ET SO SS SD NG GH ZA EG MA DZ TN CM CI SN ZM ZW MW MZ BW NA AO CD GB US CA IE FR DE NL BE ES PT IT SE NO DK FI PL CH AT TR AE SA QA IN PK BD CN JP KR SG MY ID PH AU NZ BR MX AR'.split(' ')
const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null, land = (c: string) => names?.of(c) ?? c
const day = (t: string) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

export function Profile() {
  const me = use((s) => s.me)!, { data, note, setData } = useLoad(api.myProfile), [edit, setEdit] = useState<api.Card | null>(null), a = useAction(), file = useRef<HTMLInputElement>(null)
  if (!data) return <Frame title="Profile">{note}</Frame>
  if (edit) return <Frame title="Edit profile"><form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.saveProfile(edit); setData(await api.myProfile()); setEdit(null); toast('Profile saved') }) }}>
    <label>Display name<input required minLength={2} maxLength={40} value={edit.display_name} onChange={(e) => setEdit({ ...edit, display_name: e.target.value })} /></label>
    <label>Username<input pattern="[A-Za-z0-9_]{3,20}" title="3 to 20 letters, numbers or _" autoCapitalize="none" value={edit.username ?? ''} onChange={(e) => setEdit({ ...edit, username: e.target.value.toLowerCase() })} /></label>
    <label>About you<textarea rows={3} maxLength={300} value={edit.bio} onChange={(e) => setEdit({ ...edit, bio: e.target.value })} /></label>
    <label>Country<select value={edit.country ?? ''} onChange={(e) => setEdit({ ...edit, country: e.target.value || null })}><option value="">Not shown</option>{[...LANDS].sort((x, y) => land(x).localeCompare(land(y))).map((c) => <option key={c} value={c}>{land(c)}</option>)}</select></label>
    {a.error}<div className="row"><button disabled={a.busy}>Save profile</button><button type="button" className="quiet" onClick={() => setEdit(null)}>Cancel</button></div></form></Frame>
  const S = ({ t, n }: { t: string; n: number }) => <div><dt>{t}</dt><dd>{n}</dd></div>
  return <Frame title="Profile"><div className="hello"><Avatar size={84} /><div><b>{data.display_name}</b>{data.username && <span>@{data.username}</span>}<span className={`tag ${data.status === 'City owner' ? 'gold' : 'blue'}`}>{data.status}</span></div></div>
    <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) a.run(async () => { await api.setAvatar(f); toast('Picture updated') }) }} />
    <div className="row"><button onClick={() => setEdit(data)}>Edit profile</button><button className="quiet" disabled={a.busy} onClick={() => file.current?.click()}>{a.busy ? 'Working…' : 'Change picture'}</button>{me.avatar && <button className="quiet" disabled={a.busy} onClick={() => a.run(async () => { await api.setAvatar(null); toast('Picture removed') })}>Remove</button>}</div>{a.error}
    {data.bio && <p>{data.bio}</p>}<dl className="sums"><S t="Buildings" n={data.stats.buildings} /><S t="Businesses" n={data.stats.businesses} /><S t="Cub rides" n={data.stats.rides} /><S t="Purchases" n={data.stats.purchases} /></dl>
    <table><tbody><tr><td>Country</td><td>{data.country ? land(data.country) : 'Not shown'}</td></tr><tr><td>Joined</td><td>{day(data.created_at)}</td></tr><tr><td>User ID</td><td className="id">{data.id}</td></tr></tbody></table></Frame>
}
const PARTS: [api.Shown, string][] = [['picture', 'My picture'], ['about', 'About me'], ['country', 'My country'], ['buildings', 'How many buildings I own'], ['businesses', 'My listed businesses']]
/** What another User would see, read back from the server. */
function Seen({ card }: { card: api.Card }) {
  const { data } = useLoad(() => api.profileCard(card.id), [])
  return <div className="sheet"><h3>What others see</h3>{!card.public_profile ? <p>Nothing. Your profile is hidden.</p> : data && <><p><b>{data.display_name}</b>{data.username && ` @${data.username}`}{data.country && `, ${land(data.country)}`}</p>{data.bio && <p>{data.bio}</p>}<p className="dim">{[data.avatar_path && 'Picture shown', data.buildings != null && `${data.buildings} building${data.buildings === 1 ? '' : 's'}`, data.businesses?.join(', ')].filter(Boolean).join(' · ') || 'Only your name'}</p></>}</div>
}
export function Settings() {
  const { data, note, setData } = useLoad(api.myProfile), mail = useLoad(async () => (await supabase.auth.getSession()).data.session?.user.email ?? ''), a = useAction()
  if (!data) return <Frame title="Account settings">{note}</Frame>
  const save = (c: api.Card) => a.run(async () => { await api.saveProfile(c); setData(c); toast('Settings saved') }), show = (open: boolean, shown: api.Shown[]) => a.run(async () => { await api.setShown(open, shown); setData({ ...data, public_profile: open, shown }); toast('Settings saved') }), P = data.preferences
  const Check = ({ on, t, set: put }: { on: boolean; t: string; set: (v: boolean) => void }) => <label className="check"><input type="checkbox" checked={on} disabled={a.busy} onChange={(e) => put(e.target.checked)} />{t}</label>
  return <Frame title="Account settings"><p>Signed in as <b>{mail.data}</b> with your Venus Work account. Your password and Google sign-in are managed there.</p>
    <h3>Privacy</h3>{data.shown ? <><p className="dim">Everything starts hidden. Turn on only what you are happy for anyone in the city to see.</p><Check on={data.public_profile} t="Other Users can see my profile" set={(v) => show(v, data.shown!)} />{data.public_profile && PARTS.map(([k, t]) => <Check key={k} on={data.shown!.includes(k)} t={t} set={(v) => show(true, v ? [...data.shown!, k] : data.shown!.filter((q) => q !== k))} />)}<Seen key={String(data.public_profile) + data.shown.join()} card={data} /></> : <Check on={data.public_profile} t="Other Users can see my profile" set={(v) => save({ ...data, public_profile: v })} />}
    <h3>Notifications in the city</h3><Check on={P.notify_wallet !== false} t="Coins and purchases" set={(v) => save({ ...data, preferences: { ...P, notify_wallet: v } })} /><Check on={P.notify_news !== false} t="City news and events" set={(v) => save({ ...data, preferences: { ...P, notify_news: v } })} />
    {a.error}<p className="row"><button className="quiet" onClick={() => a.run(api.signOut)}>Sign out</button></p></Frame>
}
export function Mine() {
  const me = use((s) => s.me), deeds = use((s) => s.deeds), lets = useLoad(async () => (me ? api.myOffices() : []), [me?.userId]); if (!me) return <Frame title="My buildings"><NeedAccount to="see your buildings" /></Frame>
  return <Frame title="My buildings">{!me.buildings.length && <p>You do not own a building yet. Walk up to one marked for sale to buy it.</p>}
    {me.buildings.map((id) => <div className="item" key={id}><div><b>{deeds[id]?.display_name ?? 'Unnamed building'}</b><p className="dim">{id}{deeds[id]?.locked ? ' · Locked by the city' : ''}</p></div><button onClick={() => set({ panel: 'building', selected: id })}>Manage</button></div>)}
    {!!lets.data?.length && <><h3>Offices you rent</h3>{lets.data.map((o) => <div className="item" key={o.building_id + o.office}><div><b>{o.name}</b><p className="dim">Office {o.office}, {deeds[o.building_id]?.display_name ?? o.building_id}. Until {new Date(o.ends_at).toLocaleDateString('en-GB')}</p></div></div>)}</>}</Frame>
}
export function Assistants() {
  const { data, note } = useLoad(api.listHosts)
  return <Frame title="My AI assistants"><p>Personal assistants are not on sale yet. When they open, yours will appear here.</p><h3>City hosts you can talk to now</h3>{note}
    {data?.map((h) => <div className="item" key={h.id}><div><b>{h.name}</b><p className="dim">{h.role}</p></div><button onClick={() => set({ panel: 'talk', talk: h.id })}>Talk</button></div>)}</Frame>
}
const STATE: Record<string, string> = { pending: 'Waiting for M-Pesa', paid: 'Paid', failed: 'Not paid', review: 'Being checked' }
export function Transactions() {
  const me = use((s) => s.me), { data, note } = useLoad(async () => (me ? { ledger: await api.loadLedger(), tops: await api.myTopups(), free: me.unlimited ? (await api.myPurchases()).filter((p) => p.unlimited) : [] } : null), [me?.balance])
  if (!me) return <Frame title="History"><NeedAccount to="see your transactions" /></Frame>
  if (!data) return <Frame title="History" wide>{note}</Frame>
  const when = (t: string) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  return <Frame title="History" wide>{!data.ledger.length && !data.tops.length && !data.free.length && <p>Nothing yet.</p>}
    {data.ledger.length > 0 && <><h3>Wallet</h3><div className="scroll"><table><thead><tr><th>When</th><th>What</th><th>Reference</th><th className="num">Coins</th></tr></thead><tbody>{data.ledger.map((l) => <tr key={l.id}><td>{when(l.created_at)}</td><td>{KIND[l.kind]}</td><td className="id">{l.note ?? l.reference}</td><td className="num">{l.amount > 0 ? '+' : ''}{Number(l.amount).toLocaleString('en-US')}</td></tr>)}</tbody></table></div></>}
    {data.free.length > 0 && <><h3>On the owner's pass</h3><div className="scroll"><table><tbody>{data.free.map((p) => <tr key={p.id}><td>{when(p.created_at)}</td><td>{KIND[p.kind]}</td><td className="id">{p.item_id}</td><td className="num">{formatCredits(p.credits)}, covered</td></tr>)}</tbody></table></div></>}
    {data.tops.length > 0 && <><h3>M-Pesa payments</h3><div className="scroll"><table><thead><tr><th>When</th><th>Status</th><th>Receipt</th><th>Reference</th><th className="num">Paid</th></tr></thead><tbody>{data.tops.map((t) => <tr key={t.reference}><td>{when(t.created_at)}</td><td>{STATE[t.status]}{t.mode === 'test' ? ' (test)' : ''}</td><td>{t.provider_transaction_id ?? ''}</td><td className="id">{t.reference}</td><td className="num">{t.currency} {(t.amount_minor / 100).toLocaleString('en-US')}</td></tr>)}</tbody></table></div></>}</Frame>
}
