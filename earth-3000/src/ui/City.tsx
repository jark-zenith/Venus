// Windows opened at the desks inside the landmarks: subway tickets, ATIR Network, Jasvo AI, the satellites, buildings for sale and adverts.
import { useEffect, useState } from 'react'
import { canPay, formatCredits, purse } from '../city/economy'
import { STATIONS, stopsBetween } from '../city/subway'
import * as api from '../lib/api'
import { set, toast, use } from '../lib/store'
import { ask, Frame, NeedAccount, useAction, useLoad } from './Panels'
import { TalkButton } from './Talk'

const kes = (n: number) => `KSh ${Number(n).toLocaleString('en-US')}`

export function SubwayTickets() {
  const me = use((s) => s.me), under = use((s) => s.under), ticket = use((s) => s.ticket), { data, note } = useLoad(api.transport)
  if (!under) return <Frame title="Subway"><p>Tickets are sold at the stations. Look for the tall blue Subway signs, go down, and buy a ticket at the machine.</p><ul>{STATIONS.map((s) => <li key={s.id}>{s.name}</li>)}</ul></Frame>
  if (!me) return <Frame title="Subway tickets"><NeedAccount to="ride the subway" /></Frame>
  if (!data) return <Frame title="Subway tickets">{note}</Frame>
  if (!data.subway_open) return <Frame title="Subway tickets"><p>The subway is not running right now. Deon Cubs and walking are still open.</p></Frame>
  const at = under.id, list = STATIONS.filter((s) => s.id !== at).sort((p, q) => stopsBetween(at, p.id) - stopsBetween(at, q.id))
  if (ticket?.from === at) return <Frame title="Subway tickets"><p>You have a ticket to <b>{STATIONS.find((s) => s.id === ticket.to)?.name}</b>. Go through the gate, wait for the doors to open, and step into the train.</p><button onClick={() => set({ panel: null })}>Go to the platform</button></Frame>
  return <Frame title="Subway tickets"><p>From <b>{under.name}</b>. One fare to any station: <b>{formatCredits(data.subway_fare)}</b>.</p>
    {list.map((s) => { const n = stopsBetween(at, s.id); return <div className="item" key={s.id}><div><b>{s.name}</b><p className="dim">{n} stop{n === 1 ? '' : 's'} along the line</p></div><button onClick={() => { const key = crypto.randomUUID(); ask({ what: `Subway ticket to ${s.name}`, note: `From ${under.name}. Good for one ride while this page is open.`, price: data.subway_fare, run: async () => { await api.buyTicket(at, s.id, data.subway_fare, key); set({ ticket: { from: at, to: s.id } }) }, next: 'Go to the platform', then: () => set({ panel: null }) }) }}>{formatCredits(data.subway_fare)}</button></div> })}
    <p className="dim">Your balance: {purse(me)}</p></Frame>
}

