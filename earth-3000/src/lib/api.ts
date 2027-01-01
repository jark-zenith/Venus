import { valid } from '../city/weather'
import type { Launch } from '../city/launch'
import type { Deed } from '../city/types'
import { type Board, get, live, set } from './store'
import { supabase } from './supabase'

const ok = <T,>(r: { data: T; error: { message: string } | null }): NonNullable<T> => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<T> }

export async function loadDeeds() {
  const all: Deed[] = []
  for (let from = 0; ; from += 1000) { const rows = ok(await supabase.from('city_buildings').select('id,price_credits,status,enterprise_id,display_name,locked').order('id').range(from, from + 999)) as Deed[]; all.push(...rows); if (rows.length < 1000) break }
  const [roads, marks] = await Promise.all([supabase.from('road_closures').select('road_id'), supabase.from('landmark_locks').select('landmark_id')])
  set({ deeds: Object.fromEntries(all.map((d) => [d.id, d])), closed: (roads.data ?? []).map((r: any) => r.road_id), shut: (marks.data ?? []).map((r: any) => r.landmark_id) })
}
export async function loadMe() {
  const { data } = await supabase.auth.getSession(), user = data.session?.user
  if (!user) { set({ me: null }); return }
  const [city, card] = await Promise.all([supabase.rpc('my_city'), supabase.from('profiles').select('display_name,appearance,avatar_path').eq('id', user.id).single()])
  const c = ok(city) as any, p = ok(card) as any
  set({ me: { userId: user.id, displayName: p.display_name, appearance: p.appearance, isAdmin: c.is_admin, unlimited: !!c.unlimited, avatar: get().me?.userId === user.id ? get().me!.avatar : null, balance: Number(c.balance), buildings: c.buildings, enterprises: c.enterprises } })
  loadAvatar(user.id, p.avatar_path).catch(() => {})
}
export const refresh = () => Promise.all([loadDeeds(), loadMe()])

// Pictures are fetched with the User's own session and shown as data, so no picture address is ever public.
let shown = ''
async function loadAvatar(id: string, path: string | null) {
  if (path === shown && get().me?.avatar) return
  let url: string | null = null
  if (path) { const r = await supabase.storage.from('avatars').download(path); if (r.data) url = await new Promise<string>((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => no(f.error); f.readAsDataURL(r.data!) }) }
  const me = get().me; if (me?.userId === id) { shown = path ?? ''; set({ me: { ...me, avatar: url } }) }
}
/** Shrinks a picture to a small square, uploads it and removes the old one. */
export async function setAvatar(file: File | null) {
  const me = get().me!, old = shown; let path: string | null = null
  if (file) {
    const img = await createImageBitmap(file).catch(() => { throw new Error('That file is not a picture this browser can open') }), c = document.createElement('canvas'), k = Math.min(img.width, img.height); c.width = c.height = 256
    c.getContext('2d')!.drawImage(img, (img.width - k) / 2, (img.height - k) / 2, k, k, 0, 0, 256, 256); const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86)); if (!blob) throw new Error('The picture could not be prepared')
    path = `${me.userId}/${crypto.randomUUID()}.jpg`; const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg' }); if (up.error) throw new Error('The picture could not be uploaded')
  }
  const r = await supabase.rpc('set_avatar', { p_path: path }); if (r.error) throw new Error(r.error.message)
  if (old) await supabase.storage.from('avatars').remove([old])
  set({ me: { ...get().me!, avatar: null } }); await loadMe()
}

