import { useState } from "react";
import { api, ApiError, type PaymentIntent, type PaymentsConfig } from "../lib/api";
import { formatDurationMinutes, formatUsd, MAX_PREPAID_MINUTES, MIN_PAYSTACK_MINUTES, MIN_PAYSTACK_USD, prepaidMinutesAmount, USD_PER_HOUR } from "./pricing";

export interface PlanChoice {
  plan: "prepaid" | "metered";
  minutes: number;
}

/** Choose between a prepaid duration and a post-meeting metered invoice. */
export function PlanPicker({ value, onChange }: { value: PlanChoice; onChange: (v: PlanChoice) => void }) {
  const isPrepaid = value.plan === "prepaid";
  const card = (active: boolean) =>
    `flex flex-col gap-2 rounded-xl border p-4 transition ${active ? "border-[var(--hq-brand)] bg-[var(--hq-brand)]/5" : "border-[var(--hq-line)] hover:border-[var(--hq-mist)]/50"}`;
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="label mb-2">How will you pay? {formatUsd(USD_PER_HOUR)} per hour</legend>
      <div className={card(isPrepaid)}>
        <label className="flex cursor-pointer items-center gap-2">
          <input type="radio" name="plan" className="accent-[var(--hq-brand)]" checked={isPrepaid} onChange={() => onChange({ plan: "prepaid", minutes: value.minutes || 60 })} />
          <span className="font-medium">Prepaid duration</span>
        </label>
        <span className="text-xs text-[var(--hq-mist)]">Pay before the meeting starts. The room closes when the purchased time expires.</span>
        {isPrepaid && (
          <div className="mt-2 grid gap-2">
            <label htmlFor="prepaid-minutes" className="text-xs text-[var(--hq-mist)]">Meeting duration (minutes)</label>
            <input id="prepaid-minutes" type="number" inputMode="numeric" min={1} max={MAX_PREPAID_MINUTES} step={1}
              className="field !w-full !py-2" value={Number.isFinite(value.minutes) ? value.minutes : ""}
              onChange={(event) => onChange({ plan: "prepaid", minutes: Number(event.target.value) })}
              aria-describedby="prepaid-minutes-help" />
            <p id="prepaid-minutes-help" className="text-xs text-[var(--hq-mist)]">Choose 1–{MAX_PREPAID_MINUTES} minutes (up to 8 hours).</p>
            <p className="text-sm font-semibold">{formatDurationMinutes(value.minutes)} · {formatUsd(prepaidMinutesAmount(value.minutes))}</p>
          </div>
        )}
      </div>
      <div className={card(!isPrepaid)}>
        <label className="flex cursor-pointer items-center gap-2">
          <input type="radio" name="plan" className="accent-[var(--hq-brand)]" checked={!isPrepaid} onChange={() => onChange({ plan: "metered", minutes: value.minutes })} />
          <span className="font-medium">Pay after the meeting</span>
        </label>
        <span className="text-xs text-[var(--hq-mist)]">No upfront charge. Venus calculates time used at $5/hour; the host chooses Paystack or M-Pesa when ending the meeting.</span>
      </div>
    </fieldset>
  );
}