const GROUPS: [api.Offer['category'], string, string][] = [['hot', 'Hot offers', 'Once a day for each number'], ['unlimited', 'Data, any time', 'Buy as often as you like'], ['minutes', 'Minutes', ''], ['sms', 'SMS', '']]
const SAYS: Record<api.AtirMine['status'], string> = { pending: 'Waiting for payment', paid: 'Paid, please wait a few minutes', delivered: 'Delivered', failed: 'Not paid', cancelled: 'Cancelled' }
/** ATIR Network's shop. Real money in shillings, paid to ATIR's own till. Venus Coins are never used here. */
export function Atir() {
  const me = use((s) => s.me), offers = useLoad(api.atirOffers), [tab, setTab] = useState<api.Offer['category']>('hot'), [pick, setPick] = useState<api.Offer | null>(null), [phone, setPhone] = useState(''), [order, setOrder] = useState<api.AtirStart | null>(null), [tick, setTick] = useState(0), a = useAction()
  const mine = useLoad(async () => (me ? api.atirMine() : []), [me?.userId, tick]), now = order && mine.data?.find((o) => o.id === order.id)
  // The server hears from M-Pesa first; this only looks at the order again.
  const waiting = !!order && (!now || now.status === 'pending' || now.status === 'paid')
  useEffect(() => { if (!waiting) return; const end = Date.now() + 10 * 60_000, id = setInterval(() => { if (Date.now() > end) clearInterval(id); else setTick((n) => n + 1) }, 5000); return () => clearInterval(id) }, [waiting])
  const Head = <div className="atir"><b>ATIR Network</b><span>Connect, Browse, Enjoy</span></div>, back = () => { setOrder(null); setPick(null) }
  if (order && pick) return <Frame title="ATIR Network">{Head}<h3>{pick.title}, {pick.validity}</h3>
    {now?.status === 'paid' ? <p role="status" className="paid">Paid, please wait a few minutes. ATIR is sending it to {now.phone}.</p> : now?.status === 'delivered' ? <p role="status" className="paid">Delivered to {now.phone}. Enjoy!</p> : now?.status === 'failed' ? <p role="alert">The payment did not go through. You were not charged.</p> : now?.status === 'cancelled' ? <p role="alert">This order was cancelled.</p>
      : order.method === 'prompt' ? <p role="status">Check the phone and enter the M-Pesa PIN there to pay <b>{kes(order.amount_kes)}</b>. Waiting for M-Pesa to confirm…</p>
      : <Till order={order} sent={!!now?.code_sent} done={() => setTick((n) => n + 1)} />}<p><button className="quiet" onClick={back}>Back to the offers</button></p></Frame>
  if (pick) return <Frame title="ATIR Network">{Head}<form onSubmit={(e) => { e.preventDefault(); a.run(async () => { setOrder(await api.atirOrder(pick, phone)); setTick((n) => n + 1) }) }}><h3>{pick.title}, {pick.validity}</h3><p>Price: <b>{kes(pick.price_kes)}</b>, paid with M-Pesa. {pick.once_a_day && 'This offer can be bought once a day for each number.'}</p>
    <label>Safaricom number that gets the bundle and pays<input type="tel" required autoComplete="tel" placeholder="0712 345 678" value={phone} onChange={(e) => setPhone(e.target.value)} /></label><p className="dim">This is real money, not Venus Coins. If you are under 18, ask the adult who pays first. ATIR keeps the number only to send your bundle.</p>{a.error}<div className="row"><button disabled={a.busy}>{a.busy ? 'One moment…' : `Pay ${kes(pick.price_kes)}`}</button><button type="button" className="quiet" onClick={back}>Back</button></div></form></Frame>
  const g = GROUPS.find((q) => q[0] === tab)!, list = offers.data?.filter((o) => o.category === tab && o.active)
  return <Frame title="ATIR Network" wide>{Head}<p>Data, minutes and SMS for Safaricom numbers. Pay with M-Pesa in shillings.</p><div className="tabs" role="tablist">{GROUPS.map(([k, t]) => <button key={k} role="tab" aria-selected={k === tab} onClick={() => setTab(k)}>{t}</button>)}</div>{g[2] && <p className="dim">{g[2]}</p>}{offers.note}
    <div className="offers">{list?.map((o) => <button key={o.id} onClick={() => setPick(o)} disabled={!me}><b>{o.title}</b><span>{o.validity}</span><em>{kes(o.price_kes)}</em></button>)}</div>{!list?.length && offers.data && <p className="dim">Nothing here right now.</p>}{!me && <NeedAccount to="order from ATIR" />}
    {!!mine.data?.length && <><h3>Your orders</h3><table><tbody>{mine.data.slice(0, 8).map((o) => <tr key={o.id}><td>{o.title}, {o.validity}</td><td>{o.phone}</td><td>{kes(o.price_kes)}</td><td>{SAYS[o.status]}</td></tr>)}</tbody></table></>}<TalkButton id="artir-networks" /></Frame>
}
/** Paying by hand, until ATIR's M-Pesa keys are in place. */
function Till({ order, sent, done }: { order: api.AtirStart; sent: boolean; done: () => void }) {
  const [code, setCode] = useState(''), a = useAction()
  return <><p>Pay with M-Pesa, <b>Lipa na M-Pesa, Buy Goods and Services</b>:</p><dl className="sums"><div><dt>Till number</dt><dd>{order.till}</dd></div><div><dt>Amount</dt><dd>{kes(order.amount_kes)}</dd></div></dl>
    {sent ? <p role="status">Thank you. ATIR will check the payment and send the bundle.</p> : <form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api.atirCode(order.id, code); done() }) }}><label>After paying, enter the code from the M-Pesa message<input required placeholder="TAB1C2D3E4" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} /></label><p className="dim">Never share your M-Pesa PIN with anyone.</p>{a.error}<button disabled={a.busy}>Send code</button></form>}</>
}