/** Venus Work owns the login. The page that hosts the city passes these in; they are absent on the local preview. */
export interface Identity {
  token(): Promise<string | null>; signOut(): Promise<void>; signInUrl: string; onSignOut(f: () => void): () => void
  phoneStatus?(): Promise<{ confirmed: boolean }>
  startPhoneVerify?(phone: string): Promise<string>
  confirmPhone?(phone: string, code: string): Promise<void>
}
let identity: Identity | undefined
/** Why the last sign-in failed, shown where people sign in. */
export const note = { signIn: '' }
const WHO = 'earth-3000-who', subject = (t: string) => { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub as string } catch { return '' } }
/** Swaps the Venus Work sign-in for a city session. The server checks it; the browser's word counts for nothing. */
export async function enterWith(id: Identity): Promise<'signed-out' | 'waiting' | 'locked' | 'in'> {
  identity = id; const token = await id.token(), { data } = await supabase.auth.getSession()
  if (!token) { if (data.session) await supabase.auth.signOut({ scope: 'local' }); return 'signed-out' }
  const who = subject(token)
  if (data.session && who && sessionStorage.getItem(WHO) === who) { const s = await accessState(); if (s === 'in') return s }
  const r = await call<{ state: 'in' | 'waiting' | 'locked'; token_hash?: string }>('city-login', { token }, 'Venus City could not sign you in. Please try again')
  if (r.state !== 'in' || !r.token_hash) { await supabase.auth.signOut({ scope: 'local' }); return r.state === 'locked' ? 'locked' : 'waiting' }
  const v = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: r.token_hash }); if (v.error) throw v.error
  sessionStorage.setItem(WHO, who); note.signIn = ''; return 'in'
}

/** Asks the server whether the signed-in account may enter the city. */
export async function accessState(): Promise<'signed-out' | 'waiting' | 'in'> {
  const { data } = await supabase.auth.getSession(); if (!data.session) return 'signed-out'
  const r = await supabase.rpc('my_access'); if (r.error) throw new Error(r.error.message); return r.data === true ? 'in' : 'waiting'
}
/** The server's time and whether the public may enter. Works signed out. */
export const launch = async () => ok(await supabase.rpc('city_launch').abortSignal(AbortSignal.timeout(8000))) as Launch
export const cityOpen = async () => ok(await supabase.from('city_settings').select('public_open,opens_at').single()) as { public_open: boolean; opens_at: string }
export const adminSetOpen = async (open: boolean) => { const r = await supabase.rpc('admin_set_open', { p_open: open }); if (r.error) throw new Error(r.error.message) }
export const signIn = async (email: string, password: string) => { const { error } = await supabase.auth.signInWithPassword({ email, password }); if (error) throw error; await loadMe() }
export const signOut = async () => { await supabase.auth.signOut({ scope: 'local' }); shown = ''; set({ me: null, panel: null }); await identity?.signOut() }
export const saveLook = async (appearance: object) => { ok(await supabase.from('profiles').update({ appearance }).eq('id', get().me!.userId).select('id').single()); await loadMe() }
export type Shown = 'picture' | 'about' | 'country' | 'buildings' | 'businesses'
export interface PublicCard { id: string; display_name: string; username?: string; public: boolean; avatar_path?: string; bio?: string; country?: string; buildings?: number; businesses?: string[] }
export const profileCard = async (user: string) => (await rpc('profile_card', { p_user: user })) as PublicCard | null
export const setShown = (open: boolean, shown: Shown[]) => run('set_profile_shown', { p_public: open, p_shown: shown })
export type ReportKind = 'business' | 'building' | 'office' | 'profile' | 'host'
export const sendReport = (kind: ReportKind, target: string, reason: string, details: string) => run('send_report', { p_kind: kind, p_target: target, p_reason: reason, p_details: details })
export const adminReports = async () => (await rpc('admin_reports', {})) as { id: number; kind: ReportKind; target: string; label: string | null; reason: string; details: string; reporter: string | null; created_at: string }[]
export const adminCloseReport = (id: number, outcome: string) => run('admin_close_report', { p_id: id, p_outcome: outcome })
export interface Card { id: string; username: string | null; display_name: string; bio: string; country: string | null; public_profile: boolean; /** Parts other Users may see. */ shown?: Shown[]; created_at: string; status: string; preferences: Record<string, any>; stats: Record<string, number> }
export const myProfile = async () => (await rpc('my_profile', {})) as Card
export const saveProfile = async (c: Card) => { await run('save_profile', { p_display_name: c.display_name, p_username: c.username ?? '', p_bio: c.bio, p_country: c.country ?? '', p_public: c.public_profile, p_preferences: c.preferences }); await loadMe() }
export const myWallet = async () => (await rpc('my_wallet', {})) as { balance: number; topped_up: number; granted: number; refunded: number; rent_income?: number; spent: number }
export const myWelcome = async () => (await rpc('my_welcome', {})) as { claimed: boolean; owner: boolean }
export const phoneReady = () => !!identity?.phoneStatus
export const phoneStatus = async () => identity?.phoneStatus ? identity.phoneStatus() : { confirmed: false }
export const startPhoneVerify = async (phone: string) => { if (!identity?.startPhoneVerify) throw new Error('Phone verification is not available here'); return identity.startPhoneVerify(phone) }
export const confirmPhone = async (phone: string, code: string) => { if (!identity?.confirmPhone) throw new Error('Phone verification is not available here'); await identity.confirmPhone(phone, code) }
export async function claimWelcome() {
  const token = await identity?.token(); if (!token) throw new Error('Please sign in to Venus Work first')
  const result = await call<{ status: string }>('city-welcome', { token }, 'The welcome coins could not be claimed. Please try again')
  await loadMe(); return result
}
export const myTopups = async () => ok(await supabase.from('topups').select('reference,usd,credits,currency,amount_minor,status,mode,provider_transaction_id,created_at,paid_at').eq('user_id', get().me!.userId).order('created_at', { ascending: false }).limit(50)) as any[]
export const myPurchases = async () => ok(await supabase.from('purchases').select('id,kind,item_id,credits,unlimited,created_at').eq('user_id', get().me!.userId).order('created_at', { ascending: false }).limit(50)) as any[]

