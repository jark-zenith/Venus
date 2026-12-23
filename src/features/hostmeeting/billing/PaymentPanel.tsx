import { useState } from "react";
import { api, ApiError, type PaymentIntent, type PaymentsConfig } from "../lib/api";
import { formatUsd, MAX_PREPAID_HOURS, prepaidAmount, USD_PER_HOUR } from "./pricing";

export interface PlanChoice {
  plan: "prepaid" | "metered";
  hours: number;
}

/** Choose between a prepaid duration and a post-meeting metered invoice. */
export function PlanPicker({ value, onChange }: { value: PlanChoice; onChange: (v: PlanChoice) => void }) {
  const isPrepaid = value.plan === "prepaid";
  const card = (active: boolean) =>
    `flex cursor-pointer flex-col gap-1 rounded-xl border p-4 transition ${active ? "border-[var(--hq-brand)] bg-[var(--hq-brand)]/5" : "border-[var(--hq-line)] hover:border-[var(--hq-mist)]/50"}`;
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="label mb-2">How will you pay? {formatUsd(USD_PER_HOUR)} per hour</legend>
      <label className={card(isPrepaid)}>
        <span className="flex items-center gap-2">
          <input type="radio" name="plan" className="accent-[var(--hq-brand)]" checked={isPrepaid} onChange={() => onChange({ plan: "prepaid", hours: value.hours || 1 })} />
          <span className="font-medium">Prepaid duration</span>
        </span>
        <span className="text-xs text-[var(--hq-mist)]">Pay before the meeting starts. The room closes when the purchased time expires.</span>
        {isPrepaid && (
          <span className="mt-2 flex items-center gap-2">
            <label htmlFor="hours" className="text-xs text-[var(--hq-mist)]">Hours</label>
            <select id="hours" className="field !w-auto !py-1.5" value={value.hours} onChange={(e) => onChange({ plan: "prepaid", hours: Number(e.target.value) })}>
              {Array.from({ length: MAX_PREPAID_HOURS }, (_, i) => i + 1).map((h) => (
                <option key={h} value={h}>{h} {h === 1 ? "hour" : "hours"}</option>
              ))}
            </select>
            <span className="text-sm font-semibold">{formatUsd(prepaidAmount(value.hours))}</span>
          </span>
        )}
      </label>
      <label className={card(!isPrepaid)}>
        <span className="flex items-center gap-2">
          <input type="radio" name="plan" className="accent-[var(--hq-brand)]" checked={!isPrepaid} onChange={() => onChange({ plan: "metered", hours: value.hours })} />
          <span className="font-medium">Pay after the meeting</span>
        </span>
        <span className="text-xs text-[var(--hq-mist)]">No upfront charge. Venus calculates time used and provides a Paystack checkout link when the host ends the meeting.</span>
      </label>
    </fieldset>
  );
}

/** Creates a Paystack checkout for prepaid meetings, or a deferred invoice for metered meetings. */
export function PaymentPrompt({
  choice, email, onEmailChange, paymentsConfig, onPaid, onCancel,
}: {
  choice: PlanChoice; email: string; onEmailChange: (email: string) => void; paymentsConfig: PaymentsConfig | null;
  onPaid: (intent: PaymentIntent) => void; onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const amount = choice.plan === "prepaid" ? prepaidAmount(choice.hours) : 0;

  const confirm = async () => {
    setBusy(true); setError(null);
    try {
      const intent = await api.paymentIntent({ plan: choice.plan, ...(choice.plan === "prepaid" ? { hours: choice.hours } : {}), email });
      if (choice.plan === "prepaid") {
        if (!intent.authorizationUrl) throw new Error("Paystack did not return a checkout link. Please try again.");
        sessionStorage.setItem("venus-hm-pending-payment", JSON.stringify({ intentId: intent.intentId, plan: intent.plan, hours: intent.hours, reference: intent.reference }));
        window.location.assign(intent.authorizationUrl);
        return;
      }
      onPaid(intent);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 402) setBlocked(true);
      const message = (e as Error).message || "Could not prepare meeting checkout."; 
      setError(message.toLowerCase().includes("deactivated")
        ? "Paystack has deactivated the test integration. No payment was taken. Venus must reactivate its test integration before prepaid checkout can continue."
        : message);
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="pay-title">
      <div className="panel w-full max-w-md space-y-4 p-6">
        <div>
          <p className="eyebrow">Secure payment</p>
          <h2 id="pay-title" className="display mt-1 text-2xl">{choice.plan === "prepaid" ? `${choice.hours} ${choice.hours === 1 ? "hour" : "hours"} prepaid` : "Pay after the meeting"}</h2>
        </div>
        <p className="text-sm text-[var(--hq-mist)]">
          {choice.plan === "prepaid"
            ? `Pay ${formatUsd(amount)} now for ${choice.hours} ${choice.hours === 1 ? "hour" : "hours"} at ${formatUsd(USD_PER_HOUR)} per hour. Paystack will return you to Venus after payment.`
            : `No upfront charge. The final amount is calculated at ${formatUsd(USD_PER_HOUR)} per hour, rounded up by the minute, and a Paystack payment link is issued when the host ends the meeting.`}
        </p>
        <div>
          <label className="label" htmlFor="meeting-billing-email">Billing email</label>
          <input id="meeting-billing-email" className="field" type="email" required maxLength={254} value={email} onChange={(event) => onEmailChange(event.target.value)} autoComplete="email" />
          <p className="mt-1 text-xs text-[var(--hq-mist)]">Paystack uses this address for the transaction receipt.</p>
        </div>
        {paymentsConfig?.mode !== "paystack" && <p className="rounded-lg border border-[var(--hq-line)] px-3 py-2 text-xs text-[var(--hq-mist)]">Paystack is not configured on the meeting backend yet. No payment will be attempted.</p>}
        {blocked && <p className="rounded-lg border border-[var(--hq-line)] px-3 py-2 text-xs text-[var(--hq-mist)]">Payments are unavailable on this server.</p>}
        {error && <p role="alert" className="text-sm text-[var(--hq-danger)]">{error}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <button className="btn-primary" onClick={confirm} disabled={busy || blocked || paymentsConfig?.mode !== "paystack"}>
            {busy ? "Preparing…" : choice.plan === "prepaid" ? `Pay ${formatUsd(amount)} with Paystack` : "Create metered meeting"}
          </button>
          <button className="btn-ghost" onClick={onCancel} disabled={busy}>Back</button>
        </div>
      </div>
    </div>
  );
}
