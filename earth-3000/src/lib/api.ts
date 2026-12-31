import type { Deed } from '../city/types'
import { get, set } from './store'
import { supabase } from './supabase'

const ok = <T,>(r: { data: T; error: { message: string } | null }): NonNullable<T> => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<T> }

export async function loadDeeds() {
  const all: Deed[] = []
  for (let from = 0; ; from += 1000) { const rows = ok(await supabase.from('city_buildings').select('id,price_credits,status,enterprise_id,display_name').order('id').range(from, from + 999)) as Deed[]; all.push(...rows); if (rows.length < 1000) break }
  set({ deeds: Object.fromEntries(all.map((d) => [d.id, d])) })
}
export async function loadMe() {
  const { data } = await supabase.auth.getSession(), user = data.session?.user
  if (!user) { set({ me: null }); return }
  const [city, card] = await Promise.all([supabase.rpc('my_city'), supabase.from('profiles').select('display_name,appearance').eq('id', user.id).single()])
  const c = ok(city) as any, p = ok(card) as any
  set({ me: { userId: user.id, displayName: p.display_name, appearance: p.appearance, isAdmin: c.is_admin, balance: Number(c.balance), buildings: c.buildings, enterprises: c.enterprises } })
}
export const refresh = () => Promise.all([loadDeeds(), loadMe()])

/** Asks the server whether the signed-in account may enter the city. */
export async function accessState(): Promise<'signed-out' | 'waiting' | 'in'> {
  const { data } = await supabase.auth.getSession(); if (!data.session) return 'signed-out'
  const r = await supabase.rpc('my_access'); if (r.error) throw new Error(r.error.message); return r.data === true ? 'in' : 'waiting'
}
export const signInOnly = async (email: string, password: string) => { const { error } = await supabase.auth.signInWithPassword({ email, password }); if (error) throw error }
export const cityOpen = async () => ok(await supabase.from('city_settings').select('public_open,opens_at').single()) as { public_open: boolean; opens_at: string }
export const adminSetOpen = async (open: boolean) => { const r = await supabase.rpc('admin_set_open', { p_open: open }); if (r.error) throw new Error(r.error.message) }
export const signIn = async (email: string, password: string) => { const { error } = await supabase.auth.signInWithPassword({ email, password }); if (error) throw error; await loadMe() }
export const signUp = async (email: string, password: string, display_name: string) => {
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { display_name }, emailRedirectTo: location.origin + location.pathname } }); if (error) throw error
  return !!data.session
}
export const signOut = async () => { await supabase.auth.signOut({ scope: 'local' }); set({ me: null, panel: null }) }
export const saveProfile = async (display_name: string, appearance: object) => { ok(await supabase.from('profiles').update({ display_name: display_name.trim(), appearance }).eq('id', get().me!.userId).select('id').single()); await loadMe() }

const rpc = async (fn: string, args: object) => ok(await supabase.rpc(fn, args))
export const buyBuilding = async (d: Deed, key: string, name: string | null, enterprise: string | null) => { await rpc('buy_building', { p_building: d.id, p_expected_price: d.price_credits, p_key: key, p_name: enterprise ? null : name, p_enterprise: enterprise }); await refresh() }
export const renameBuilding = async (id: string, name: string) => { const n = await rpc('rename_building', { p_building: id, p_name: name }); await refresh(); return Number(n) }
export const attachBuilding = async (id: string, enterprise: string | null) => { const r = await supabase.rpc('attach_building', { p_building: id, p_enterprise: enterprise }); if (r.error) throw new Error(r.error.message); await refresh() }
export const saveEnterprise = async (e: any) => { await rpc('save_enterprise', { p_id: e.id ?? null, p_name: e.name, p_tagline: e.tagline, p_description: e.description, p_category: e.category, p_website: e.website || null, p_starting_price_usd: e.starting_price_usd === '' ? null : Number(e.starting_price_usd), p_delivery_days: e.delivery_days === '' ? null : Number(e.delivery_days), p_listed: e.listed }); await refresh() }
export const listBusinesses = async () => ok(await supabase.from('enterprises').select('id,name,tagline,description,category,website,starting_price_usd,delivery_days').eq('listed', true).eq('suspended', false).order('name').limit(500)) as any[]
export const listStops = async () => ok(await supabase.from('travel_stops').select('*').order('name')) as { id: string; name: string; x: number; z: number }[]
export const listServices = async () => ok(await supabase.from('city_services').select('*').eq('active', true).order('price_credits')) as { id: string; name: string; description: string; price_credits: number }[]
export const ride = async (from: string, to: string, key: string) => { const n = await rpc('ride_deon_cub', { p_from: from, p_to: to, p_key: key }); await loadMe(); return Number(n) }
export const buyService = async (id: string, price: number, key: string) => { const r = await supabase.rpc('buy_service', { p_service: id, p_expected_price: price, p_key: key }); if (r.error) throw new Error(r.error.message); await loadMe() }
export const loadLedger = async () => ok(await supabase.from('wallet_ledger').select('id,amount,kind,reference,created_at').eq('user_id', get().me!.userId).order('id', { ascending: false }).limit(50)) as any[]
export const paymentsOpen = async () => (ok(await supabase.from('city_settings').select('payments_enabled,payment_mode').single()) as any) as { payments_enabled: boolean; payment_mode: string }
export const startTopup = async (usd: number) => { const { data, error } = await supabase.functions.invoke('topup-start', { body: { usd } }); if (error) { let m = 'The top-up could not start'; try { m = (await (error as any).context.json()).error ?? m } catch { /* keep the general message */ } throw new Error(m) } return data.url as string }
export const adminOverview = async () => (await rpc('admin_overview', {})) as any
export const adminSetBuilding = async (id: string, price: number, forSale: boolean) => { const r = await supabase.rpc('admin_set_building', { p_building: id, p_price: price, p_for_sale: forSale }); if (r.error) throw new Error(r.error.message); await loadDeeds() }
export const adminSuspend = async (id: string, suspended: boolean) => { const r = await supabase.rpc('admin_suspend_enterprise', { p_id: id, p_suspended: suspended }); if (r.error) throw new Error(r.error.message); await loadDeeds() }