/** For actions that return nothing. */
const run = async (fn: string, args: object) => { const r = await supabase.rpc(fn, args); if (r.error) throw new Error(r.error.message) }
const rpc = async (fn: string, args: object) => ok(await supabase.rpc(fn, args))
export const buyBuilding = async (d: Deed, key: string, name: string | null, enterprise: string | null) => { await rpc('buy_building', { p_building: d.id, p_expected_price: d.price_credits, p_key: key, p_name: enterprise ? null : name, p_enterprise: enterprise }); await refresh() }
export const renameBuilding = async (id: string, name: string) => { const n = await rpc('rename_building', { p_building: id, p_name: name }); await refresh(); return Number(n) }
export const attachBuilding = async (id: string, enterprise: string | null) => { const r = await supabase.rpc('attach_building', { p_building: id, p_enterprise: enterprise }); if (r.error) throw new Error(r.error.message); await refresh() }
export const saveEnterprise = async (e: any) => { await rpc('save_enterprise', { p_id: e.id ?? null, p_name: e.name, p_tagline: e.tagline, p_description: e.description, p_category: e.category, p_website: e.website || null, p_starting_price_usd: e.starting_price_usd === '' ? null : Number(e.starting_price_usd), p_delivery_days: e.delivery_days === '' ? null : Number(e.delivery_days), p_listed: e.listed }); await refresh() }
export const listBusinesses = async () => ok(await supabase.from('enterprises').select('id,name,tagline,description,category,website,starting_price_usd,delivery_days').eq('listed', true).eq('suspended', false).order('name').limit(500)) as any[]
export const listStops = async () => ok(await supabase.from('travel_stops').select('*').order('name')) as { id: string; name: string; x: number; z: number }[]
export const listServices = async () => ok(await supabase.from('city_services').select('*').eq('active', true).order('price_credits')) as { id: string; name: string; description: string; price_credits: number }[]
export const ride = async (from: string, to: string, key: string, fare: number) => { const n = await rpc('ride_deon_cub', { p_from: from, p_to: to, p_key: key, p_expected: fare }); await loadMe(); return Number(n) }
export const buyService = async (id: string, price: number, key: string) => { const r = await supabase.rpc('buy_service', { p_service: id, p_expected_price: price, p_key: key }); if (r.error) throw new Error(r.error.message); await loadMe() }
export const loadLedger = async () => ok(await supabase.from('wallet_ledger').select('id,amount,kind,reference,note,created_at').eq('user_id', get().me!.userId).order('id', { ascending: false }).limit(50)) as any[]
export const paymentsOpen = async () => (ok(await supabase.from('city_settings').select('payments_enabled,payment_mode,provider').single()) as any) as { payments_enabled: boolean; payment_mode: string; provider: string | null }
/** Calls a city function and turns its error into a message people can read. */
async function call<T>(fn: string, body: object, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body })
  if (error) { let m = fallback; try { m = (await (error as any).context.json()).error ?? m } catch { /* keep the general message */ } throw new Error(m) }
  return data as T
}
export const startMpesa = (usd: number, phone: string) => call<{ reference: string; amount_kes: number; test: boolean }>('city-pay', { usd, phone }, 'The top-up could not start')
export const topupStatus = async (reference: string) => (ok(await supabase.from('topups').select('status').eq('reference', reference).single()) as any).status as 'pending' | 'paid' | 'failed' | 'review'

