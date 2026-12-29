import {
  ButtonLink,
  EmptyState,
  ErrorState,
  IconReceipt,
  LoadingBlock,
  PageHeader,
} from "@/components/ui";
import { getMyPayments } from "@/lib/api";
import { formatDateTime, formatKES } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RefreshButton } from "./components";
import { isReceiptEligible, receiptPath } from "./receipts";

export default function ReceiptsPage() {
  const { data, error, loading, reload } = useAsync(getMyPayments, []);
  const receipts = (data ?? []).filter(isReceiptEligible);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Orders and payments"
        title="Receipts"
        description="Receipts are available for M-Pesa-confirmed payments. Open one to view or print it."
        actions={<RefreshButton onClick={reload} loading={loading && Boolean(data)} />}
      />
      {loading && !data ? (
        <LoadingBlock label="Loading your receipts" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : receipts.length === 0 ? (
        <EmptyState icon={<IconReceipt size={22} />} title="No receipts yet" action={<ButtonLink to="/workspace/payments">View payments</ButtonLink>}>
          A receipt is created when a payment is verified as paid. Pending, failed and test transactions do not have receipts.
        </EmptyState>
      ) : (
        <ul className="grid gap-3">
          {receipts.map((payment) => (
            <li
              key={payment.source + "-" + payment.reference}
              className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface p-4 sm:p-5"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-ok-soft text-ok" aria-hidden="true">
                <IconReceipt size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">{payment.description}</p>
                <p className="text-sm text-mut">
                  Paid {formatDateTime(payment.paid_at)}
                  {payment.refunded_kes > 0 ? ` · ${formatKES(payment.refunded_kes)} refunded` : ""}
                </p>
                <p className="mt-0.5 break-all font-mono text-xs text-mut">{payment.reference}</p>
              </div>
              <p className="text-lg font-semibold text-ink">{formatKES(payment.amount_kes)}</p>
              <ButtonLink to={receiptPath(payment.reference, payment.source)} size="sm" variant="secondary">
                View receipt
              </ButtonLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
