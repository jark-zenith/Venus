import { useRouter } from "@/app/router";
import { Logo } from "@/components/layout/Logo";
import { Button, ButtonLink, EmptyState, ErrorState, IconArrowLeft, IconPrinter, IconReceipt, LoadingBlock } from "@/components/ui";
import { getMyPayments, getWorkspaceSettings } from "@/lib/api";
import { displayName, useAuth } from "@/lib/auth";
import { formatDateTime, formatKES, label } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { CHANNEL_LABELS, isReceiptEligible, REFERENCE_PATTERN } from "./receipts";

export default function ReceiptPage() {
  const { params } = useRouter();
  const { user, profile } = useAuth();
  const reference = params.get("ref") ?? "";
  const source = params.get("source");
  const validSources = ["service_quote", "movie_shop", "electronics_shop", "meeting", "contract_payment"];
  const valid = REFERENCE_PATTERN.test(reference) && (source === null || validSources.includes(source));

  const { data, error, loading, reload } = useAsync(async () => {
    if (!valid) return null;
    const [payments, settings] = await Promise.all([getMyPayments(), getWorkspaceSettings().catch(() => null)]);
    return { payment: payments.find((item) => item.reference === reference && (source === null || item.source === source)) ?? null, settings };
  }, [reference, source, valid]);

  const back = (
    <ButtonLink to="/workspace/receipts" variant="ghost" size="sm" className="no-print -ml-3 w-fit">
      <IconArrowLeft size={16} />
      All receipts
    </ButtonLink>
  );

  if (!valid) {
    return (
      <div className="grid gap-4">
        {back}
        <EmptyState icon={<IconReceipt size={22} />} title="Receipt not found">
          This receipt link is incomplete. Open your receipts list to choose a receipt.
        </EmptyState>
      </div>
    );
  }
  if (loading && !data) return <LoadingBlock label="Loading your receipt" rows={2} />;
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const payment = data?.payment ?? null;
  if (!payment || !isReceiptEligible(payment)) {
    return (
      <div className="grid gap-4">
        {back}
        <EmptyState icon={<IconReceipt size={22} />} title="No receipt for this payment">
          Receipts are issued only for payments that M-Pesa has confirmed as paid on your account. Check the payment status on
          your payments page.
        </EmptyState>
      </div>
    );
  }

  const refunded = payment.refunded_kes;
  const supportEmail = data?.settings?.support_email ?? null;

  return (
    <div className="grid gap-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        {back}
        <Button onClick={() => window.print()} variant="secondary" size="sm">
          <IconPrinter size={16} />
          Print or save as PDF
        </Button>
      </div>

      <article
        aria-labelledby="receipt-title"
        className="mx-auto w-full max-w-2xl rounded-2xl border border-line bg-surface p-6 text-ink sm:p-10 print:max-w-none print:border-0 print:p-0"
      >
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-6">
          <div>
            <Logo />
            <p className="mt-2 text-sm text-mut">Venus Digital Solutions · Operated by an individual sole proprietor</p>
          </div>
          <div className="text-right">
            <h1 id="receipt-title" className="text-xl font-bold tracking-tight">
              Payment receipt
            </h1>
            <p className="mt-1 text-sm text-mut">Paid {formatDateTime(payment.paid_at)}</p>
          </div>
        </header>

        <dl className="grid gap-x-8 gap-y-4 border-b border-line py-6 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-mut">Received from</dt>
            <dd className="mt-0.5 font-medium">{displayName(profile, user)}</dd>
            {user?.email ? <dd className="text-mut">{user.email}</dd> : null}
          </div>
          <div>
            <dt className="text-mut">Payment reference</dt>
            <dd className="mt-0.5 break-all font-mono text-[13px] font-medium">{payment.reference}</dd>
          </div>
          {payment.order_number ? (
            <div>
              <dt className="text-mut">Venus order</dt>
              <dd className="mt-0.5 font-medium">{payment.order_number}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-mut">Payment method</dt>
            <dd className="mt-0.5 font-medium">
              M-Pesa{payment.channel ? ` · ${label(CHANNEL_LABELS, payment.channel)}` : ""}
            </dd>
            {payment.receipt_number ? <dd className="text-mut">Provider receipt {payment.receipt_number}</dd> : null}
          </div>
        </dl>

        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Receipt items</caption>
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-mut">
              <th scope="col" className="py-3 font-semibold">
                Description
              </th>
              <th scope="col" className="py-3 text-right font-semibold">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-line">
              <td className="py-4 pr-4">{payment.description}</td>
              <td className="py-4 text-right tabular-nums">{formatKES(payment.amount_kes)}</td>
            </tr>
            {refunded > 0 ? (
              <tr className="border-b border-line">
                <td className="py-4 pr-4 text-mut">Refunded to you</td>
                <td className="py-4 text-right tabular-nums text-mut">−{formatKES(refunded)}</td>
              </tr>
            ) : null}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="pt-4 text-left font-semibold">
                {refunded > 0 ? "Net amount paid" : "Amount paid"}
              </th>
              <td className="pt-4 text-right text-lg font-bold tabular-nums">{formatKES(payment.amount_kes - refunded)}</td>
            </tr>
          </tfoot>
        </table>

        <footer className="mt-8 grid gap-1 border-t border-line pt-6 text-xs leading-relaxed text-mut">
          <p>This payment was verified through the M-Pesa payment callback before this receipt was issued. Amounts are in Kenyan shillings (KES).</p>
          <p>This is a payment receipt, not a tax invoice.</p>
          {supportEmail ? <p>Questions about this payment: {supportEmail}</p> : <p>Questions about this payment: contact Venus support from your workspace.</p>}
        </footer>
      </article>
    </div>
  );
}