export interface Host { id: string; name: string; role: string; greeting: string; voice_ready: boolean; /** Coins for each reply. */ price_credits: number }
export interface Line { role: 'user' | 'assistant'; content: string }
export const listHosts = async () => ok(await supabase.from('city_agents').select('id,name,role,greeting,voice_ready,price_credits').order('sort')) as Host[]
/** The server charges only when there is a reply, and only at the price sent here. */
export const askHost = async (agent: string, messages: Line[], price: number) => { const r = await call<{ text: string; spent?: number; balance?: number }>('city-ai', { action: 'chat', agent, messages, price }, 'The city\'s AI did not answer. You were not charged. Please try again.'), me = get().me; if (me && r.spent && r.balance != null) set({ me: { ...me, balance: Number(r.balance) } }); return r }
export const callHost = (agent: string) => call<{ signed_url: string; facts: string }>('city-ai', { action: 'call', agent }, 'The call could not start. Please try again.')
export const adminServices = () => call<{ chat: string[]; voice: string[]; mpesa: string[] }>('city-ai', { action: 'status' }, 'The city services did not answer')
export const adminSetupVoices = () => call<{ done: string[]; failed: string[] }>('city-ai', { action: 'setup-voices' }, 'The voices could not be created')
export const adminOverview = async () => (await rpc('admin_overview', {})) as any
export const adminSetBuilding = async (id: string, price: number, forSale: boolean) => { const r = await supabase.rpc('admin_set_building', { p_building: id, p_price: price, p_for_sale: forSale }); if (r.error) throw new Error(r.error.message); await loadDeeds() }
export const adminSuspend = async (id: string, suspended: boolean) => { const r = await supabase.rpc('admin_suspend_enterprise', { p_id: id, p_suspended: suspended }); if (r.error) throw new Error(r.error.message); await loadDeeds() }

export interface Person { id: string; display_name: string; email: string; balance: number; buildings: number; unlimited: boolean; lock_reason: string | null; created_at: string }
export const adminUsers = async (find: string) => (await rpc('admin_users', { p_search: find })) as Person[]
export const adminGrant = async (user: string, amount: number, reason: string, key: string) => Number(await rpc('admin_grant_coins', { p_user: user, p_amount: amount, p_reason: reason, p_key: key }))
export const adminLockAccount = (user: string, locked: boolean, reason = '') => run('admin_lock_account', { p_user: user, p_locked: locked, p_reason: reason })
export const adminLockBuilding = async (id: string, locked: boolean) => { await run('admin_lock_building', { p_building: id, p_locked: locked }); await loadDeeds() }
export const adminCloseRoad = async (id: string, closed: boolean, reason = '') => { await run('admin_close_road', { p_road: id, p_closed: closed, p_reason: reason }); await loadDeeds() }
export const adminSetService = (id: string, price: number, active: boolean) => run('admin_set_service', { p_id: id, p_price: price, p_active: active })
export const adminServicesList = async () => ok(await supabase.from('city_services').select('*').order('name')) as { id: string; name: string; description: string; price_credits: number; active: boolean }[]
export const adminOwners = async () => Object.fromEntries(((await rpc('admin_building_owners', {})) as any[]).map((r) => [r.id, r.owner as string])) as Record<string, string>
export const adminActions = async () => (await rpc('admin_recent_actions', {})) as { action: string; target: string; details: any; created_at: string }[]

// ---------- Offices for rent
/** Reads the doors of the building the User is in. Guests and older databases simply see no names. */
export async function loadBoard(id: string) {
  if (!get().me) return
  const r = await supabase.rpc('office_board', { p_building: id }); if (r.error || get().inside?.id !== id) return
  set({ board: { id, ...(r.data as Omit<Board, 'id'>) } }); live.repaint(id)
}
live.readBoard = (id) => { loadBoard(id).catch(() => {}) }
export const rentOffice = async (building: string, office: string, rent: number, name: string, key: string) => { const end = await rpc('rent_office', { p_building: building, p_office: office, p_expected_rent: rent, p_name: name, p_key: key }); await Promise.all([loadBoard(building), loadMe()]); return String(end) }
export const setOfficeRent = async (building: string, rent: number, letting: boolean) => { await run('set_office_rent', { p_building: building, p_rent: rent, p_letting: letting }) }
export const officeBoard = async (building: string) => (await rpc('office_board', { p_building: building })) as Omit<Board, 'id'>
export const myOffices = async () => (await rpc('my_offices', {})) as { building_id: string; office: string; name: string; rent_credits: number; ends_at: string }[]