export function Jasvo() {
  const { data, note } = useLoad(() => api.content('jasvo'))
  return <Frame title="Jasvo AI"><div className="jasvo"><small>Teravex Labs presents</small><b>Jasvo AI</b><span>Our first AI release</span></div>{note}{data && <p style={{ whiteSpace: 'pre-wrap' }}>{data.body}</p>}{data?.link && <p><a href={data.link} target="_blank" rel="noopener noreferrer">Learn more</a></p>}<p>Teravex Labs is the AI research center of Venus City, with labs for language, vision, speech and robotics.</p><TalkButton id="teravex-labs" /></Frame>
}
export const Satellites = () => <Frame title="Pruden satellites"><p>Ten Pruden satellites circle Earth 3000 and connect the city. You pass them on the way down from orbit.</p><table><tbody>{[['In orbit', '10'], ['Ground station', 'The dish outside Pruden Industries'], ['Control', 'Flight control, on the ground station floor'], ['Built', 'In the satellite works upstairs']].map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table><p className="dim">Part of the story of Earth 3000, not real satellites.</p><TalkButton id="pruden-industries" /></Frame>

/** Kito Exchange: what can be bought, cheapest first. */
export function Homes() {
  const me = use((s) => s.me), deeds = use((s) => s.deeds), [most, setMost] = useState(20), list = Object.values(deeds).filter((d) => d.status === 'available' && !d.locked).sort((p, q) => p.price_credits - q.price_credits)
  if (!me) return <Frame title="Buildings for sale"><NeedAccount to="see what is for sale" /></Frame>
  return <Frame title="Buildings for sale"><p>{list.length.toLocaleString('en-US')} buildings are for sale. Your balance: {purse(me)}.</p>{list.slice(0, most).map((d) => <div className="item" key={d.id}><div><b>{formatCredits(d.price_credits)}</b><p className="dim">{d.id}{canPay(me, d.price_credits) ? '' : ' · more than your balance'}</p></div><button onClick={() => set({ panel: 'building', selected: d.id })}>See it</button></div>)}{list.length > most && <p><button className="quiet" onClick={() => setMost(most + 20)}>Show more</button></p>}<p><button className="link" onClick={() => set({ panel: 'map' })}>See them on the map</button></p></Frame>
}
export function Adverts() {
  const me = use((s) => s.me), { data, note } = useLoad(api.liveAds)
  return <Frame title="Adverts in the city"><p>Videos play on the billboards and street posters. The city owner uploads and approves every one, and a business must give permission first.</p>{note}{data && !data.length && <p>No videos are showing yet. The boards show the city's own posters.</p>}{data?.map((a) => <div className="item" key={a.id}><div><b>{a.title}</b><p className="dim">{a.business}</p></div></div>)}{me?.isAdmin && <p><button onClick={() => { set({ panel: 'owner' }); toast('Open the Adverts tab') }}>Manage adverts</button></p>}<p><a href="https://venuswork.co.ke" target="_blank" rel="noopener noreferrer">Ask Venus Work about advertising</a></p></Frame>
}
