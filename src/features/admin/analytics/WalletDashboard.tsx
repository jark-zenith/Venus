import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { Button, useToast } from "@/components/ui";
import { getAdminFinanceReport } from "@/lib/admin-api";
import { getSupabase } from "@/lib/supabase";
import { allocateWalletBalances, DEFAULT_WALLET_ALLOCATION, getWalletWealthTier, WALLET_DEFINITIONS, type WalletAllocation } from "./wallet-wealth";

type WalletDashboardProps = { canManage: boolean; refreshKey: number };
const formatUSD = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
function allocationFromRow(row: Record<string, unknown> | null): WalletAllocation {
  if (!row) return DEFAULT_WALLET_ALLOCATION;
  return { main_percent: Number(row.main_percent ?? 20), reserve_percent: Number(row.reserve_percent ?? 25), operations_percent: Number(row.operations_percent ?? 30), investment_percent: Number(row.investment_percent ?? 15), tax_percent: Number(row.tax_percent ?? 10) };
}

export function WalletDashboard({ canManage, refreshKey }: WalletDashboardProps) {
  const toast = useToast();
  const [lifetimeNetUsd, setLifetimeNetUsd] = useState<number | null>(null);
  const [unconvertedCount, setUnconvertedCount] = useState(0);
  const [allocation, setAllocation] = useState<WalletAllocation>(DEFAULT_WALLET_ALLOCATION);
  const [draft, setDraft] = useState<WalletAllocation>(DEFAULT_WALLET_ALLOCATION);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const client = await getSupabase();
      const [report, settingsResult] = await Promise.all([
        getAdminFinanceReport(new Date("2000-01-01T00:00:00.000Z"), new Date(), 1000),
        client.from("admin_wallet_allocation_settings").select("main_percent,reserve_percent,operations_percent,investment_percent,tax_percent").eq("id", 1).maybeSingle(),
      ]);
      if (settingsResult.error) throw settingsResult.error;
      setLifetimeNetUsd(Number(report.summary.net_usd ?? 0));
      setUnconvertedCount(Number(report.summary.unconverted_count ?? 0));
      const nextAllocation = allocationFromRow(settingsResult.data as Record<string, unknown> | null);
      setAllocation(nextAllocation); setDraft(nextAllocation);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The Venus wealth wallet could not be loaded.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);
  const tier = useMemo(() => getWalletWealthTier(lifetimeNetUsd ?? 0), [lifetimeNetUsd]);
  const balances = useMemo(() => allocateWalletBalances(lifetimeNetUsd ?? 0, allocation), [lifetimeNetUsd, allocation]);
  const allocationTotal = Object.values(draft).reduce((total, value) => total + Number(value || 0), 0);
  const progress = tier.nextThreshold == null ? 100 : Math.max(0, Math.min(100, ((Math.max(0, lifetimeNetUsd ?? 0) - tier.floor) / (tier.nextThreshold - tier.floor)) * 100));
  const cardStyle = { "--crystal-a": tier.colors[0], "--crystal-b": tier.colors[1], "--crystal-ink": tier.ink, "--crystal-muted": tier.muted } as CSSProperties;

  const saveAllocation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.values(draft).map(Number);
    if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 100) || Math.abs(allocationTotal - 100) > 0.001) {
      toast("Wallet allocation percentages must add up to exactly 100%.", "error"); return;
    }
    setSaving(true);
    try {
      const client = await getSupabase();
      const { data: authData, error: authError } = await client.auth.getUser();
      if (authError || !authData.user) throw authError ?? new Error("Sign in again before changing wallet allocations.");
      const { error: saveError } = await client.from("admin_wallet_allocation_settings").upsert({
        id: 1, ...draft, updated_by: authData.user.id, updated_at: new Date().toISOString(),
      }, { onConflict: "id" });
      if (saveError) throw saveError;
      setAllocation({ ...draft });
      toast("Automatic wallet allocation settings saved.", "success");
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : "Wallet allocation settings could not be saved.", "error");
    } finally { setSaving(false); }
  };

  return (
    <section className="wallet-wealth-panel" aria-labelledby="wallet-wealth-heading">
      <div className="wallet-panel-heading">
        <div><p className="wallet-eyebrow">VENUS WEALTH</p><h2 id="wallet-wealth-heading">Your wealth card</h2><p>Lifetime verified net earnings determine your crystal edition and wallet allocations.</p></div>
        <Button variant="secondary" size="sm" loading={loading} onClick={() => void load()}>Refresh wealth</Button>
      </div>
      {error ? <div className="wallet-inline-error" role="alert">{error} <button type="button" onClick={() => void load()}>Try again</button></div> : null}
      <div className="wallet-wealth-feature">
        <div className={"wallet-crystal-card wallet-crystal-card--" + tier.id} style={cardStyle} aria-label={tier.label + " Venus wealth card"}>
          <div className="wallet-crystal-shine" /><div className="wallet-crystal-facet wallet-crystal-facet--one" /><div className="wallet-crystal-facet wallet-crystal-facet--two" />
          <div className="wallet-crystal-topline">
            <div className="wallet-crystal-brand"><span className="wallet-brand-mark">✦</span><span>VENUS</span><small>WEALTH</small></div>
            <span className="wallet-crystal-edition">{tier.edition}</span>
          </div>
          <div className="wallet-crystal-chip" aria-hidden="true"><i /><i /><i /><i /></div>
          <div className="wallet-crystal-balance"><span>LIFETIME NET EARNINGS</span><strong>{loading ? "Loading…" : formatUSD(lifetimeNetUsd)}</strong></div>
          <div className="wallet-crystal-bottom"><div><span>CARD LEVEL</span><strong>{tier.label}</strong></div><div className="wallet-crystal-emblem" aria-hidden="true">{tier.id === "diamond" ? "◇" : tier.id === "gold" ? "✧" : "✦"}</div></div>
        </div>
        <div className="wallet-digital-details">
          <div className="wallet-details-heading"><div><span className="wallet-detail-kicker">DIGITAL WEALTH PROFILE</span><h3>Card details</h3></div><span className="wallet-live-dot">LIVE</span></div>
          <dl>
            <div><dt>Current edition</dt><dd>{tier.label}</dd></div>
            <div><dt>Lifetime verified net</dt><dd>{loading ? "Loading…" : formatUSD(lifetimeNetUsd)}</dd></div>
            <div><dt>Next achievement</dt><dd>{tier.nextThreshold == null ? "Highest level unlocked" : formatUSD(tier.nextThreshold)}</dd></div>
            <div><dt>Display currency</dt><dd>USD · US Dollar</dd></div>
            <div><dt>Allocation model</dt><dd>Automatic · 5 wallets</dd></div>
          </dl>
          <p className="wallet-details-note">A digital achievement card, not a payment card or bank account.</p>
        </div>
      </div>
      <div className="wallet-progress-panel">
        <div className="wallet-progress-copy">
          <div><span className="wallet-detail-kicker">NEXT MILESTONE</span><strong>{tier.nextThreshold == null ? "Diamond achieved" : formatUSD(tier.nextThreshold) + " · " + tier.nextLabel}</strong></div>
          <span>{tier.nextThreshold == null ? "100%" : formatUSD(Math.max(0, tier.nextThreshold - (lifetimeNetUsd ?? 0))) + " to go"}</span>
        </div>
        <div className="wallet-progress-track" role="progressbar" aria-label="Progress to next wealth card" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}><span style={{ width: progress + "%" }} /></div>
        <div className="wallet-progress-foot"><span>{tier.label}</span><span>{tier.nextThreshold == null ? "Maximum tier" : tier.nextLabel}</span></div>
        {unconvertedCount > 0 ? <p className="wallet-fx-warning">{unconvertedCount} finance entries still need a verifiable USD conversion. Your card level may change after FX reconciliation.</p> : null}
      </div>
      <div className="wallet-section-heading"><div><span className="wallet-detail-kicker">AUTOMATIC DISTRIBUTION</span><h3>Your five wallets</h3></div><span className="wallet-total-pill">100% allocated</span></div>
      <div className="wallet-account-grid">
        {WALLET_DEFINITIONS.map((wallet) => (
          <article className={"wallet-account-card wallet-account-card--" + wallet.id} key={wallet.id}>
            <div className="wallet-account-top"><span className="wallet-account-icon">{wallet.symbol}</span><span className="wallet-account-percent">{allocation[wallet.percentKey]}%</span></div>
            <p>{wallet.label}</p><strong>{loading ? "—" : formatUSD(balances[wallet.id])}</strong><small>{wallet.description}</small>
          </article>
        ))}
      </div>
      <div className="wallet-allocation-caption"><span>Allocation is calculated from lifetime net earnings after verified refunds and recorded expenses.</span><span>Internal accounting buckets · not live bank balances</span></div>
      {canManage ? (
        <form className="wallet-allocation-settings" onSubmit={(event) => void saveAllocation(event)}>
          <div className="wallet-settings-heading">
            <div><span className="wallet-detail-kicker">OWNER CONTROLS</span><h3>Automatic allocation settings</h3><p>Change the percentages used to distribute net earnings across the five internal wallets.</p></div>
            <span className={"wallet-settings-total " + (Math.abs(allocationTotal - 100) < 0.001 ? "is-valid" : "is-invalid")}>{allocationTotal.toFixed(2)}% / 100%</span>
          </div>
          <div className="wallet-settings-grid">
            {WALLET_DEFINITIONS.map((wallet) => (
              <label key={wallet.id} className="wallet-settings-field"><span>{wallet.label}</span><span className="wallet-input-wrap">
                <input aria-label={wallet.label + " allocation percentage"} type="number" min="0" max="100" step="0.01" value={draft[wallet.percentKey]}
                  onChange={(event) => setDraft((current) => ({ ...current, [wallet.percentKey]: event.target.value === "" ? 0 : Number(event.target.value) }))} />
                <i>%</i>
              </span></label>
            ))}
          </div>
          <div className="wallet-settings-actions"><p>Changes apply to the current lifetime allocation calculation. They do not move money between bank or M-Pesa accounts.</p><Button type="submit" loading={saving} disabled={saving || Math.abs(allocationTotal - 100) > 0.001}>Save allocation</Button></div>
        </form>
      ) : null}
    </section>
  );
}