// ---------- More for the city's owner
export interface Today { new_today: number; new_week: number; locked: number; rides_today: number; offices_let: number; paid_topups: number; review_topups: number; spent_week: Record<string, number> }
export const adminToday = async () => (await rpc('admin_today', {})) as Today
export const adminUserDetail = async (user: string) => (await rpc('admin_user_detail', { p_user: user })) as { buildings: { id: string; name: string | null }[]; businesses: { id: string; name: string; suspended: boolean }[]; offices: { building: string; office: string; name: string; ends_at: string }[]; ledger: any[] }
export const adminOffices = async () => (await rpc('admin_offices', {})) as { building_id: string; building: string | null; owner: string | null; office: string; name: string; tenant: string; rent_credits: number; ends_at: string }[]
export const adminEndLet = (building: string, office: string, reason: string) => run('admin_end_let', { p_building: building, p_office: office, p_reason: reason })
export const adminSetNotice = async (text: string) => { await run('admin_set_notice', { p_body: text }); await loadNotice() }
/** The owner's message to everyone. No message, or no answer, shows nothing. */
export async function loadNotice() { const r = await supabase.from('city_notice').select('body').maybeSingle(); if (!r.error) set({ notice: r.data?.body ?? '' }) }

// ---------- Transport
export interface Transport { cabs_open: boolean; cab_base: number; cab_per_100m: number; subway_open: boolean; subway_fare: number }
export const transport = async () => ok(await supabase.from('city_settings').select('cabs_open,cab_base,cab_per_100m,subway_open,subway_fare').single()) as Transport
export const buyTicket = async (from: string, to: string, fare: number, key: string) => { await rpc('buy_subway_ticket', { p_from: from, p_to: to, p_expected: fare, p_key: key }); await loadMe() }

// ---------- Wealth Card, Jasvo and adverts
export interface Wealth { colour: string; jobs: number; recent: { title: string; client: string; confirmed_at: string }[] }
export const wealthCard = async () => (await rpc('my_wealth_card', {})) as Wealth
export const setCardColour = (c: string) => run('set_card_colour', { p_colour: c })
export const content = async (key: 'jasvo') => ok(await supabase.from('city_content').select('body,link').eq('key', key).single()) as { body: string; link: string | null }
export interface Ad { id: string; title: string; business: string; path: string; status: 'waiting' | 'approved' | 'off'; permission?: string; created_at: string }
export const adUrl = (path: string) => supabase.storage.from('ads').getPublicUrl(path).data.publicUrl
export const liveAds = async () => ok(await supabase.from('city_ads').select('id,title,business,path,status,created_at').eq('status', 'approved').order('created_at', { ascending: false }).limit(30)) as Ad[]
/** Puts the approved adverts on the boards. With none, the boards keep the city's own posters. */
export async function loadAds() { const r = await liveAds().catch(() => [] as Ad[]); live.adverts(r.map((a) => adUrl(a.path))) }

// ---------- ATIR Network, paid in shillings
export interface Offer { id: string; category: 'hot' | 'unlimited' | 'minutes' | 'sms'; title: string; validity: string; price_kes: number; once_a_day: boolean; active: boolean }
export const atirOffers = async () => ok(await supabase.from('atir_packages').select('id,category,title,validity,price_kes,once_a_day,active').order('category').order('sort')) as Offer[]
export interface AtirStart { id: string; reference: string; method: 'prompt' | 'till'; amount_kes: number; till: string }
export const atirOrder = (o: Offer, phone: string) => call<AtirStart>('atir-pay', { package: o.id, phone, price: o.price_kes }, 'The order could not start. Please try again')
export interface AtirMine { id: string; title: string; validity: string; price_kes: number; phone: string; method: 'prompt' | 'till'; status: 'pending' | 'paid' | 'delivered' | 'failed' | 'cancelled'; code_sent: boolean; created_at: string }
export const atirMine = async () => (await rpc('my_atir_orders', {})) as AtirMine[]
export const atirCode = (order: string, code: string) => run('atir_send_code', { p_order: order, p_code: code })

