import { useEffect, useRef, useState } from 'react'
import { formatCredits, purse } from '../city/economy'
import * as api from '../lib/api'
import { type Panel, set, toast, use } from '../lib/store'
import { supabase } from '../lib/supabase'
import { Frame, KIND, NeedAccount, useAction, useLoad } from './Panels'

export function Avatar({ size = 44 }: { size?: number }) {
  const me = use((s) => s.me), style = { width: size, height: size, fontSize: size * 0.4 }
  return <span className={`face${me?.unlimited ? ' gold' : ''}`} style={style} aria-hidden="true">{me?.avatar ? <img src={me.avatar} alt="" /> : me ? me.displayName.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() : <svg viewBox="0 0 24 24" width="60%" fill="currentColor"><circle cx="12" cy="8" r="4.4" /><path d="M3.5 21c.6-4.6 4-7 8.500-7s7.900 2.400 8.500 7z" /></svg>}</span>
}
/** The circle in the top-right corner, and everything about your account behind it. */
export function AccountCircle() {
  const me = use((s) => s.me), panel = use((s) => s.panel), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return; const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus() } }
    addEventListener('pointerdown', away); addEventListener('keydown', esc); return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', esc) }
  }, [open])
  const go = (p: Panel) => { setOpen(false); set({ panel: p }) }, Item = ({ p, t }: { p: Panel; t: string }) => <button role="menuitem" aria-current={panel === p || undefined} onClick={() => go(p)}>{t}</button>
  if (!me) return <div className="me"><button className="circle" aria-label="Sign in" title="Signed out. Sign in" onClick={() => go('account')}><Avatar /></button></div>
  return <div className="me" ref={box}><button className="circle" aria-haspopup="menu" aria-expanded={open} aria-label={`Your account, ${me.displayName}`} onClick={() => setOpen(!open)}><Avatar /><i className="on" /></button>
    {open && <div className="menu" role="menu"><div className="who"><Avatar size={52} /><div><b>{me.displayName}</b><span>{purse(me)}</span></div></div>
      <Item p="account" t="Profile" /><Item p="wallet" t="Wallet" /><Item p="mine" t="My buildings" /><Item p="firms" t="My businesses" /><Item p="assistants" t="My AI assistants" /><Item p="transactions" t="Transactions" /><Item p="character" t="My character" /><Item p="settings" t="Account settings" />
      {me.isAdmin && <Item p="owner" t="Control room" />}<button role="menuitem" className="out" onClick={() => { setOpen(false); api.signOut().catch(() => toast('Could not sign out. Try again')) }}>Sign out</button></div>}</div>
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
  if (!me) return <Frame title="Transactions"><NeedAccount to="see your transactions" /></Frame>
  if (!data) return <Frame title="Transactions" wide>{note}</Frame>
  const when = (t: string) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  return <Frame title="Transactions" wide>{!data.ledger.length && !data.tops.length && !data.free.length && <p>Nothing yet.</p>}
    {data.ledger.length > 0 && <><h3>Wallet</h3><div className="scroll"><table><thead><tr><th>When</th><th>What</th><th>Reference</th><th className="num">Coins</th></tr></thead><tbody>{data.ledger.map((l) => <tr key={l.id}><td>{when(l.created_at)}</td><td>{KIND[l.kind]}</td><td className="id">{l.note ?? l.reference}</td><td className="num">{l.amount > 0 ? '+' : ''}{Number(l.amount).toLocaleString('en-US')}</td></tr>)}</tbody></table></div></>}
    {data.free.length > 0 && <><h3>On the owner's pass</h3><div className="scroll"><table><tbody>{data.free.map((p) => <tr key={p.id}><td>{when(p.created_at)}</td><td>{KIND[p.kind]}</td><td className="id">{p.item_id}</td><td className="num">{formatCredits(p.credits)}, covered</td></tr>)}</tbody></table></div></>}
    {data.tops.length > 0 && <><h3>M-Pesa payments</h3><div className="scroll"><table><thead><tr><th>When</th><th>Status</th><th>Receipt</th><th>Reference</th><th className="num">Paid</th></tr></thead><tbody>{data.tops.map((t) => <tr key={t.reference}><td>{when(t.created_at)}</td><td>{STATE[t.status]}{t.mode === 'test' ? ' (test)' : ''}</td><td>{t.provider_transaction_id ?? ''}</td><td className="id">{t.reference}</td><td className="num">{t.currency} {(t.amount_minor / 100).toLocaleString('en-US')}</td></tr>)}</tbody></table></div></>}</Frame>
}
