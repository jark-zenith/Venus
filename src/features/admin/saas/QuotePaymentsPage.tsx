import { useState, type FormEvent } from "react";
import { Alert, Badge, Button, Card, CardContent, EmptyState, ErrorState, Field, Input, LoadingBlock, PageHeader, useToast } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { formatDateTime, formatKES } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { useAuth } from "@/lib/auth";
import { RequirePermission } from "../shared/access";

type QuoteRequest = { id: string; name: string; email: string; service: string; status: string; created_at: string };
type Installment = { id: string; stage: "deposit" | "completion" | "handover" | string; percentage: number; amount_kes: number; status: string; token_expires_at: string | null; paystack_reference: string | null; paid_at: string | null };
type ServiceQuote = { id: string; quote_request_id: string; total_kes: number; total_usd: number | null; fx_rate: number | null; fx_date: string | null; status: string; created_at: string; service_quote_installments: Installment[] };
type QuoteWorkspaceData = { requests: QuoteRequest[]; quotes: ServiceQuote[] };

async function loadQuoteWorkspace(): Promise<QuoteWorkspaceData> {
  const client = await getSupabase();
  const [requestResult, quoteResult] = await Promise.all([
    client.from("quote_requests").select("id,name,email,service,status,created_at").eq("status", "won").order("created_at", { ascending: false }).limit(300),
    client.from("service_quotes").select("id,quote_request_id,total_kes,total_usd,fx_rate,fx_date,status,created_at,service_quote_installments(id,stage,percentage,amount_kes,status,token_expires_at,paystack_reference,paid_at)").order("created_at", { ascending: false }).limit(500),
  ]);
  if (requestResult.error) throw requestResult.error;
  if (quoteResult.error) throw quoteResult.error;
  return { requests: (requestResult.data ?? []) as unknown as QuoteRequest[], quotes: (quoteResult.data ?? []) as unknown as ServiceQuote[] };
}

const stageLabels: Record<string, string> = { deposit: "Deposit · 40%", completion: "Completion · 40%", handover: "Handover · 20%" };
const statusLabels: Record<string, string> = { locked: "Locked", due: "Due", link_issued: "Payment link issued", pending: "Payment pending", paid: "Paid", failed: "Failed", review_required: "Review required" };