// ---------- The owner's side of all that
export const adminRevenue = async () => (await rpc('admin_revenue', {})) as { totals: { company: string; trips: number; credits: number; today: number; covered: number }[]; fares: { id: number; company: string; trip: string; credits: number; covered: boolean; created_at: string; rider: string | null }[] }
export const adminSetTransport = (t: Transport) => run('admin_set_transport', { p_cabs_open: t.cabs_open, p_cab_base: t.cab_base, p_cab_per_100m: t.cab_per_100m, p_subway_open: t.subway_open, p_subway_fare: t.subway_fare })
export const adminAgents = async () => (await rpc('admin_agents', {})) as { id: string; name: string; role: string; active: boolean; price_credits: number; voice_ready: boolean }[]
export const adminSetAgent = (id: string, active: boolean, price: number) => run('admin_set_agent', { p_id: id, p_active: active, p_price: price })
export const adminRecordJob = (user: string, title: string, client: string) => run('admin_record_job', { p_user: user, p_title: title, p_client: client })
export const adminAds = async () => (await rpc('admin_ads', {})) as Ad[]
export const adminSetAd = async (id: string, status: 'approved' | 'off') => { await run('admin_set_ad', { p_id: id, p_status: status }); await loadAds() }
export async function adminAddAd(file: File, title: string, business: string, permission: string) {
  const end = { 'video/mp4': 'mp4', 'video/webm': 'webm' }[file.type]; if (!end) throw new Error('Choose an MP4 or WebM video'); if (file.size > 30 * 1024 * 1024) throw new Error('The video must be smaller than 30 MB')
  const path = `${crypto.randomUUID()}.${end}`, up = await supabase.storage.from('ads').upload(path, file, { contentType: file.type }); if (up.error) throw new Error('The video could not be uploaded')
  try { await rpc('admin_add_ad', { p_title: title, p_business: business, p_permission: permission, p_path: path }) } catch (e) { await supabase.storage.from('ads').remove([path]); throw e }
}
export const adminSetContent = (key: 'jasvo', body: string, link: string) => run('admin_set_content', { p_key: key, p_body: body, p_link: link })
export interface AtirRow { id: string; reference: string; buyer: string | null; title: string; validity: string; category: string; price_kes: number; phone: string; method: 'prompt' | 'till'; status: string; receipt: string | null; code_from_user: string | null; created_at: string; paid_at: string | null }
export const adminAtirOrders = async () => (await rpc('admin_atir_orders', {})) as AtirRow[]
export const adminAtirDeliver = (id: string, receipt: string) => run('admin_atir_deliver', { p_order: id, p_receipt: receipt || null })
export const adminAtirCancel = (id: string, reason: string) => run('admin_atir_cancel', { p_order: id, p_reason: reason })
export const adminAtirSave = (o: Omit<Offer, 'id'> & { id: string | null }) => run('admin_atir_save', { p_id: o.id, p_category: o.category, p_title: o.title, p_validity: o.validity, p_price: o.price_kes, p_once: o.once_a_day, p_active: o.active })
export const adminAtirStatus = () => call<{ missing: string[] }>('atir-pay', { action: 'status' }, 'The ATIR payment service did not answer')

// ---------- Requests for upgrades
export type Topic = 'city' | 'buildings' | 'transport' | 'account' | 'ai' | 'other'
export interface Wish { id: number; topic: Topic; body: string; status: 'new' | 'planned' | 'done' | 'declined'; answer: string | null; created_at: string; asker?: string }
export const sendWish = (topic: Topic, body: string) => run('send_upgrade_request', { p_topic: topic, p_body: body })
export const myWishes = async () => (await rpc('my_upgrade_requests', {})) as Wish[]
export const adminWishes = async () => (await rpc('admin_upgrade_requests', {})) as Wish[]
export const adminAnswerWish = (id: number, status: Wish['status'], answer: string) => run('admin_answer_request', { p_id: id, p_status: status, p_answer: answer })
/** Nairobi's weather now. If it can't be read, the city keeps the last weather it had. */
export const loadWeather = async () => { const r = await supabase.functions.invoke('city-weather'); if (!r.error && valid(r.data)) set({ weather: r.data }) }
