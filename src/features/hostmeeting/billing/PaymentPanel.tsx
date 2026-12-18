import { useState } from "react";
import { api, ApiError, type PaymentIntent, type PaymentsConfig } from "../lib/api";
import { formatUsd, MAX_PREPAID_HOURS, prepaidAmount, USD_PER_HOUR } from "./pricing";

export interface PlanChoice {
  plan: "prepaid" | "metered";
  hours: number;
}

/** Choose between a prepaid duration and pay as you go, before any meeting is created. */
export function PlanPicker({ value, onChange }: { value: PlanChoice; onChange: (v: PlanChoice) => void }) {
  const isPrepaid = value.plan === "prepaid";
  const card = (active: boolean) =>
    `flex cursor-pointer flex-col gap-1 rounded-xl border p-4 transition ${active ? "border-[var(--hq-brand)] bg-[var(--hq-brand)]/5" : "border-[var(--hq-line)] hover:border-[var(--hq-mist)]/50"}`;
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="label mb-2">How will you pay? ${USD_PER_HOUR} per hour</legend>
      <label className={card(isPrepaid)}>
        <span className="flex items-center gap-2">
          <input type="radio" name="plan" className="accent-[var(--hq-brand)]" checked={isPrepaid} onChange={() => onChange({ plan: "prepaid", hours: value.hours || 1 })} />
          <span className="font-medium">Prepaid duration</span>
        </span>
        <span className="text-xs text-[var(--hq-mist)]">Choose how long the meeting lasts and pay for that time up front.</span>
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
          <span className="font-medium">Pay as you go</span>
        </span>
        <span className="text-xs text-[var(--hq-mist)]">Nothing up front. You see a live spend timer while the meeting runs, and pay for the time used.</span>
      </label>
    </fieldset>
  );
}

/** Confirms the plan and amount, then asks the backend for a payment intent. Only a paid intent lets the meeting be created. */
export function PaymentPrompt({
  choice,
  paymentsConfig,
  onPaid,
  onCancel,
}: {
  choice: PlanChoice;
  paymentsConfig: PaymentsConfig | null;
  onPaid: (intent: PaymentIntent) => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const amount = choice.plan === "prepaid" ? prepaidAmount(choice.hours) : 0;
  const testMode = paymentsConfig?.mode === "mock";

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const intent = await api.paymentIntent(choice.plan === "prepaid" ? { plan: "prepaid", hours: choice.hours } : { plan: "metered" });
      if (intent.status === "paid") onPaid(intent);
      else setError("This payment still needs to be completed. The meeting can't be created until it is paid.");
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 402) setBlocked(true);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="pay-title">
      <div className="panel w-full max-w-md space-y-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Payment</p>
            <h2 id="pay-title" className="display mt-1 text-2xl">{choice.plan === "prepaid" ? `${choice.hours} ${choice.hours === 1 ? "hour" : "hours"} prepaid` : "Pay as you go"}</h2>
          </div>
          {testMode && <span className="rounded-full border border-[var(--hq-signal)]/60 px-2.5 py-1 text-[11px] font-semibold text-[var(--hq-signal)]">Test mode</span>}
        </div>
        <p className="text-sm text-[var(--hq-mist)]">
          {choice.plan === "prepaid"
            ? `You pay ${formatUsd(amount)} now for a meeting of ${choice.hours} ${choice.hours === 1 ? "hour" : "hours"}, at ${formatUsd(USD_PER_HOUR)} per hour. The meeting ends when that time is used.`
            : `Nothing is charged up front. The meeting is billed at ${formatUsd(USD_PER_HOUR)} per hour, by the started minute, for the time it runs.`}
        </p>
        {testMode && <p className="rounded-lg bg-[var(--hq-signal)]/10 px-3 py-2 text-xs text-[var(--hq-paper)]">Test mode: no money is charged.</p>}
        {blocked && <p className="rounded-lg border border-[var(--hq-line)] px-3 py-2 text-xs text-[var(--hq-mist)]">Payments are not connected on this server yet, so paid meetings can't be created.</p>}
        {error && !blocked && <p role="alert" className="text-sm text-[var(--hq-danger)]">{error}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <button className="btn-primary" onClick={confirm} disabled={busy || blocked}>
            {busy ? "Checking…" : choice.plan === "prepaid" ? `Pay ${formatUsd(amount)}` : "Confirm pay as you go"}
          </button>
          <button className="btn-ghost" onClick={onCancel} disabled={busy}>Back</button>
        </div>
      </div>
    </div>
  );
}