export default function QuotePaymentsPage() {
  const state = useAsync(loadQuoteWorkspace, []);
  const toast = useToast();
  const { can } = useAuth();
  const canManage = can("finance.manage");
  const [creating, setCreating] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [totals, setTotals] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<Record<string, { url: string; expiresAt: string }>>({});
  const [failure, setFailure] = useState<string | null>(null);

  const createQuote = async (event: FormEvent<HTMLFormElement>, request: QuoteRequest) => {
    event.preventDefault();
    const totalKes = Number(totals[request.id] ?? "");
    if (!canManage) return;
    if (!Number.isSafeInteger(totalKes) || totalKes < 15) { setFailure("Enter a whole-number quote total of at least KES 15."); return; }
    setCreating(request.id); setFailure(null);
    try {
      const client = await getSupabase();
      const { data: authData, error: authError } = await client.auth.getUser();
      if (authError || !authData.user) throw authError ?? new Error("Your admin session has expired.");
      const { error } = await client.from("service_quotes").insert({
        quote_request_id: request.id, total_kes: totalKes, total_usd: null, fx_rate: null, fx_date: null,
        currency: "KES", status: "awaiting_deposit", created_by: authData.user.id,
      });
      if (error) throw error;
      toast("The 40 / 40 / 20 payment schedule was created.", "success");
      await state.reload();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The quotation could not be created.");
    } finally { setCreating(null); }
  };

  const unlockMilestone = async (quote: ServiceQuote, installment: Installment) => {
    if (!canManage) return;
    setBusy(installment.id); setFailure(null);
    try {
      const client = await getSupabase();
      const { error } = await client.from("service_quote_installments").update({ status: "due" }).eq("id", installment.id).eq("status", "locked");
      if (error) throw error;
      const nextQuoteStatus = installment.stage === "completion" ? "completed" : "handed_over";
      const { error: quoteError } = await client.from("service_quotes").update({ status: nextQuoteStatus }).eq("id", quote.id);
      if (quoteError) throw quoteError;
      toast("The next payment milestone is now due.", "success");
      await state.reload();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The milestone could not be unlocked.");
    } finally { setBusy(null); }
  };

  const resolveReview = async (installment: Installment) => {
    if (!canManage) return;
    if (!window.confirm("Before allowing another payment attempt, verify in M-Pesa that the previous transaction did not settle or has been reconciled. Continue?")) return;
    setBusy(installment.id); setFailure(null);
    try {
      const client = await getSupabase();
      const { error } = await client.from("service_quote_installments").update({
        status: "failed", token_hash: null, token_expires_at: null, paystack_reference: null, authorization_url: null,
      }).eq("id", installment.id).eq("status", "review_required");
      if (error) throw error;
      toast("Payment review resolved. A new link can now be issued.", "success");
      await state.reload();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The payment review could not be resolved.");
    } finally { setBusy(null); }
  };

  const createPaymentLink = async (installment: Installment) => {
    if (!canManage) return;
    setBusy(installment.id); setFailure(null);
    try {
      const client = await getSupabase();
      const { data, error } = await client.functions.invoke("service-quote-create-link", { body: { installment_id: installment.id } });
      if (error) {
        const context = error && typeof error === "object" && "context" in error ? (error as { context?: unknown }).context : null;
        if (context instanceof Response) {
          const payload = await context.clone().json().catch(() => null) as { error?: unknown; message?: unknown } | null;
          if (payload?.error === "mfa_required") throw new Error("Issuing a payment link needs a multi-factor admin session. Sign in again with your authenticator, then retry.");
          if (typeof payload?.message === "string" && payload.message.trim()) throw new Error(payload.message);
          if (typeof payload?.error === "string" && payload.error.trim()) throw new Error(payload.error);
        }
        throw error;
      }
      if (data?.status === "paid") { toast("M-Pesa payment was verified and recorded.", "success"); await state.reload(); return; }
      if (data?.status === "pending" || data?.status === "review_required") { toast(data.message || "This payment needs attention.", "error"); await state.reload(); return; }
      if (!data?.checkout_url) throw new Error(data?.error || "The secure payment link could not be created.");
      setLinks((current) => ({ ...current, [installment.id]: { url: data.checkout_url, expiresAt: data.expires_at } }));
      toast(
        data.notification_sent
          ? "Payment link created and sent to the customer's Venus notifications."
          : "Payment link created, but this customer has no Venus account. Copy and share the link directly.",
        data.notification_sent ? "success" : "error",
      );
      await state.reload();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The payment link could not be created.");
    } finally { setBusy(null); }
  };

  const data = state.data;
  const quoteByRequest = new Map((data?.quotes ?? []).map((quote) => [quote.quote_request_id, quote]));

  return (
    <RequirePermission anyOf={["finance.view"]}>
      <section className="grid gap-5">
        <PageHeader eyebrow="SaaS workspace · Operations" title="Quote payments & quotation builder" description="Create accepted quotes' 40 / 40 / 20 KES payment schedules, unlock milestones, issue secure M-Pesa links and resolve payment reviews." />
        <Alert tone="info">Payment links are generated by the server and payment status is determined by M-Pesa verification. Resolve a review only after reconciling the transaction in M-Pesa. This page does not manually mark payments as paid.</Alert>
        {!canManage ? <Alert tone="info">You have finance view access. Finance management permission is required to create quotations, unlock milestones or issue payment links.</Alert> : null}
        {failure ? <Alert tone="danger">{failure}</Alert> : null}
        {state.error ? <ErrorState error={state.error} onRetry={state.reload} /> : null}
        {state.loading && !data ? <LoadingBlock label="Loading accepted quote requests and payment schedules" /> : null}
        {data && data.requests.length === 0 ? <EmptyState title="No accepted quote requests">Mark a quote request as won after the client accepts the written quotation. It will appear here for payment schedule creation.</EmptyState> : null}
        {data?.requests.map((request) => {
          const quote = quoteByRequest.get(request.id);
          const installments = [...(quote?.service_quote_installments ?? [])].sort((a, b) => ["deposit", "completion", "handover"].indexOf(a.stage) - ["deposit", "completion", "handover"].indexOf(b.stage));
          return (
            <Card key={request.id}>
              <CardContent className="grid gap-4 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-semibold text-ink">{request.name}</h2>
                    <p className="break-all text-sm text-mut">{request.email} · {request.service}</p>
                    <p className="mt-1 text-xs text-mut">Accepted {formatDateTime(request.created_at)}</p>
                  </div>
                  <Badge>{quote ? statusLabels[quote.status] ?? quote.status : "Accepted · Awaiting quote"}</Badge>
                </div>
                {!quote ? (
                  <form className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-[1fr_auto] sm:items-end" onSubmit={(event) => void createQuote(event, request)}>
                    <Field label="Agreed quote total (KES)" hint="Minimum KES 15 so the smallest 20% milestone meets M-Pesa's KES 3 minimum.">
                      {({ id }) => <Input id={id} type="number" min="15" step="1" required disabled={!canManage} value={totals[request.id] ?? ""} onChange={(event) => setTotals((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="e.g. 120000" />}
                    </Field>
                    <Button type="submit" loading={creating === request.id} disabled={!canManage || creating !== null}>Create 40 / 40 / 20 schedule</Button>
                  </form>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xl font-semibold tabular-nums text-ink">{formatKES(quote.total_kes)}</p>
                      {quote.total_usd !== null ? <span className="text-sm text-mut">Approx. $ {quote.total_usd.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span> : <span className="text-xs text-mut">KES is the quote currency; no FX snapshot was stored.</span>}
                    </div>
                    <div className="grid gap-3">
                      {installments.map((installment, index) => {
                        const previous = installments[index - 1];
                        const canUnlock = installment.status === "locked" && previous?.status === "paid";
                        const canLink = ["due", "failed", "link_issued", "pending"].includes(installment.status);
                        const link = links[installment.id];
                        return (
                          <div key={installment.id} className="grid gap-3 rounded-xl border border-line p-4 lg:grid-cols-[1fr_auto] lg:items-center">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-medium text-ink">{stageLabels[installment.stage] ?? installment.stage}</p>
                                <Badge>{statusLabels[installment.status] ?? installment.status}</Badge>
                              </div>
                              <p className="mt-1 text-sm text-mut">{formatKES(installment.amount_kes)} · {installment.percentage}%</p>
                              {installment.amount_kes > 250000 ? <p className="mt-1 text-xs text-er">This milestone exceeds the KES 250,000 M-Pesa limit. Venus does not split it automatically. Arrange split payment links before sending this amount to the customer.</p> : null}
                              {installment.paid_at ? <p className="mt-1 text-xs text-mut">Paid {formatDateTime(installment.paid_at)}</p> : null}
                              {installment.paystack_reference ? <p className="mt-1 break-all text-xs text-mut">M-Pesa reference: {installment.paystack_reference}</p> : null}
                              {installment.token_expires_at ? <p className="mt-1 text-xs text-mut">Link {new Date(installment.token_expires_at).getTime() <= Date.now() ? "expired" : "expires"} {formatDateTime(installment.token_expires_at)}</p> : null}
                              {link ? (
                                <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                                  <Input readOnly value={link.url} aria-label="Secure payment link" />
                                  <Button type="button" variant="secondary" onClick={() => { void navigator.clipboard.writeText(link.url).then(() => toast("Payment link copied.", "success")).catch(() => toast("Select and copy the payment link.", "error")); }}>Copy link</Button>
                                  <p className="text-xs text-mut sm:col-span-2">Link expires {formatDateTime(link.expiresAt)}. Generating a new link invalidates the previous one.</p>
                                </div>
                              ) : null}
                            </div>
                            <div className="flex flex-wrap gap-2 lg:justify-end">
                              {canUnlock ? <Button type="button" variant="secondary" disabled={!canManage} loading={busy === installment.id} onClick={() => void unlockMilestone(quote, installment)}>Unlock milestone</Button> : null}
                              {installment.status === "review_required" ? <Button type="button" variant="secondary" disabled={!canManage} loading={busy === installment.id} onClick={() => void resolveReview(installment)}>Resolve review / allow retry</Button> : null}
                              {canLink ? <Button type="button" disabled={!canManage} loading={busy === installment.id} onClick={() => void createPaymentLink(installment)}>{installment.status === "pending" ? "Check / renew checkout" : installment.status === "link_issued" ? "Renew payment link" : "Generate payment link"}</Button> : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          );
        })}
      </section>
    </RequirePermission>
  );
}

