import { useMemo } from "react";
import {
  Badge,
  ButtonLink,
  Card,
  CardContent,
  CardHeader,
  EmptyState,
  ErrorState,
  IconCard,
  LoadingBlock,
  PageHeader,
  type BadgeTone,
} from "@/components/ui";
import { getMyContracts, type MyContract } from "@/lib/api";
import { formatDate, formatDateTime, formatKES } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { AudienceGate, PayoutNotice, RefreshButton, StatTile } from "./components";
import { getContractPayments, type ContractPayment } from "./freelance-api";

const CONTRACT_LABELS: Record<MyContract["status"], string> = {
  pending: "Awaiting start",
  active: "Active",
  completed: "Completed",
  disputed: "Under review",
  cancelled: "Cancelled",
};

const CONTRACT_TONES: Record<MyContract["status"], BadgeTone> = {
  pending: "neutral",
  active: "accent",
  completed: "success",
  disputed: "warning",
  cancelled: "neutral",
};

const PAYMENT_LABELS: Record<ContractPayment["status"], string> = {
  initiated: "Started",
  pending: "Pending",
  awaiting_confirmation: "Confirming M-Pesa",
  succeeded: "Received by Venus",
  failed: "Failed",
  cancelled: "Cancelled",
  timeout: "Timed out",
  review_required: "Under review",
};

const PAYMENT_TONES: Record<ContractPayment["status"], BadgeTone> = {
  initiated: "neutral",
  pending: "warning",
  awaiting_confirmation: "warning",
  succeeded: "success",
  failed: "danger",
  cancelled: "neutral",
  timeout: "neutral",
  review_required: "danger",
};

async function loadContracts(): Promise<{ contracts: MyContract[]; payments: ContractPayment[] }> {
  const contracts = await getMyContracts();
  const payments = await getContractPayments(contracts.map((contract) => contract.id));
  return { contracts, payments };
}

export default function ContractsPage() {
  return (
    <AudienceGate allow={["freelancer"]}>
      <Contracts />
    </AudienceGate>
  );
}

function Contracts() {
  const { data, error, loading, reload } = useAsync(loadContracts, []);
  const paymentsByContract = useMemo(() => {
    const map = new Map<string, ContractPayment[]>();
    for (const payment of data?.payments ?? []) {
      const list = map.get(payment.contract_id) ?? [];
      list.push(payment);
      map.set(payment.contract_id, list);
    }
    return map;
  }, [data]);

  const contracts = data?.contracts ?? [];
  const activeValue = contracts.filter((contract) => contract.status === "active").reduce((sum, contract) => sum + contract.amount_kes, 0);
  const completedValue = contracts.filter((contract) => contract.status === "completed").reduce((sum, contract) => sum + contract.amount_kes, 0);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Freelance work"
        title="Contracts and payments"
        description="Contracts agreed with you, and the client payments Venus has recorded against them."
        actions={<RefreshButton onClick={reload} loading={loading && Boolean(data)} />}
      />

      <PayoutNotice />

      {loading && !data ? (
        <LoadingBlock label="Loading your contracts" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : contracts.length === 0 ? (
        <EmptyState icon={<IconCard size={22} />} title="No contracts yet" action={<ButtonLink to="/workspace/jobs">Browse open jobs</ButtonLink>}>
          When a client accepts one of your proposals, the contract appears here.
        </EmptyState>
      ) : (
        <>
          <section aria-label="Contract totals" className="grid gap-3 sm:grid-cols-3">
            <StatTile label="Contracts" value={contracts.length} hint="All statuses" />
            <StatTile label="Active contract value" value={formatKES(activeValue)} hint="Agreed amounts on active contracts" />
            <StatTile label="Completed contract value" value={formatKES(completedValue)} hint="Agreed amounts on completed contracts" />
          </section>
          <ul className="grid gap-4">
            {contracts.map((contract) => {
              const payments = paymentsByContract.get(contract.id) ?? [];
              const received = payments.filter((payment) => payment.status === "succeeded").reduce((sum, payment) => sum + payment.amount_kes, 0);
              return (
                <li key={contract.id}>
                  <Card>
                    <CardHeader className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold text-ink">{contract.job?.title ?? "Contract"}</h2>
                        <p className="mt-0.5 text-xs text-mut">
                          Agreed {formatDate(contract.created_at)} · last updated {formatDate(contract.updated_at)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={CONTRACT_TONES[contract.status]}>{CONTRACT_LABELS[contract.status] ?? contract.status}</Badge>
                        <span className="text-base font-semibold text-ink">{formatKES(contract.amount_kes)}</span>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <p className="text-sm font-semibold text-ink">Client payments</p>
                      {payments.length === 0 ? (
                        <p className="mt-1 text-sm text-mut">No client payments recorded on this contract yet.</p>
                      ) : (
                        <>
                          <p className="mt-1 text-sm text-mut">
                            {formatKES(received)} of {formatKES(contract.amount_kes)} received by Venus.
                          </p>
                          <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
                            {payments.map((payment) => (
                              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                                <span className="text-mut">{formatDateTime(payment.created_at)}</span>
                                <span className="flex flex-col items-end gap-1">
                                  <span className="flex items-center gap-2">
                                    <span className="font-semibold text-ink">{formatKES(payment.amount_kes)}</span>
                                    <Badge tone={PAYMENT_TONES[payment.status] ?? "neutral"}>{PAYMENT_LABELS[payment.status] ?? payment.status}</Badge>
                                  </span>
                                  {payment.status === "awaiting_confirmation" ? (
                                    <span className="text-xs text-mut">We've received your M-Pesa payment and are confirming it. No need to pay again.</span>
                                  ) : null}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
