import { useMemo, useState } from "react";
import { Link } from "@/app/router";
import {
  Badge,
  ButtonLink,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  IconCard,
  LoadingBlock,
  PageHeader,
  Segmented,
  StatusBadge,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { getMyPayments, type PaymentRecord } from "@/lib/api";
import { formatDate, formatKES, label, paymentStatusLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RefreshButton } from "./components";
import { CHANNEL_LABELS, isReceiptEligible, receiptPath } from "./receipts";

type Filter = "all" | "paid" | "pending" | "unsuccessful" | "review" | "refunded";

const FILTERS: ReadonlyArray<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  { value: "paid", label: "Paid" },
  { value: "pending", label: "In progress" },
  { value: "unsuccessful", label: "Not completed" },
  { value: "review", label: "Under review" },
  { value: "refunded", label: "Refunded" },
];

function matches(payment: PaymentRecord, filter: Filter): boolean {
  switch (filter) {
    case "paid":
      return payment.status === "paid";
    case "pending":
      return payment.status === "pending" || payment.status === "awaiting_confirmation" || payment.status === "initiated";
    case "unsuccessful":
      return ["failed", "abandoned", "cancelled"].includes(payment.status);
    case "review":
      return payment.status === "review_required";
    case "refunded":
      return payment.refunded_kes > 0;
    default:
      return true;
  }
}

export default function PaymentsPage() {
  const { data, error, loading, reload } = useAsync(getMyPayments, []);
  const [filter, setFilter] = useState<Filter>("all");
  const rows = useMemo(() => (data ?? []).filter((payment) => matches(payment, filter)), [data, filter]);
  const live = (data ?? []).filter((payment) => !payment.test_mode);
  const paidTotal = live.filter((payment) => payment.status === "paid").reduce((sum, payment) => sum + payment.amount_kes, 0);
  const refundedTotal = live.reduce((sum, payment) => sum + payment.refunded_kes, 0);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Orders and payments"
        title="Payments"
        description="Every payment attempt on your account and its status, as confirmed by Venus’s payment provider."
        actions={<RefreshButton onClick={reload} loading={loading && Boolean(data)} />}
      />

      {loading && !data ? (
        <LoadingBlock label="Loading your payments" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (data?.length ?? 0) === 0 ? (
        <EmptyState icon={<IconCard size={22} />} title="No payments yet" action={<ButtonLink to="/workspace/quotations">View quotations</ButtonLink>}>
          Payments appear here once you pay a milestone of an approved quotation.
        </EmptyState>
      ) : (
        <>
          <section aria-label="Payment totals" className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-line bg-surface p-5">
              <p className="text-sm text-mut">Total paid</p>
              <p className="mt-1.5 text-2xl font-semibold tracking-tight text-ink">{formatKES(paidTotal)}</p>
              <p className="mt-1 text-xs text-mut">Verified payments, excluding test transactions</p>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5">
              <p className="text-sm text-mut">Refunded to you</p>
              <p className="mt-1.5 text-2xl font-semibold tracking-tight text-ink">{formatKES(refundedTotal)}</p>
              <p className="mt-1 text-xs text-mut">Recorded by Venus after the refund was processed</p>
            </div>
          </section>

          <Segmented label="Filter payments" value={filter} options={FILTERS} onChange={setFilter} />

          {rows.length === 0 ? (
            <p className="text-sm text-mut">No payments match this filter.</p>
          ) : (
            <Table caption="Your payments">
              <THead>
                <TR>
                  <TH>Date</TH>
                  <TH>Description</TH>
                  <TH className="text-right">Amount</TH>
                  <TH>Status</TH>
                  <TH>
                    <span className="sr-only">Receipt</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((payment) => (
                  <TR key={`${payment.source}-${payment.reference}`}>
                    <TD className="whitespace-nowrap text-mut">{formatDate(payment.paid_at ?? payment.created_at)}</TD>
                    <TD>
                      <p className="font-medium text-ink">{payment.description}</p>
                      <p className="mt-0.5 break-all font-mono text-xs text-mut">{payment.reference}</p>
                      {payment.order_number ? <p className="text-xs text-mut">Order {payment.order_number}</p> : null}
                    </TD>
                    <TD numeric>
                      <span className="font-semibold">{formatKES(payment.amount_kes)}</span>
                      {payment.refunded_kes > 0 ? (
                        <span className="block text-xs font-normal text-mut">Refunded {formatKES(payment.refunded_kes)}</span>
                      ) : null}
                    </TD>
                    <TD>
                      <div className="flex flex-wrap gap-1.5">
                        <StatusBadge status={payment.status} label={label(paymentStatusLabels, payment.status)} />
                        {payment.test_mode ? <Badge tone="neutral">Test</Badge> : null}
                      </div>
                      {payment.status === "paid" && payment.channel ? (
                        <p className="mt-1 text-xs text-mut">{label(CHANNEL_LABELS, payment.channel)}</p>
                      ) : null}
                      {payment.status === "awaiting_confirmation" ? (
                        <p className="mt-1 text-xs text-mut">We've received your M-Pesa payment and are confirming it. No need to pay again.</p>
                      ) : null}
                    </TD>
                    <TD className="whitespace-nowrap text-right">
                      {isReceiptEligible(payment) ? (
                        <Link to={receiptPath(payment.reference, payment.source)} className="text-sm font-semibold text-link underline-offset-4 hover:underline">
                          Receipt
                        </Link>
                      ) : null}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </>
      )}

      <Card>
        <CardContent className="grid gap-2 text-sm leading-relaxed text-mut">
          <p className="font-semibold text-ink">What the statuses mean</p>
          <ul className="grid gap-1.5">
            <li>
              <strong className="text-ink">Paid</strong>: M-Pesa callback confirmed the payment to Venus. Only verified payments have receipts.
            </li>
            <li>
              <strong className="text-ink">Pending</strong>: a checkout was started and is waiting for the payment provider to confirm it.
            </li>
            <li>
              <strong className="text-ink">Failed or abandoned</strong>: the checkout was not completed. You can try again from your
              quotations.
            </li>
            <li>
              <strong className="text-ink">Under review</strong>: The payment provider returned details Venus must check by hand. Please{" "}
              <Link to="/workspace/support" className="font-semibold text-link underline-offset-4 hover:underline">
                contact support
              </Link>{" "}
              before paying again.
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
