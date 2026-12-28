import { useEffect, useState, type ReactNode } from "react";
import { Alert, Badge, Button, Card, CardContent, CardHeader, CardTitle, DetailRow, ErrorState, IconRefresh, LoadingBlock, PageHeader } from "@/components/ui";
import { getIntegrationActivity, type IntegrationActivity } from "@/lib/admin-api";
import { getSupabase } from "@/lib/supabase";
import { formatDateTime, formatNumber, relativeTime } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RequireOwner } from "../shared/access";

export default function IntegrationsPage() {
  return (
    <RequireOwner what="Integration activity">
      <Integrations />
    </RequireOwner>
  );
}

function when(value: string | null): string {
  return value ? `${relativeTime(value)} (${formatDateTime(value)})` : "No activity recorded";
}

function Integrations() {
  const state = useAsync(getIntegrationActivity, []);
  const data = state.data;

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Business analytics"
        title="Integrations"
        description="Recent activity from the services Venus relies on, read from Venus records. Keys and secrets are stored only in Supabase and are never shown here."
        actions={
          <Button variant="secondary" size="sm" loading={state.loading} onClick={state.reload}>
            <IconRefresh size={16} />
            Refresh
          </Button>
        }
      />

      {state.error ? <ErrorState error={state.error} onRetry={state.reload} /> : null}
      {!data && state.loading ? <LoadingBlock label="Loading integration activity" rows={4} /> : null}

      {data ? (
        <>
          <ProviderControls />
          <div className="grid gap-6 lg:grid-cols-2">
            <Paystack data={data} />
            <Mpesa data={data} />
            <IntegrationCard title="Supabase Auth" description="Sign-in methods used by Venus accounts." status={<Badge tone="success">In use</Badge>}>
              <DetailRow label="Accounts">{formatNumber(data.auth.users_total)}</DetailRow>
              <DetailRow label="Google sign-in">{formatNumber(data.auth.google_users)}</DetailRow>
              <DetailRow label="Email and password">{formatNumber(data.auth.email_users)}</DetailRow>
            </IntegrationCard>
            <IntegrationCard
              title="Customer notifications"
              description="In-app notifications created for customers about orders, quotations, payments and projects."
              status={data.notifications.customer_notifications_30d > 0 ? <Badge tone="success">Active</Badge> : <Badge>Quiet</Badge>}
            >
              <DetailRow label="Created in the last 30 days">{formatNumber(data.notifications.customer_notifications_30d)}</DetailRow>
            </IntegrationCard>
          </div>
          <p className="text-xs text-mut">
            Activity generated {formatDateTime(data.generated_at)}. Changing provider keys, webhooks or authentication settings is done in the Supabase and Paystack dashboards, not here.
          </p>
        </>
      ) : null}
    </div>
  );
}

function IntegrationCard({
  title,
  description,
  status,
  note,
  children,
}: {
  title: string;
  description: string;
  status: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>{title}</CardTitle>
          <p className="mt-1 text-sm text-mut">{description}</p>
        </div>
        {status}
      </CardHeader>
      <CardContent className="pt-2">
        <dl className="divide-y divide-line">{children}</dl>
        {note}
      </CardContent>
    </Card>
  );
}

type ProviderState = { provider: "paystack" | "mpesa"; enabled: boolean; configured: boolean; live: boolean; mode: "live" | "test" | "unavailable"; updatedAt: string | null };

