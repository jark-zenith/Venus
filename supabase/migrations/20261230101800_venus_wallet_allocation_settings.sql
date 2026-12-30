-- Venus Wallet allocation settings.
-- Wallet balances are internal accounting allocations derived from the existing verified
-- finance ledger; this does not create or imply separate bank or M-Pesa accounts.

CREATE TABLE IF NOT EXISTS public.admin_wallet_allocation_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  main_percent numeric(5,2) NOT NULL DEFAULT 20 CHECK (main_percent BETWEEN 0 AND 100),
  reserve_percent numeric(5,2) NOT NULL DEFAULT 25 CHECK (reserve_percent BETWEEN 0 AND 100),
  operations_percent numeric(5,2) NOT NULL DEFAULT 30 CHECK (operations_percent BETWEEN 0 AND 100),
  investment_percent numeric(5,2) NOT NULL DEFAULT 15 CHECK (investment_percent BETWEEN 0 AND 100),
  tax_percent numeric(5,2) NOT NULL DEFAULT 10 CHECK (tax_percent BETWEEN 0 AND 100),
  updated_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_wallet_allocation_total_100 CHECK (
    main_percent + reserve_percent + operations_percent + investment_percent + tax_percent = 100
  )
);

INSERT INTO public.admin_wallet_allocation_settings (id, main_percent, reserve_percent, operations_percent, investment_percent, tax_percent)
VALUES (1, 20, 25, 30, 15, 10)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.admin_wallet_allocation_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_wallet_allocation_settings FROM anon, public;
GRANT SELECT, INSERT, UPDATE ON TABLE public.admin_wallet_allocation_settings TO authenticated;

DROP POLICY IF EXISTS "Finance staff read wallet allocation settings" ON public.admin_wallet_allocation_settings;
CREATE POLICY "Finance staff read wallet allocation settings"
  ON public.admin_wallet_allocation_settings FOR SELECT TO authenticated
  USING (private.is_admin() OR private.has_permission('finance.view'));

DROP POLICY IF EXISTS "Owners create wallet allocation settings" ON public.admin_wallet_allocation_settings;
CREATE POLICY "Owners create wallet allocation settings"
  ON public.admin_wallet_allocation_settings FOR INSERT TO authenticated
  WITH CHECK (private.is_admin() AND (updated_by IS NULL OR updated_by = (SELECT auth.uid())));

DROP POLICY IF EXISTS "Owners update wallet allocation settings" ON public.admin_wallet_allocation_settings;
CREATE POLICY "Owners update wallet allocation settings"
  ON public.admin_wallet_allocation_settings FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin() AND updated_by = (SELECT auth.uid()));

DO $publication$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'admin_wallet_allocation_settings'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_wallet_allocation_settings;
  END IF;
END;
$publication$;
