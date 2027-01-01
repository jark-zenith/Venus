import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, afterEach, describe, expect, it } from 'vitest'

import { CINEMA, CINEMA_HOST } from '../src/city/cinema'
import { SolidGrid } from '../src/city/collision'
import { parseCity } from '../src/city/data'
import { findStages } from '../src/city/stages'

const db = new PGlite()
const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b', O = '00000000-0000-4000-8000-00000000000f'
const key = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows
const as = async (role: string, uid = '') => { await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid}',true); set local role ${role}`) }
const root = () => db.exec('reset role')
const fails = async (sql: string, p: unknown[], re: RegExp) => { await db.exec('savepoint s'); await expect(db.query(sql, p)).rejects.toThrow(re); await db.exec('rollback to s') }
let b1: any, b2: any

const topUp = async (user: string, usd: number, txn: string) => {
  await root(); await db.exec(`update city_settings set payments_enabled=true, provider='test', seller_country='XX', charge_currency='USD', charge_minor_per_usd=100`)
  await as('service_role')
  const [t] = await q('select * from create_topup($1,$2)', [user, usd])
  const [r] = await q('select confirm_topup($1,$2,$3,$4,$5) r', [t.reference, txn, t.amount_minor, t.currency, t.mode])
  return { t, r: r.r }
}

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}', email_confirmed_at timestamptz default now(), created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`)
  for (const f of ['0001_city_core', '0002_city_seed', '0003_blueprint_landmarks', '0004_deon_industries', '0005_early_access', '0006_city_ai_and_mpesa', '0007_named_hosts', '0008_skyscrapers', '0009_owner_control', '0010_shared_login_and_profiles', '0011_launch_clock', '0012_welcome_coins', '0013_welcome_phone', '0014_offices_and_stages', '0015_admin_tools', '0016_welcome_20000', '0017_cinema', '0018_privacy_and_reports']) await db.exec(readFileSync(`supabase/migrations/${f}.sql`, 'utf8'))
  await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values ('${A}','a@x.test','{"display_name":"Amani"}'),('${B}','b@x.test','{"is_admin":true,"role":"admin"}'),('${O}','owner@x.test','{}')`)
  await db.exec(`insert into city_admins(user_id) values ('${O}'); update city_admins set unlimited=true; update city_settings set public_open=true, opens_at='2020-01-01'`)
  ;[b1, b2] = await q(`select id, price_credits from buildings where status='available' order by price_credits, id limit 2`)
}, 150000)
beforeEach(() => db.exec('begin').then(() => undefined))
afterEach(() => db.exec('rollback').then(() => undefined))

describe('wallet', () => {
  it('turns $1 into exactly 1,000 credits, once', async () => {
    const { t, r } = await topUp(A, 1, 'tx1')
    expect(r).toBe('paid')
    expect((await q('select confirm_topup($1,$2,$3,$4,$5) r', [t.reference, 'tx1', t.amount_minor, t.currency, t.mode]))[0].r).toBe('already_paid')
    await as('authenticated', A)
    expect(Number((await q('select balance from wallets'))[0].balance)).toBe(1000)
    expect(await q('select * from wallet_ledger')).toHaveLength(1)
  })
  it('holds a payment with the wrong amount, currency or mode for review', async () => {
    await topUp(A, 1, 'tx1')
    for (const [amt, cur, mode] of [[1, 'USD', 'test'], [500, 'KES', 'test'], [500, 'USD', 'live']] as const) {
      const [t] = await q('select * from create_topup($1,5)', [A])
      expect((await q('select confirm_topup($1,$2,$3,$4,$5) r', [t.reference, 'x' + cur + mode, amt, cur, mode]))[0].r).toBe('review')
    }
    await root(); expect(Number((await q('select balance from wallets where user_id=$1', [A]))[0].balance)).toBe(1000)
  })
  it('keeps top-ups closed until the owner enables payments', async () => {
    await as('service_role'); await fails('select create_topup($1,1)', [A], /not open yet/)
  })
  it('gives players no way to create credits or edit the ledger', async () => {
    await topUp(A, 5, 'tx1'); await as('authenticated', A)
    await fails('update wallets set balance=999999', [], /permission denied/)
    await fails(`insert into wallet_ledger(user_id,amount,kind,reference,idempotency_key) values ($1,5000,'topup','x','x')`, [A], /permission denied/)
    await fails(`select confirm_topup('x','x',1,'USD','test')`, [], /permission denied/)
    await fails('select create_topup($1,1)', [A], /permission denied/)
    await fails('update city_settings set payments_enabled=true', [], /permission denied/)
    await root(); await fails('update wallet_ledger set amount=1', [], /cannot be changed/); await fails('delete from wallet_ledger', [], /cannot be changed/)
  })
  it('hides wallets from other players', async () => {
    await topUp(A, 5, 'tx1'); await as('authenticated', B)
    expect(await q('select * from wallet_ledger')).toHaveLength(0); expect(await q('select * from topups')).toHaveLength(0)
    expect(await q('select user_id from wallets')).toEqual([{ user_id: B }])
  })
})

describe('buildings', () => {
  it('sells once, charges the server price, and ignores a repeated click', async () => {
    await topUp(A, 100, 'a'); await topUp(B, 100, 'b'); await as('authenticated', A)
    await fails('select buy_building($1,1,$2)', [b1.id, key(1)], /price has changed/)
    for (let i = 0; i < 2; i++) await q('select buy_building($1,$2,$3,$4)', [b1.id, b1.price_credits, key(1), 'Amani House'])
    expect(Number((await q('select balance from wallets'))[0].balance)).toBe(100000 - Number(b1.price_credits))
    await as('authenticated', B)
    await fails('select buy_building($1,$2,$3)', [b1.id, b1.price_credits, key(2)], /not for sale/)
    await fails(`select rename_building($1,'Mine now')`, [b1.id], /do not own/)
    await as('authenticated', B); expect((await q('select display_name,status from city_buildings where id=$1', [b1.id]))[0]).toEqual({ display_name: 'Amani House', status: 'owned' })
    await fails('select owner_id from buildings', [], /permission denied/)
  })
  it('refuses a purchase without enough credits, leaving nothing behind', async () => {
    await as('authenticated', A); await fails('select buy_building($1,$2,$3)', [b1.id, b1.price_credits, key(1)], /Not enough/)
    expect((await q('select status from buildings where id=$1', [b1.id]))[0].status).toBe('available')
  })
  it('never sells landmarks and protects the owner brands', async () => {
    await topUp(A, 500, 'a'); await as('authenticated', A)
    await fails(`select buy_building('venus-tower',500000,$1)`, [key(1)], /not for sale/)
    await fails('select buy_building($1,$2,$3,$4)', [b1.id, b1.price_credits, key(1), 'Pruden  Technologies'], /reserved/)
  })
  it('renames an enterprise on every building and asset it holds', async () => {
    await topUp(A, 100, 'a'); await as('authenticated', A)
    const [{ id }] = await q(`select save_enterprise(null,'Kijani Studio','','','design',null,10,3,true) id`)
    await q('select buy_building($1,$2,$3,null,$4)', [b1.id, b1.price_credits, key(1), id])
    await q('select buy_building($1,$2,$3,null,$4)', [b2.id, b2.price_credits, key(2), id])
    await root(); await q(`insert into city_assets(kind,enterprise_id) values ('billboard',$1)`, [id]); await as('authenticated', A)
    expect((await q(`select rename_building($1,'Kijani Group') n`, [b1.id]))[0].n).toBe(3)
    await as('authenticated', B)
    expect(await q('select display_name from city_buildings where enterprise_id=$1', [id])).toEqual([{ display_name: 'Kijani Group' }, { display_name: 'Kijani Group' }])
    expect((await q('select display_name from city_asset_labels where enterprise_id=$1', [id]))[0].display_name).toBe('Kijani Group')
    expect((await q('select name from enterprises where id=$1', [id]))[0].name).toBe('Kijani Group')
  })
})

describe('accounts', () => {
  it('never grants admin from sign-up details', async () => {
    await as('authenticated', B)
    expect((await q('select my_city() c'))[0].c.is_admin).toBe(false)
    await fails('insert into city_admins(user_id) values ($1)', [B], /permission denied/)
    await fails('select admin_overview()', [], /owner access only/)
    await fails('select admin_set_building($1,1,true)', [b1.id], /owner access only/)
    await as('authenticated', O); expect((await q('select admin_overview() o'))[0].o.players).toBe(3)
  })
  it('keeps private settings private and cards editable only by their player', async () => {
    await as('authenticated', B)
    expect(await q('select user_id from profile_private')).toEqual([{ user_id: B }])
    await q(`update profiles set display_name='Hacked' where id=$1`, [A]); await root()
    expect((await q('select display_name from profiles where id=$1', [A]))[0].display_name).toBe('Amani')
    await as('anon'); await fails('select * from profiles', [], /permission denied/); await fails('select my_city()', [], /permission denied/)
  })
  it('lets only the owner of a business edit it, and hides suspended ones', async () => {
    await as('authenticated', A); const [{ id }] = await q(`select save_enterprise(null,'Kijani Studio','','','design',null,10,3,true) id`)
    await as('authenticated', B); await fails(`select save_enterprise($1,'Stolen','','','design',null,1,1,true)`, [id], /not found/)
    await fails(`select save_enterprise(null,'kijani studio','','','design',null,1,1,true)`, [], /taken/)
    await as('authenticated', O); await q('select admin_suspend_enterprise($1,true)', [id])
    await as('authenticated', B); expect(await q('select id from enterprises')).toHaveLength(0)
  })
})

describe('early access', () => {
  const mine = async (id: string) => { await as('authenticated', id); return (await q('select my_access() a'))[0].a }
  const shut = (opens = '2020-01-01') => db.exec(`reset role; update city_settings set public_open=false, opens_at='${opens}'`)
  it('lets in only the owner and confirmed, listed testers', async () => {
    await shut(); await db.exec(`insert into city_access(email) values ('a@x.test')`)
    expect([await mine(A), await mine(B), await mine(O)]).toEqual([true, false, true])
    expect(await q('select is_admin from (select (my_city()->>\'is_admin\')::boolean is_admin) x')).toEqual([{ is_admin: true }])
    await as('authenticated', A); expect((await q('select my_city() c'))[0].c.is_admin).toBe(false); expect((await q('select id from buildings limit 1')).length).toBe(1)
    await root(); await db.exec(`update auth.users set email_confirmed_at=null where id='${A}'`); expect(await mine(A)).toBe(false)
  })
  it('gives everyone else nothing: no records, no actions, no list', async () => {
    await shut(); await as('authenticated', B)
    for (const t of ['buildings', 'city_buildings', 'travel_stops', 'city_services', 'enterprises', 'city_assets']) expect(await q(`select id from ${t} limit 1`), t).toHaveLength(0)
    await fails(`select save_enterprise(null,'Kijani','','','design',null,1,1,true)`, [], /not open yet/)
    await fails(`select ride_deon_cub('venus-tower','tech-house',$1)`, [key(1)], /not open yet/)
    await fails('select * from city_access', [], /permission denied/); await fails(`insert into city_access(email) values ('b@x.test')`, [], /permission denied/); await fails('update city_settings set public_open=true', [], /permission denied/)
    await fails('select admin_set_open(true)', [], /owner access only/)
    await as('anon'); await fails('select my_access()', [], /permission denied/); expect(await q('select id from buildings limit 1')).toHaveLength(0)
  })
  it('never opens before the countdown ends, even if the owner opens it early', async () => {
    await shut('2999-01-01'); await as('authenticated', O); await q('select admin_set_open(true)'); expect(await mine(B)).toBe(false)
    await root(); await db.exec(`update city_settings set opens_at='2020-01-01'`); expect(await mine(B)).toBe(true)
  })
})

describe('welcome coins', () => {
  const V = (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`, join = (n: number, u: string) => q('insert into identity_links(venus_user_id,user_id) values ($1,$2)', [V(n), u])
  const has = async (u: string) => { await root(); return Number((await q('select balance from wallets where user_id=$1', [u]))[0].balance) }
  const claim = async (u: string, phone: string, venus = V(1)) => (await q('select claim_welcome_coins($1,$2,$3) r', [u, phone, venus]))[0].r
  it('tops up players who had the old gift by 18,000, once, however often it runs', async () => {
    const sql = readFileSync('supabase/migrations/0016_welcome_20000.sql', 'utf8'), top = sql.slice(sql.indexOf('insert into public.wallet_ledger (user_id, amount, kind, reference, idempotency_key, note)\nselect')); await root()
    await q(`insert into wallet_ledger(user_id,amount,kind,reference,idempotency_key,note) values ($1::uuid,2000,'grant','welcome','welcome:'||$1::text,'Welcome gift')`, [A]); await as('service_role'); await claim(B, '0712345999', V(3)); await root()
    for (let i = 0; i < 3; i++) await db.exec(top); expect(await has(A)).toBe(20000); expect(await has(B)).toBe(20000)
  })
  it('does not grant coins when a Venus Work account is linked', async () => {
    await as('service_role'); await join(1, A); expect(await has(A)).toBe(0)
    await as('authenticated', A); expect((await q('select my_welcome() w'))[0].w).toMatchObject({ claimed: false, owner: false })
  })
  it('gives 20,000 coins once a verified Kenyan number claims them, and never again for that number', async () => {
    await as('service_role'); await join(1, A)
    expect(await claim(A, '0712 345 678')).toEqual({ status: 'granted' })
    expect(await claim(A, '+254712345678')).toEqual({ status: 'already' })
    expect(await has(A)).toBe(20000)
    await as('authenticated', A); expect(await q('select kind, note, amount::int from wallet_ledger')).toEqual([{ kind: 'grant', note: 'Welcome gift', amount: 20000 }]); expect((await q('select my_wallet() w'))[0].w).toMatchObject({ balance: 20000, granted: 20000, topped_up: 0 }); expect((await q('select my_welcome() w'))[0].w.claimed).toBe(true)
    await as('service_role'); await join(2, B)
    expect(await claim(B, '254712345678', V(2))).toEqual({ status: 'phone_used' }); expect(await has(B)).toBe(0)
  })
  it('keeps the phone used after the first account is deleted', async () => {
    const C = '00000000-0000-4000-8000-00000000000c'
    await as('service_role'); await join(1, A); expect(await claim(A, '0112345678')).toEqual({ status: 'granted' })
    await root(); await q('update welcome_grants set user_id=null where user_id=$1', [A])
    await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values ('${C}','c@x.test','{"display_name":"Ciku"}')`)
    await as('service_role'); await join(5, C); expect(await claim(C, '+254112345678', V(5))).toEqual({ status: 'phone_used' }); expect(await has(C)).toBe(0)
  })
  it('does not claw back coins that were already granted before a phone was required', async () => {
    await root(); await q(`insert into wallet_ledger(user_id,amount,kind,reference,idempotency_key,note) values ($1::uuid,2000,'grant','welcome','welcome:'||$1::text,'Welcome gift')`, [B])
    await q(`insert into welcome_grants(user_id,legacy) values ($1,true)`, [B])
    await as('service_role'); expect(await claim(B, '0700111222', V(8))).toEqual({ status: 'already' }); expect(await has(B)).toBe(2000)
    expect((await q('select phone_e164 from welcome_grants where user_id=$1', [B]))[0].phone_e164).toBe('+254700111222')
  })
  it('normalises Kenyan mobiles and rejects other numbers', async () => {
    await root()
    expect((await q(`select private.normalize_ke_phone('0712 345 678') a, private.normalize_ke_phone('254112345678') b, private.normalize_ke_phone('712345678') c`))[0]).toEqual({ a: '+254712345678', b: '+254112345678', c: '+254712345678' })
    expect((await q(`select private.normalize_ke_phone('0201234567') n`))[0].n).toBeNull()
    await as('service_role'); await fails(`select claim_welcome_coins($1,'0201234567')`, [A], /Kenyan mobile/)
  })
  it('gives nothing to the unlimited owner, and players cannot give it to themselves', async () => {
    await as('service_role'); await join(3, O); expect(await claim(O, '0712345678', V(3))).toEqual({ status: 'owner' }); await root(); expect(await q('select 1 from wallet_ledger where user_id=$1', [O])).toHaveLength(0)
    await as('authenticated', B); await fails('insert into identity_links(venus_user_id,user_id) values ($1,$2)', [V(4), B], /permission denied/)
    await fails(`select claim_welcome_coins($1,'0712345678')`, [B], /permission denied/); await fails('select * from welcome_grants', [], /permission denied/); expect(await has(B)).toBe(0)
    await as('anon'); await fails(`select claim_welcome_coins($1,'0712345678')`, [B], /permission denied/)
  })
})

describe('launch clock', () => {
  const read = async (role: string, uid = '') => { await as(role, uid); return (await q('select city_launch() l'))[0].l }
  const settings = (open: boolean, at: string) => db.exec(`reset role; update city_settings set public_open=${open}, opens_at=${at}`)
  it('gives guests the server time and stays shut until the exact opening time', async () => {
    await settings(true, `'2999-01-01'`); const l = await read('anon')
    expect(l.open).toBe(false); expect(l.opens_at).toBe(Date.UTC(2999, 0, 1)); expect(Math.abs(l.now - Date.now())).toBeLessThan(60_000)
    await settings(true, `now() + interval '1 millisecond'`); expect((await read('anon')).open).toBe(false); expect((await q('select id from buildings limit 1'))).toHaveLength(0)
    await settings(true, 'now()'); expect((await read('anon')).open).toBe(true); expect(await mine(B)).toBe(true)
  })
  it('stays shut after midnight if the owner has not opened the city, and opens nothing by being read', async () => {
    await settings(false, `'2020-01-01'`); expect((await read('anon')).open).toBe(false); expect((await read('authenticated', B)).open).toBe(false); expect(await mine(B)).toBe(false); expect(await mine(O)).toBe(true)
  })
  it('gives guests no records or actions after opening', async () => {
    await settings(true, `'2020-01-01'`); await as('anon')
    // Either refused outright or an empty list. Never a row.
    for (const t of ['buildings', 'city_buildings', 'travel_stops', 'enterprises']) {
      await db.exec('savepoint s'); let rows: unknown[] = []
      try { rows = await q(`select id from ${t} limit 1`) } catch (e) { expect(String(e)).toMatch(/permission denied/); await db.exec('rollback to s') }
      expect(rows, t).toHaveLength(0)
    }
    await fails(`select buy_service('sky-deck',250,$1)`, [key(1)], /permission denied/); await fails('update city_settings set public_open=true', [], /permission denied/)
  })
  const mine = async (id: string) => { await as('authenticated', id); return (await q('select my_access() a'))[0].a }
})

describe('city data and database', () => {
  it('agree on every building and stop', async () => {
    const city = JSON.parse(readFileSync('public/city/district.json', 'utf8'))
    const ids = [...city.buildings.filter((b: any) => b.c).map((b: any) => b.i), ...city.landmarks.map((l: any) => l.i)].sort()
    expect((await q('select id from buildings')).map((r) => r.id).sort()).toEqual(ids)
    for (const l of city.landmarks) { const [s] = await q('select x, z from travel_stops where id=$1', [l.i]); expect(Math.hypot(s.x - l.x, s.z - l.z)).toBeLessThan(l.r + 12) }
  })
})

describe('services and Deon Cubs', () => {
  it('charges the server fare once', async () => {
    await topUp(A, 1, 'a'); await as('authenticated', A)
    const [{ f }] = await q(`select deon_cub_fare('venus-tower','tech-house') f`)
    for (let i = 0; i < 2; i++) await q(`select ride_deon_cub('venus-tower','tech-house',$1)`, [key(5)])
    await q(`select buy_service('sky-deck',250,$1)`, [key(6)])
    expect(Number((await q('select balance from wallets'))[0].balance)).toBe(1000 - Number(f) - 250)
    await fails(`select ride_deon_cub('venus-tower','venus-tower',$1)`, [key(7)], /two different/)
    await fails(`select buy_service('sky-deck',250,$1)`, [key(5)], /already used/)
  })
})

describe('city AI', () => {
  it('shows hosts to visitors but never their prompts or voice IDs', async () => {
    await as('authenticated', A); expect(await q('select id,name,role,greeting,voice_ready from city_agents')).toHaveLength(9)
    for (const c of ['persona', 'elevenlabs_agent_id', 'voice_id']) await fails(`select ${c} from city_agents`, [], /permission denied/)
    await fails(`update city_agents set name='x'`, [], /permission denied/)
    await fails('select * from city_ai_usage', [], /permission denied/); await fails('select take_ai_turn($1,$2)', [A, 'chat'], /permission denied/); await fails('select city_facts()', [], /permission denied/)
  })
  it('has a host for every landmark', async () => {
    await root(); const { LANDMARK_NAMES } = await import('../src/scene/landmarks')
    expect((await q('select id from city_agents')).map((r) => r.id).sort()).toEqual(['guide', ...Object.keys(LANDMARK_NAMES).map((k) => (k === CINEMA ? CINEMA_HOST : k))].sort())
  })
  it('stops at the personal and the city-wide daily limit', async () => {
    await root(); await db.exec('update city_settings set ai_chats_per_day=2, ai_city_chats_per_day=3, ai_calls_per_day=1'); await as('service_role')
    const turn = async (u: string, k = 'chat') => (await q('select take_ai_turn($1,$2) r', [u, k]))[0].r
    expect([await turn(A), await turn(A), await turn(A)]).toEqual(['ok', 'ok', 'your_limit'])
    expect([await turn(B), await turn(B)]).toEqual(['ok', 'city_limit'])
    expect([await turn(A, 'call'), await turn(A, 'call')]).toEqual(['ok', 'your_limit'])
    await root(); await db.exec('update city_settings set public_open=false'); await as('service_role'); expect(await turn(A)).toBe('no_access')
  })
  it('gives the hosts current facts and no player details', async () => {
    await as('service_role'); const [{ f }] = await q('select city_facts() f')
    expect(f.hosts).toHaveLength(9); expect(f.topups_open).toBe(false); expect(f.cub_stops.length).toBeGreaterThan(3); expect(JSON.stringify(f)).not.toMatch(/Amani|x\.test/)
  })
})

describe('M-Pesa top-ups', () => {
  const open = async () => { await root(); await db.exec(`update city_settings set payments_enabled=true, provider='mpesa', seller_country='KE', charge_currency='KES', charge_minor_per_usd=1, payment_mode='test'`); await as('service_role') }
  const start = async (usd = 3, rate = 129.31) => (await q('select * from create_mpesa_topup($1,$2,$3,$4)', [A, usd, rate, '5678']))[0]
  const finish = async (ref: string, checkout: string, paid: boolean, receipt: string, kes: number) => (await q('select finish_mpesa_topup($1,$2,$3,$4,$5) r', [ref, checkout, paid, receipt, kes]))[0].r
  const balance = async () => { await root(); const b = Number((await q('select balance from wallets where user_id=$1', [A]))[0].balance); await as('service_role'); return b }
  it('stays closed until the owner opens M-Pesa', async () => { await as('service_role'); await fails('select create_mpesa_topup($1,1,130,$2)', [A, '5678'], /not open yet/) })
  it('charges whole shillings, rounded up, and credits exactly once', async () => {
    await open(); const t = await start(); expect(Number(t.amount_minor)).toBe(38800); expect(t.currency).toBe('KES')
    await q('select save_mpesa_request($1,$2)', [t.reference, 'ws_1'])
    expect(await finish(t.reference, 'ws_1', true, 'ABC123', 388)).toBe('paid'); expect(await finish(t.reference, 'ws_1', true, 'ABC123', 388)).toBe('already_paid'); expect(await balance()).toBe(3000)
  })
  it('gives nothing for a wrong amount, a missing receipt, another checkout or a cancelled prompt', async () => {
    await open()
    const next = async () => { await root(); await db.exec(`update topups set created_at = now() - interval '5 minutes'`); await as('service_role'); const t = await start(); await q('select save_mpesa_request($1,$2)', [t.reference, 'ws_' + t.reference]); return t.reference }
    let r = await next(); expect(await finish(r, 'ws_' + r, true, 'R1', 1)).toBe('review')
    r = await next(); expect(await finish(r, 'ws_' + r, true, '', 388)).toBe('review')
    r = await next(); expect(await finish(r, 'other', true, 'R3', 388)).toBe('unknown'); expect(await finish(r, 'ws_' + r, false, '', 0)).toBe('failed')
    expect(await balance()).toBe(0)
  })
  it('allows one waiting prompt at a time and refuses a broken rate', async () => {
    await open(); await fails('select create_mpesa_topup($1,1,1.2,$2)', [A, '5678'], /exchange rate/); await start(); await fails('select create_mpesa_topup($1,1,130,$2)', [A, '5678'], /already waiting/)
  })
  it('cannot be called by players', async () => { await open(); await as('authenticated', A); await fails('select create_mpesa_topup($1,1,130,$2)', [A, '5678'], /permission denied/); await fails(`select finish_mpesa_topup('x','x',true,'x',1)`, [], /permission denied/) })
})

describe('the owner', () => {
  const owner = () => as('authenticated', O)
  it('has an unlimited pass: purchases are recorded, the wallet is untouched, repeats are harmless', async () => {
    await owner(); const me = (await q('select my_city() c'))[0].c; expect(me.unlimited).toBe(true); expect(Number(me.balance)).toBe(0)
    for (let i = 0; i < 2; i++) await q('select buy_service(id, price_credits, $1) from city_services limit 1', [key(900)])
    await q('select buy_building($1,$2,$3)', [b1.id, b1.price_credits, key(901)])
    await root(); expect(await q('select kind, unlimited from purchases where user_id=$1 order by kind', [O])).toEqual([{ kind: 'building', unlimited: true }, { kind: 'service', unlimited: true }])
    expect(await q('select 1 from wallet_ledger where user_id=$1', [O])).toHaveLength(0); expect((await q('select owner_id from buildings where id=$1', [b1.id]))[0].owner_id).toBe(O)
  })
  it('is never unlimited by asking', async () => {
    await as('authenticated', A); expect((await q('select my_city() c'))[0].c.unlimited).toBe(false)
    await fails('update city_admins set unlimited=true', [], /permission denied/); await fails('select private.is_unlimited($1)', [A], /permission denied/)
  })
  it('gives coins with a reason, once per click, in the ledger and the log', async () => {
    await owner(); for (let i = 0; i < 2; i++) expect(Number((await q('select admin_grant_coins($1,5000,$2,$3) n', [A, 'Testing coins', key(902)]))[0].n)).toBe(5000)
    await fails('select admin_grant_coins($1,5000,$2,$3)', [A, '', key(903)], /reason/); await fails('select admin_grant_coins($1,-5,$2,$3)', [A, 'Take away', key(904)], /between 1/)
    await as('authenticated', A); expect(await q('select kind, note, amount::int from wallet_ledger')).toEqual([{ kind: 'grant', note: 'Testing coins', amount: 5000 }])
    await root(); expect(await q(`select 1 from admin_log where action='grant_coins'`)).toHaveLength(1)
  })
  it('locks and activates accounts, but never its own', async () => {
    await owner(); await q('select admin_lock_account($1,true,$2)', [A, 'Broke the rules']); await fails('select admin_lock_account($1,true,$2)', [O, 'Mistake'], /cannot be locked/)
    await as('authenticated', A); expect((await q('select my_access() a, my_lock() l'))[0]).toEqual({ a: false, l: 'Broke the rules' }); expect(await q('select * from city_buildings limit 1')).toHaveLength(0)
    await fails('select buy_building($1,$2,$3)', [b1.id, b1.price_credits, key(905)], /locked/)
    await owner(); await q('select admin_lock_account($1,false)', [A]); await as('authenticated', A); expect((await q('select my_access() a'))[0].a).toBe(true)
  })
  it('locks buildings, closes roads and sets prices', async () => {
    await topUp(A, 500, 'big'); await owner(); await q('select admin_lock_building($1,true)', [b1.id]); await q(`select admin_lock_building('venus-tower',true)`); await q(`select admin_close_road('r12',true,'Repairs')`); await q('select admin_set_service(id, 77, true) from city_services limit 1')
    await as('authenticated', A); expect((await q('select locked from city_buildings where id=$1', [b1.id]))[0].locked).toBe(true); expect(await q('select road_id from road_closures')).toEqual([{ road_id: 'r12' }]); expect(await q('select landmark_id from landmark_locks')).toHaveLength(1)
    await fails('select buy_building($1,$2,$3)', [b1.id, b1.price_credits, key(906)], /locked/)
    await owner(); await q('select admin_lock_building($1,false)', [b1.id]); await q(`select admin_close_road('r12',false)`); await as('authenticated', A); await q('select buy_building($1,$2,$3)', [b1.id, b1.price_credits, key(907)])
  })
  it('alone can use the control room', async () => {
    await as('authenticated', A)
    for (const s of [`admin_users('')`, `admin_grant_coins('${A}',5,'free coins','${key(908)}')`, `admin_lock_account('${B}',true,'spite')`, `admin_lock_building('${b1.id}',true)`, `admin_close_road('r1',true)`, `admin_set_service('x',1,true)`, 'admin_building_owners()', 'admin_recent_actions()']) await fails(`select ${s}`, [], /City owner access only/)
    await as('anon'); await fails(`select admin_users('')`, [], /permission denied/)
  })
  it('takes M-Pesa only', async () => { await root(); await fails(`update city_settings set provider='paystack'`, [], /mpesa_only/) })
})

describe('shared login', () => {
  const V = '20000000-0000-4000-8000-00000000000a', plan = async (e: string, v = V) => (await q('select login_plan($1,$2) p', [v, e]))[0].p
  const closed = async () => { await root(); await db.exec(`update city_settings set public_open=false; delete from city_access; insert into city_access(email) values ('a@x.test'),('new@x.test')`); await as('service_role') }
  it('creates, claims or turns away, and remembers the link', async () => {
    await closed(); expect((await plan('new@x.test')).plan).toBe('create'); expect((await plan('stranger@x.test')).plan).toBe('waiting'); expect((await plan('b@x.test')).plan).toBe('waiting')
    expect(await plan('A@x.test')).toMatchObject({ plan: 'claim', user_id: A }); await q('insert into identity_links(venus_user_id,user_id) values ($1,$2)', [V, A])
    expect(await plan('changed@x.test')).toMatchObject({ plan: 'linked', user_id: A, email: 'a@x.test', is_admin: false }); expect((await plan('a@x.test', B)).plan).toBe('refused')
  })
  it('never gives the owner account to a matching email', async () => {
    await closed(); expect((await plan('owner@x.test')).plan).toBe('refused'); await q('insert into identity_links(venus_user_id,user_id) values ($1,$2)', [V, O]); expect(await plan('owner@x.test')).toMatchObject({ plan: 'linked', is_admin: true })
  })
  it('keeps locked accounts out', async () => { await closed(); await q('insert into identity_links(venus_user_id,user_id) values ($1,$2)', [V, A]); await root(); await q(`insert into account_locks(user_id,reason,locked_by) values ($1,'Rules',$2)`, [A, O]); await as('service_role'); expect(await plan('a@x.test')).toEqual({ plan: 'waiting', locked: true }) })
  it('is out of reach of Users', async () => { await as('authenticated', A); await fails('select login_plan($1,$2)', [V, 'owner@x.test'], /permission denied/); await fails('select * from identity_links', [], /permission denied/); await fails('insert into identity_links(venus_user_id,user_id) values ($1,$2)', [V, O], /permission denied/) })
})
describe('profiles', () => {
  it('saves a profile, keeps usernames unique and protects reserved names', async () => {
    await as('authenticated', A); await q(`select save_profile('Amani O','Amani_1','Designer','ke',true,'{"news":false}')`); const p = (await q('select my_profile() p'))[0].p
    expect(p).toMatchObject({ username: 'amani_1', bio: 'Designer', country: 'KE', status: 'Active', preferences: { news: false }, stats: { buildings: 0 } })
    await fails(`select save_profile('Amani','venuscity','','',true,'{}')`, [], /reserved/); await fails(`select save_profile('Amani','a b','','',true,'{}')`, [], /username/)
    await as('authenticated', B); await fails(`select save_profile('Bee','amani_1','','',true,'{}')`, [], /taken/)
  })
  it('hides a private profile, except from the owner', async () => {
    await as('authenticated', A); await q(`select save_profile('Amani','amani','Shh','',false,'{}')`); const see = () => q('select bio from profiles where id=$1', [A])
    await as('authenticated', B); expect(await see()).toHaveLength(0); await as('authenticated', O); expect(await see()).toHaveLength(1)
  })
  it('accepts a picture only from the User\'s own folder', async () => { await as('authenticated', A); await q('select set_avatar($1)', [`${A}/me.webp`]); await fails('select set_avatar($1)', [`${B}/me.webp`], /not accepted/); await fails('select set_avatar($1)', [`${A}/../x.webp`], /not accepted/) })
  it('adds up the wallet from the ledger', async () => {
    await topUp(A, 5, 'sum1'); await as('authenticated', O); await q('select admin_grant_coins($1,300,$2,$3)', [A, 'Thanks', key(950)]); await as('authenticated', A); await q('select buy_service(id, price_credits, $1) from city_services where price_credits < 5000 limit 1', [key(951)])
    const w = (await q('select my_wallet() w'))[0].w; expect(w).toMatchObject({ topped_up: 5000, granted: 300 }); expect(w.spent).toBeGreaterThan(0); expect(w.balance).toBe(5300 - w.spent)
  })
})

describe('offices for rent', () => {
  const N = (r: any[]) => Number(r[0].n), coins = async (u: string) => { await root(); return N(await q('select balance n from wallets where user_id=$1', [u])) }
  const rent = (office: string, n: number, name = 'Amani Studio', price = 50) => q('select rent_office($1,$2,$3,$4,$5) r', [b1.id, office, price, name, key(n)])
  /** B owns the building, A has coins. */
  const ready = async () => { await topUp(B, 100, 'txb'); await topUp(A, 1, 'txa'); await as('authenticated', B); await q('select buy_building($1,$2,$3)', [b1.id, b1.price_credits, key(900)]) }
  it('moves the rent from the tenant to the owner, once, and creates no coins', async () => {
    await ready(); const a = await coins(A), b = await coins(B); await as('authenticated', A); const [first] = await rent('3-2', 1), [again] = await rent('3-2', 1); expect(again.r).toEqual(first.r)
    expect(await coins(A)).toBe(a - 50); expect(await coins(B)).toBe(b + 50); expect(N(await q('select sum(w.balance - coalesce(l.s, 0)) n from wallets w left join (select user_id, sum(amount) s from wallet_ledger group by 1) l using (user_id)'))).toBe(0)
    await as('authenticated', B); const [{ r }] = await q('select office_board($1) r', [b1.id]); expect(r).toMatchObject({ owned: true, mine: true, letting: true, rent: 50 }); expect(r.offices).toMatchObject([{ office: '3-2', name: 'Amani Studio', mine: false }]); expect(JSON.stringify(r)).not.toContain(A)
  })
  it('refuses the wrong price, a taken office, your own building, an unowned one and silly numbers', async () => {
    await as('authenticated', A); await fails('select rent_office($1,$2,$3,$4,$5)', [b2.id, '1-1', 50, 'Amani', key(1)], /no owner yet/)
    await ready(); await as('authenticated', A); const no = (o: string, p: number, n: string, re: RegExp) => fails('select rent_office($1,$2,$3,$4,$5)', [b1.id, o, p, n, key(77)], re)
    await no('1-1', 1, 'Amani', /rent has changed/); await no('0-1', 50, 'Amani', /Choose an office/); await no('1-17', 50, 'Amani', /Choose an office/); await no('1-1', 50, '<b>', /characters/); await no('1-1', 50, 'VenusHQ', /./)
    await rent('1-1', 2); await as('authenticated', B); await no('1-2', 50, 'Mine', /own building/); await topUp(O, 1, 'txo'); await as('authenticated', O); await no('1-1', 50, 'Owner', /already rented/)
  })
  it('refuses a tenant without enough coins, and more than three offices', async () => {
    await ready(); await root(); await db.exec(`update public.buildings set office_rent=1000 where id='${b1.id}'`); await as('authenticated', A); await rent('1-1', 3, 'Amani', 1000); await fails('select rent_office($1,$2,$3,$4,$5)', [b1.id, '1-2', 1000, 'Amani', key(4)], /Not enough Venus Coins/)
    await root(); await db.exec(`update public.buildings set office_rent=10 where id='${b1.id}'`); await topUp(A, 1, 'txa2'); await as('authenticated', A); await rent('1-2', 5, 'Amani', 10); await rent('1-3', 6, 'Amani', 10); await fails('select rent_office($1,$2,$3,$4,$5)', [b1.id, '1-4', 10, 'Amani', key(7)], /up to 3 offices/); await rent('1-3', 8, 'Amani', 10)
    expect((await q('select * from my_offices()')).length).toBe(3); 
  })
  it('adds 30 days to a running let, stops at 60 days ahead, and frees the office when it runs out', async () => {
    await ready(); await as('authenticated', A); await rent('2-1', 1); await rent('2-1', 2); await rent('2-1', 3); await fails('select rent_office($1,$2,$3,$4,$5)', [b1.id, '2-1', 50, 'Amani', key(4)], /60 days ahead/)
    await root(); expect(N(await q(`select round(extract(epoch from ends_at - now()) / 86400) n from office_lets`))).toBe(90); await db.exec(`update office_lets set ends_at = now() - interval '1 day'`)
    await as('authenticated', B); expect((await q('select office_board($1) r', [b1.id]))[0].r.offices).toEqual([]); await as('authenticated', A); await rent('2-1', 5, 'New name')
  })
  it('lets only the owner set the rent or stop renting', async () => {
    await ready(); await as('authenticated', A); await fails('select set_office_rent($1,100,true)', [b1.id], /do not own/); await fails(`update buildings set office_rent=10`, [], /permission denied/)
    await as('authenticated', B); await fails('select set_office_rent($1,1001,true)', [b1.id], /between 10/); await q('select set_office_rent($1,120,false)', [b1.id]); await as('authenticated', A); await fails('select rent_office($1,$2,$3,$4,$5)', [b1.id, '1-1', 120, 'Amani', key(1)], /not renting/)
  })
  it('pays nothing out when the unlimited pass rents, so no coins appear', async () => { await ready(); const b = await coins(B); await as('authenticated', O); await rent('4-4', 1, 'City desk'); expect(await coins(B)).toBe(b) })
  it('hides the lets from guests and from direct reading', async () => { await as('anon'); await fails('select office_board($1)', [b1.id], /permission denied/); await fails('select * from office_lets', [], /permission denied/); await as('authenticated', A); await fails('select * from office_lets', [], /permission denied/); await fails('select office_rent, owner_id from buildings', [], /permission denied/) })
  it('offers every stage in the city as a ride stop, in the same place', async () => {
    const city = parseCity(JSON.parse(readFileSync('public/city/district.json', 'utf8'))), stages = findStages(city, new SolidGrid(city.buildings)), rows = await q(`select * from travel_stops where id like 'stage-%'`); expect(rows.length).toBe(stages.length)
    for (const s of stages) { const r = rows.find((x) => x.id === s.id); expect(r.name).toBe(s.name); expect(r.x).toBeCloseTo(s.x, 0); expect(r.z).toBeCloseTo(s.z, 0) }
  })
})

describe('the control room tools', () => {
  const calls: [string, unknown[]][] = [["select admin_set_notice('Hello')", []], ['select admin_today()', []], ['select admin_user_detail($1)', [A]], ['select * from admin_offices()', []], ["select admin_end_let('x','1-1','because')", []]]
  it('refuse everyone but the owner', async () => { await as('authenticated', A); for (const [s, p] of calls) await fails(s, p, /owner|admin|allowed/i); await as('anon'); for (const [s, p] of calls) await fails(s, p, /permission denied/) })
  it('show a notice to guests, and only plain text', async () => {
    await as('authenticated', O); await q("select admin_set_notice('Road works on 5th Avenue')"); await fails("select admin_set_notice('<script>')", [], /plain characters/); await as('anon'); expect((await q('select body from city_notice'))[0].body).toBe('Road works on 5th Avenue'); await fails("update city_notice set body='x'", [], /permission denied/)
  })
  it('show one User in full, list lets and end one, and log it', async () => {
    await topUp(B, 100, 'txb'); await topUp(A, 1, 'txa'); await as('authenticated', B); await q('select buy_building($1,$2,$3)', [b1.id, b1.price_credits, key(900)]); await as('authenticated', A); await q('select rent_office($1,$2,$3,$4,$5)', [b1.id, '2-2', 50, 'Amani Studio', key(1)])
    await as('authenticated', O); const [{ d }] = await q('select admin_user_detail($1) d', [A]); expect(d.offices).toMatchObject([{ office: '2-2' }]); expect(d.ledger[0]).toMatchObject({ kind: 'rent', amount: -50 }); expect((await q('select admin_user_detail($1) d', [B]))[0].d.buildings[0].id).toBe(b1.id)
    expect((await q('select admin_today() t'))[0].t).toMatchObject({ offices_let: 1, new_today: 3 }); expect(await q('select * from admin_offices()')).toMatchObject([{ office: '2-2', tenant: 'Amani', name: 'Amani Studio' }])
    await fails('select admin_end_let($1,$2,$3)', [b1.id, '2-2', ''], /reason/); await q('select admin_end_let($1,$2,$3)', [b1.id, '2-2', 'Name breaks the rules']); expect(await q('select * from admin_offices()')).toEqual([]); expect((await q('select action from admin_recent_actions() limit 1'))[0].action).toBe('end_let')
  })
})

describe('the cinema, privacy and reports', () => {
  it('keeps the cinema out of the sale', async () => {
    await topUp(A, 100, 'cin'); await as('authenticated', A); expect((await q('select status, display_name from city_buildings where id=$1', [CINEMA]))[0]).toEqual({ status: 'reserved', display_name: 'Venus Cinema' }); await fails('select buy_building($1,77500,$2)', [CINEMA, key(980)], /./)
  })
  it('hides everything until a User shows it, part by part', async () => {
    const card = async () => (await q('select profile_card($1) c', [A]))[0].c; await as('authenticated', A); await q(`select save_profile('Amani','amani','Designer','ke',false,'{}')`); await as('authenticated', B); expect(await card()).toBeNull()
    await as('authenticated', A); await q(`select set_profile_shown(true, '{country}')`); await fails(`select set_profile_shown(true, '{email}')`, [], /Unknown/); expect((await q('select my_profile() p'))[0].p).toMatchObject({ public_profile: true, shown: ['country'] })
    await as('authenticated', B); expect(await card()).toEqual({ id: A, display_name: 'Amani', username: 'amani', public: true, country: 'KE' }); expect(await q('select bio from profiles where id=$1', [A])).toHaveLength(0)
    await root(); await db.exec(`update profiles set avatar_path='${A}/me.jpg' where id='${A}'`); await as('authenticated', B); expect((await q('select private.picture_shown($1) p', [A]))[0].p).toBe(false)
  })
  it('takes one report per User and thing, and only the admin reads them', async () => {
    await as('authenticated', A); await q(`select send_report('host','venus-tower','name','')`); await fails(`select send_report('host','venus-tower','harm','')`, [], /already/); await fails(`select send_report('host','nobody','harm','')`, [], /not be found/); await fails(`select send_report('host','guide','boring','')`, [], /reason/)
    await fails('select * from reports', [], /permission denied/); await fails('select * from admin_reports()', [], /owner access/); await as('authenticated', B); await q(`select send_report('profile',$1,'child_safety','Please look')`, [A])
    await as('authenticated', O); const r = await q('select * from admin_reports()'); expect(r).toMatchObject([{ reason: 'child_safety', label: 'Amani', details: 'Please look' }, { kind: 'host', label: 'Gemma', reporter: 'Amani' }]); await q('select admin_close_report($1,$2)', [r[0].id, 'Spoke to the User']); expect(await q('select * from admin_reports()')).toHaveLength(1)
    await as('anon'); await fails(`select send_report('host','guide','name','')`, [], /permission denied/)
  })
})
