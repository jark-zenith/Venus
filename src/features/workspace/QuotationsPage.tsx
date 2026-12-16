import { useEffect, useState } from "react";
import { Link, useRouter } from "@/app/router";
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  EmptyState,
  ErrorState,
  IconFile,
  LoadingBlock,
  PageHeader,
  ProgressBar,
  StatusBadge,
  useToast,
} from "@/components/ui";
import { loadMyServiceRequests, startInstallmentPayment, type Installment, type Quotation, type ServiceRequest } from "@/lib/api";
import { FeatureUnavailableError, toUserError } from "@/lib/errors";
import {
  formatDate,
  formatDateTime,
  formatKES,
  installmentStatusLabels,
  label,
  quotationStatusLabels,
  stageLabels,
} from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { LimitedDataNotice, RefreshButton } from "./components";
import { installmentAction, paidSoFar, STAGE_DESCRIPTIONS } from "./installments";

interface PendingPayment {
  request: ServiceRequest;
  quotation: Quotation;
  installment: Installment;
}

export default function QuotationsPage() {
  const { hash } = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(loadMyServiceRequests, []);
  const [confirming, setConfirming] = useState<PendingPayment | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "info" | "warning" | "danger"; text: string } | null>(null);

  const quoted = (data?.requests ?? []).filter((request): request is ServiceRequest & { quotation: Quotation } => Boolean(request.quotation));

  useEffect(() => {
    if (!hash || !data) return;
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ block: "start" });
  }, [hash, data]);

  const startPayment = async () => {
    if (!confirming) return;
    setBusy(true);
    setNotice(null);
    let leaving = false;
    try {
      const outcome = await startInstallmentPayment(confirming.installment.id, window.location.origin);
      if (outcome.kind === "redirect") {
        leaving = true;
        window.location.assign(outcome.url);
        return;
      }
      setConfirming(null);
      if (outcome.kind === "paid") toast(outcome.message, "success");
      else setNotice({ tone: "warning", text: outcome.message });
      reload();
    } catch (failure) {
      setConfirming(null);
      const mapped = toUserError(failure);
      setNotice({ tone: mapped instanceof FeatureUnavailableError ? "info" : "danger", text: mapped.message });
      reload();
    } finally {
      if (!leaving) setBusy(false);
    }
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Orders and payments"
        title="Quotations"
        description="Approved quotations and their 40/40/20 payment milestones. Payments are processed securely by Paystack in KES."
        actions={<RefreshButton onClick={reload} loading={loading && Boolean(data)} />}
      />

      {notice ? (
        <Alert tone={notice.tone} title={notice.tone === "danger" ? "Checkout could not be opened" : "Payment update"}>
          {notice.text}
        </Alert>
      ) : null}

      {loading && !data ? (
        <LoadingBlock label="Loading your quotations" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : data?.limited ? (
        <LimitedDataNotice>
          Approved quotations and milestone payments will appear here once workspace payments are switched on. Until then, pay
          with the secure payment link Venus emails you, and{" "}
          <Link to="/workspace/support" className="font-semibold text-link underline-offset-4 hover:underline">
            contact support
          </Link>{" "}
          if you need a new one.
        </LimitedDataNotice>
      ) : quoted.length === 0 ? (
        <EmptyState
          icon={<IconFile size={22} />}
          title="No approved quotations yet"
          action={<ButtonLink to="/workspace/requests">View my service requests</ButtonLink>}
        >
          Venus reviews each service request and sends an approved quotation. Nothing is charged until a quotation is approved and
          you choose to pay its deposit.
        </EmptyState>
      ) : (
        <div className="grid gap-5">
          {quoted.map((request) => (
            <QuotationCard
              key={request.quotation.id}
              request={request}
              quotation={request.quotation}
              onPay={(installment) => setConfirming({ request, quotation: request.quotation, installment })}
            />
          ))}
        </div>
      )}

      <Card>
        <CardContent className="grid gap-2 text-sm leading-relaxed text-mut">
          <p className="font-semibold text-ink">How milestone payments work</p>
          <p>
            Each approved quotation is paid in three milestones: a 40% deposit before work begins, 40% when the project is completed
            and 20% after you receive the service. Venus marks a milestone paid only after Paystack confirms the payment to our
            servers. Venus never asks for your card PIN or mobile money PIN.
          </p>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(confirming)}
        onClose={() => (busy ? undefined : setConfirming(null))}
        title="Continue to secure payment"
        description={confirming ? `${confirming.request.service_title} · ${label(stageLabels, confirming.installment.stage)}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={startPayment} loading={busy}>
              {confirming?.installment.status === "pending" ? "Continue payment" : `Pay ${formatKES(confirming?.installment.amount_kes)}`}
            </Button>
          </>
        }
      >
        {confirming ? (
          <div className="grid gap-3 text-sm leading-relaxed text-mut">
            <p>
              You will pay <strong className="text-ink">{formatKES(confirming.installment.amount_kes)}</strong> for the{" "}
              {STAGE_DESCRIPTIONS[confirming.installment.stage] ?? "payment milestone"}. Venus checks this milestone first, then opens
              the secure Venus payment page, which hands you over to Paystack.
            </p>
            {confirming.installment.status === "link_issued" ? (
              <p>Starting payment here replaces any earlier payment link for this milestone, including one sent by email.</p>
            ) : null}
            {confirming.installment.status === "pending" ? (
              <p>Venus will first check your previous attempt with Paystack so you are never charged twice.</p>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

function QuotationCard({
  request,
  quotation,
  onPay,
}: {
  request: ServiceRequest;
  quotation: Quotation;
  onPay: (installment: Installment) => void;
}) {
  const paid = paidSoFar(quotation);
  const progress = quotation.total_kes > 0 ? (paid / quotation.total_kes) * 100 : 0;
  const cancelled = quotation.status === "cancelled";

  return (
    <Card id={`quote-${quotation.id}`} className={cancelled ? "opacity-80" : undefined}>
      <CardHeader>
        <div className="min-w-0">
          <CardTitle as="h2">
            {request.service_title}
            {request.package_name ? <span className="font-normal text-mut"> · {request.package_name}</span> : null}
          </CardTitle>
          <p className="mt-1 text-sm text-mut">
            Approved {formatDate(quotation.created_at)}
            {request.order_number ? ` · Order ${request.order_number}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {request.billing_period === "monthly" ? <Badge tone="accent">Monthly service</Badge> : null}
          <StatusBadge status={quotation.status} label={label(quotationStatusLabels, quotation.status)} />
        </div>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-end">
          <div>
            <p className="text-sm text-mut">Approved total</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-ink">{formatKES(quotation.total_kes)}</p>
          </div>
          <ProgressBar value={progress} label={`Paid so far: ${formatKES(paid)}`} />
        </div>

        <ol className="grid gap-2" aria-label="Payment milestones">
          {quotation.installments.map((installment) => {
            const action = installmentAction(installment, quotation);
            return (
              <li key={installment.id} className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ink">
                      {label(stageLabels, installment.stage)} · {Number(installment.percentage)}%
                    </p>
                    <StatusBadge status={installment.status} label={label(installmentStatusLabels, installment.status)} />
                    {installment.refunded_kes > 0 ? <Badge tone="neutral">Refunded {formatKES(installment.refunded_kes)}</Badge> : null}
                  </div>
                  <p className="mt-1 text-sm text-mut">
                    {formatKES(installment.amount_kes)} · {STAGE_DESCRIPTIONS[installment.stage] ?? "Payment milestone"}
                  </p>
                  <MilestoneNote installment={installment} cancelled={cancelled} />
                </div>
                <div className="flex flex-wrap gap-2 sm:justify-end">
                  {action === "pay" ? (
                    <Button size="sm" onClick={() => onPay(installment)}>
                      {installment.status === "failed" ? "Try payment again" : `Pay ${formatKES(installment.amount_kes)}`}
                    </Button>
                  ) : action === "resume" ? (
                    <Button size="sm" variant="secondary" onClick={() => onPay(installment)}>
                      Continue payment
                    </Button>
                  ) : action === "review" ? (
                    <ButtonLink to="/workspace/support" size="sm" variant="secondary">
                      Contact support
                    </ButtonLink>
                  ) : installment.status === "paid" ? (
                    <ButtonLink to="/workspace/receipts" size="sm" variant="ghost">
                      Receipts
                    </ButtonLink>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}

function MilestoneNote({ installment, cancelled }: { installment: Installment; cancelled: boolean }) {
  let note: string | null = null;
  if (cancelled) note = "This quotation was cancelled, so no further payments are due.";
  else if (installment.status === "paid") note = `Paid ${formatDateTime(installment.paid_at)}. Confirmed by Paystack.`;
  else if (installment.status === "locked") note = "Not due yet. Venus will notify you when this milestone is ready for payment.";
  else if (installment.status === "link_issued")
    note = installment.link_expires_at ? `A payment link is active until ${formatDateTime(installment.link_expires_at)}.` : "A payment link is active.";
  else if (installment.status === "pending") note = "A Paystack checkout was started. Continue it, or Venus will check its status first.";
  else if (installment.status === "failed") note = "The last payment attempt was not completed. You can try again.";
  else if (installment.status === "review_required")
    note = "Paystack returned details that Venus must check by hand. Please contact support before paying again.";
  if (!note) return null;
  return <p className="mt-1 text-xs text-mut">{note}</p>;
}
