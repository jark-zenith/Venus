import { createClient } from '@supabase/supabase-js'
// Earth 3000 project only. The publishable key is meant for browsers; row-level security protects the data.
const url = import.meta.env.VITE_SUPABASE_URL ?? 'https://tfymvstmvnchbmiyanzp.supabase.co'
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_ZhokCta8Rym7erQowmkC5A_6Jv0jtEH'
export const supabase = createClient(url, key, { auth: { storage: typeof window === 'undefined' ? undefined : import.meta.env.VITE_LOCAL_PREVIEW === '1' ? localStorage : sessionStorage, storageKey: 'earth-3000-auth', flowType: 'pkce' } })