function ProviderControls() {
  const [providers, setProviders] = useState<ProviderState[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const load = async () => {
    setLoading(true); setFailure(null);
    try {
      const supabase = await getSupabase();
      const { data, error } = await supabase.functions.invoke("payment-provider-admin", { body: { action: "get" } });
      if (error) throw error;
      if (!Array.isArray(data?.providers)) throw new Error(data?.error || "Provider status is unavailable.");
      setProviders(data.providers as ProviderState[]);
    } catch (error) { setFailure(error instanceof Error ? error.message : "Provider settings could not be loaded."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const toggle = async (provider: ProviderState) => {
    setBusy(provider.provider); setFailure(null);
    try {
      const supabase = await getSupabase();
      const { data, error } = await supabase.functions.invoke("payment-provider-admin", { body: { action: "set", provider: provider.provider, enabled: !provider.enabled } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error === "provider_not_configured" ? "This provider is not fully configured yet." : data.error);
      await load();
    } catch (error) { setFailure(error instanceof Error ? error.message : "Provider setting could not be changed."); }
    finally { setBusy(null); }
  };
  return <Card><CardHeader><div><CardTitle>Payment provider controls</CardTitle><p className="mt-1 text-sm text-mut">Enable or pause payment providers. Both can remain enabled; customers choose at supported checkout.</p></div></CardHeader><CardContent className="grid gap-3 pt-2">
    {failure ? <Alert tone="danger">{failure}</Alert> : null}
    {loading ? <LoadingBlock label="Checking provider configuration" rows={2} /> : providers.map((provider) => <div key={provider.provider} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3">
      <div><p className="font-medium">{provider.provider === "mpesa" ? "M-Pesa Daraja" : "Paystack"}</p><p className="text-xs text-mut">{provider.enabled ? (provider.mode === "live" ? "Enabled · production" : provider.mode === "test" ? "Enabled · test mode" : "Enabled · not configured") : "Paused"}</p></div>
      <div className="flex items-center gap-3"><Badge tone={provider.live ? "success" : "warning"}>{provider.live ? "Live" : provider.mode === "test" ? "Test mode" : provider.configured ? "Ready · paused" : "Not ready"}</Badge><Button size="sm" variant={provider.enabled ? "secondary" : "primary"} loading={busy === provider.provider} disabled={busy !== null || (!provider.enabled && !provider.configured)} onClick={() => void toggle(provider)}>{provider.enabled ? "Disconnect" : "Enable"}</Button></div>
    </div>)}
    <p className="text-xs text-mut">Disconnecting a provider prevents new payment attempts through the provider; existing payments remain available for reconciliation.</p>
  </CardContent></Card>;
}

function Paystack({ data }: { data: IntegrationActivity }) {
  const p = data.paystack;
  const hasLive = Boolean(p.last_service_payment_at || p.last_movie_payment_at);
  return (
    <IntegrationCard
      title="Paystack"
      description="Card and mobile money checkout for quotation milestones (40/40/20), verified on the server and by webhook."
      status={p.review_required_open > 0 ? <Badge tone="danger">Needs review</Badge> : hasLive ? <Badge tone="success">Receiving payments</Badge> : <Badge>No live payments yet</Badge>}
      note={
        p.review_required_open > 0 ? (
          <Alert tone="warning" className="mt-3">
            A payment under review had an amount or currency that did not match its milestone. Check it in Commerce operations before releasing work.
          </Alert>
        ) : null
      }
    >
      <DetailRow label="Last service payment">{when(p.last_service_payment_at)}</DetailRow>
      <DetailRow label="Last live Movie Shop payment">{when(p.last_movie_payment_at)}</DetailRow>
      <DetailRow label="Last Movie Shop test payment">{when(p.last_test_movie_payment_at)}</DetailRow>
      <DetailRow label="Checkouts started (30 days)">{formatNumber(p.attempts_30d)}</DetailRow>
      <DetailRow label="Paid (30 days)">{formatNumber(p.paid_30d)}</DetailRow>
      <DetailRow label="Payments awaiting manual review">{formatNumber(p.review_required_open)}</DetailRow>
    </IntegrationCard>
  );
}

function Mpesa({ data }: { data: IntegrationActivity }) {
  const m = data.mpesa;
  return (
    <IntegrationCard
      title="M-Pesa (Daraja)"
      description="STK push records from the M-Pesa Edge Functions. It is not offered at storefront checkout."
      status={m.payments_total > 0 ? <Badge tone="success">Records present</Badge> : <Badge>No records</Badge>}
    >
      <DetailRow label="Payment records">{formatNumber(m.payments_total)}</DetailRow>
      <DetailRow label="Last payment record">{when(m.last_payment_at)}</DetailRow>
      <DetailRow label="Callbacks received">{formatNumber(m.callbacks_total)}</DetailRow>
    </IntegrationCard>
  );
}