/** Creates a provider-specific prepaid checkout or a deferred metered invoice. */
export function PaymentPrompt({
  choice, email, onEmailChange, paymentsConfig, onPaid, onCancel,
}: {
  choice: PlanChoice; email: string; onEmailChange: (email: string) => void; paymentsConfig: PaymentsConfig | null;
  onPaid: (intent: PaymentIntent) => void; onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [provider, setProvider] = useState<"paystack" | "mpesa">("mpesa");
  const [phone, setPhone] = useState("");
  const [pending, setPending] = useState<PaymentIntent | null>(null);
  const amount = choice.plan === "prepaid" ? prepaidMinutesAmount(choice.minutes) : 0;
  const providers = paymentsConfig?.providers ?? { paystack: paymentsConfig?.mode === "paystack", mpesa: false };
  const effectiveProvider = providers.mpesa
    ? (provider === "paystack" && providers.paystack ? "paystack" : "mpesa")
    : "paystack";
  const available = choice.plan === "metered" ? (providers.paystack || providers.mpesa) : effectiveProvider === "paystack" ? providers.paystack : providers.mpesa;
  const paystackMinimumNotMet = choice.plan === "prepaid" && effectiveProvider === "paystack" && amount < MIN_PAYSTACK_USD;

  const confirm = async () => {
    setBusy(true); setError(null);
    try {
      if (pending?.reference) {
        const status = await api.verifyPayment(pending.reference);
        if (status.status === "paid") { onPaid({ ...pending, status: "paid" }); return; }
        if (status.status === "failed") { setPending(null); throw new Error("M-Pesa did not complete this payment. You can start a new attempt."); }
        if (status.status === "review_required") { setError("M-Pesa payment needs manual review. Please contact Venus support before trying again."); return; }
        setError("M-Pesa has not confirmed the payment yet. Check your phone for the STK prompt and enter your PIN. Do not start another payment while this one is pending.");
        return;
      }
      const selectedProvider = choice.plan === "metered" ? (providers.mpesa ? "mpesa" : "paystack") : effectiveProvider;
      const intent = await api.paymentIntent({ plan: choice.plan, ...(choice.plan === "prepaid" ? { minutes: choice.minutes } : {}), email, provider: selectedProvider, ...(selectedProvider === "mpesa" ? { phone } : {}) });
      if (choice.plan === "prepaid" && selectedProvider === "paystack") {
        if (!intent.authorizationUrl) throw new Error("Paystack did not return a checkout link. Please try again.");
        sessionStorage.setItem("venus-hm-pending-payment", JSON.stringify({ intentId: intent.intentId, plan: intent.plan, minutes: intent.minutes ?? choice.minutes, reference: intent.reference }));
        window.location.assign(intent.authorizationUrl);
        return;
      }
      if (choice.plan === "prepaid" && selectedProvider === "mpesa") {
        setPending(intent);
        setError(intent.message || "M-Pesa prompt sent. Enter your PIN on your phone.");
        if (!intent.reference) throw new Error("Daraja did not return a payment reference. Contact Venus before retrying.");
        for (let attempt = 0; attempt < 30; attempt++) {
          await new Promise((resolve) => window.setTimeout(resolve, 3000));
          const status = await api.verifyPayment(intent.reference);
          if (status.status === "paid") { onPaid({ ...intent, status: "paid" }); return; }
          if (status.status === "failed") { setPending(null); throw new Error("M-Pesa did not complete this payment. You can start a new attempt."); }
          if (status.status === "review_required") { setError("M-Pesa payment needs manual review. Please contact Venus support before trying again."); return; }
        }
        setError("The STK prompt was sent, but confirmation has not arrived yet. Check your phone and use Check payment status. Do not pay again while this request is pending.");
        return;
      }
      onPaid(intent);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 402 || status === 503) setBlocked(true);
      setError((e as Error).message || "Could not prepare meeting checkout.");
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="pay-title">
      <div className="panel w-full max-w-md space-y-4 p-6">
        <div>
          <p className="eyebrow">Secure payment</p>
          <h2 id="pay-title" className="display mt-1 text-2xl">{choice.plan === "prepaid" ? `${formatDurationMinutes(choice.minutes)} prepaid` : "Pay after the meeting"}</h2>
        </div>
        <p className="text-sm text-[var(--hq-mist)]">
          {choice.plan === "prepaid"
            ? `Pay ${formatUsd(amount)} now for ${formatDurationMinutes(choice.minutes)} at ${formatUsd(USD_PER_HOUR)} per hour.`
            : `No upfront charge. The final amount is calculated at ${formatUsd(USD_PER_HOUR)} per hour, rounded up by the minute. At the end, choose Paystack or M-Pesa for settlement.`}
        </p>
        <div>
          <label className="label" htmlFor="meeting-billing-email">Billing email</label>
          <input id="meeting-billing-email" className="field" type="email" required maxLength={254} value={email} onChange={(event) => onEmailChange(event.target.value)} autoComplete="email" />
          <p className="mt-1 text-xs text-[var(--hq-mist)]">Used for your payment receipt.</p>
        </div>
        {choice.plan === "prepaid" && !pending && <fieldset className="grid grid-cols-2 gap-2">
          <legend className="label col-span-2">Choose payment method</legend>
          <label className={`rounded-lg border p-3 text-sm ${effectiveProvider === "paystack" ? "border-[var(--hq-brand)]" : "border-[var(--hq-line)]"}`}>
            <input type="radio" name="meeting-provider" className="mr-2" checked={effectiveProvider === "paystack"} onChange={() => setProvider("paystack")} disabled={!providers.paystack} />Paystack
            {!providers.paystack && <span className="mt-1 block text-xs text-[var(--hq-mist)]">Unavailable</span>}
          </label>
          <label className={`rounded-lg border p-3 text-sm ${effectiveProvider === "mpesa" ? "border-[var(--hq-brand)]" : "border-[var(--hq-line)]"}`}>
            <input type="radio" name="meeting-provider" className="mr-2" checked={effectiveProvider === "mpesa"} onChange={() => setProvider("mpesa")} disabled={!providers.mpesa} />M-Pesa
            {!providers.mpesa && <span className="mt-1 block text-xs text-[var(--hq-mist)]">Unavailable</span>}
          </label>
          {!providers.mpesa && (paymentsConfig?.providerIssues?.mpesa?.length ?? 0) > 0 && (
            <p className="col-span-2 rounded-lg border border-[var(--hq-line)] p-3 text-xs text-[var(--hq-mist)]">
              M-Pesa is enabled in Venus but its Daraja production checks are not passing yet: {paymentsConfig?.providerIssues?.mpesa?.join("; ")}. Update the matching settings in Supabase Edge Function Secrets, then refresh this page.
            </p>
          )}
        </fieldset>}
        {choice.plan === "prepaid" && effectiveProvider === "mpesa" && !pending && <div>
          <label className="label" htmlFor="meeting-mpesa-phone">M-Pesa phone number</label>
          <input id="meeting-mpesa-phone" className="field" type="tel" inputMode="tel" autoComplete="tel" placeholder="0712345678" value={phone} onChange={(event) => setPhone(event.target.value)} required />
          <p className="mt-1 text-xs text-[var(--hq-mist)]">Enter the number that should receive the STK PIN prompt.</p>
        </div>}
        {pending?.amountKes ? <p className="rounded-lg border border-[var(--hq-line)] p-3 text-sm">M-Pesa amount: <strong>KSh {pending.amountKes.toLocaleString("en-KE")}</strong><span className="block text-xs text-[var(--hq-mist)]">USD/KES {pending.fxRate?.toFixed(4)} · rate date {pending.fxDate}</span></p> : null}
        {choice.plan === "metered" && !providers.paystack && <p className="rounded-lg border border-[var(--hq-line)] px-3 py-2 text-xs text-[var(--hq-mist)]">Paystack is not enabled for metered meeting settlement.</p>}
        {paystackMinimumNotMet && <p role="alert" className="rounded-lg border border-[var(--hq-line)] px-3 py-2 text-xs text-[var(--hq-mist)]">Paystack requires at least ${MIN_PAYSTACK_USD.toFixed(2)} for USD payments. Choose at least {MIN_PAYSTACK_MINUTES} minutes or switch to M-Pesa.</p>}
        {blocked && <p className="rounded-lg border border-[var(--hq-line)] px-3 py-2 text-xs text-[var(--hq-mist)]">This payment provider is unavailable.</p>}
        {error && <p role="alert" className="text-sm text-[var(--hq-danger)]">{error}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <button className="btn-primary" onClick={confirm} disabled={busy || blocked || !available || (choice.plan === "prepaid" && (!Number.isInteger(choice.minutes) || choice.minutes < 1 || choice.minutes > MAX_PREPAID_MINUTES)) || paystackMinimumNotMet || (effectiveProvider === "mpesa" && !pending && phone.trim().length < 9) || !email.trim()}>
            {busy ? (pending ? "Checking…" : "Preparing…") : pending ? "Check payment status" : choice.plan === "prepaid" ? `Continue with ${effectiveProvider === "mpesa" ? "M-Pesa" : "Paystack"}` : "Create metered meeting"}
          </button>
          <button className="btn-ghost" onClick={onCancel} disabled={busy}>Back</button>
        </div>
      </div>
    </div>
  );
}
