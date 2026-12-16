import { useMemo, useState } from "react";
import {
  Badge,
  Button,
  ButtonLink,
  Dialog,
  EmptyState,
  ErrorState,
  IconFile,
  LoadingBlock,
  PageHeader,
  Segmented,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useToast,
  type BadgeTone,
} from "@/components/ui";
import { getMyProposals, type MyProposal } from "@/lib/api";
import { formatDate, formatKES, label } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { AudienceGate, RefreshButton } from "./components";
import { withdrawProposal } from "./freelance-api";

const STATUS_LABELS: Record<MyProposal["status"], string> = {
  pending: "Awaiting review",
  shortlisted: "Shortlisted",
  accepted: "Accepted",
  rejected: "Not selected",
  withdrawn: "Withdrawn",
};

const STATUS_TONES: Record<MyProposal["status"], BadgeTone> = {
  pending: "neutral",
  shortlisted: "accent",
  accepted: "success",
  rejected: "neutral",
  withdrawn: "neutral",
};

type Filter = "all" | "open" | "accepted" | "closed";

const FILTERS: ReadonlyArray<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "accepted", label: "Accepted" },
  { value: "closed", label: "Closed" },
];

function matches(proposal: MyProposal, filter: Filter): boolean {
  if (filter === "open") return proposal.status === "pending" || proposal.status === "shortlisted";
  if (filter === "accepted") return proposal.status === "accepted";
  if (filter === "closed") return proposal.status === "rejected" || proposal.status === "withdrawn";
  return true;
}

export default function ProposalsPage() {
  return (
    <AudienceGate allow={["freelancer"]}>
      <Proposals />
    </AudienceGate>
  );
}

function Proposals() {
  const { data, error, loading, reload } = useAsync(getMyProposals, []);
  const [filter, setFilter] = useState<Filter>("all");
  const [withdrawing, setWithdrawing] = useState<MyProposal | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const rows = useMemo(() => (data ?? []).filter((proposal) => matches(proposal, filter)), [data, filter]);

  const confirmWithdraw = async () => {
    if (!withdrawing) return;
    setBusy(true);
    try {
      await withdrawProposal(withdrawing.id);
      toast("Proposal withdrawn.", "success");
      setWithdrawing(null);
      reload();
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : "The proposal could not be withdrawn.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Freelance work"
        title="Proposals"
        description="Proposals you have sent and where each one stands."
        actions={<RefreshButton onClick={reload} loading={loading && Boolean(data)} />}
      />

      {loading && !data ? (
        <LoadingBlock label="Loading your proposals" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (data?.length ?? 0) === 0 ? (
        <EmptyState icon={<IconFile size={22} />} title="No proposals yet" action={<ButtonLink to="/workspace/jobs">Browse open jobs</ButtonLink>}>
          Proposals you send on open jobs appear here with their status.
        </EmptyState>
      ) : (
        <>
          <Segmented label="Filter proposals" value={filter} options={FILTERS} onChange={setFilter} />
          {rows.length === 0 ? (
            <p className="text-sm text-mut">No proposals match this filter.</p>
          ) : (
            <Table caption="Your proposals">
              <THead>
                <TR>
                  <TH>Job</TH>
                  <TH className="text-right">Your price</TH>
                  <TH>Status</TH>
                  <TH>Sent</TH>
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((proposal) => (
                  <TR key={proposal.id}>
                    <TD>
                      <p className="font-medium text-ink">{proposal.job?.title ?? "Job no longer available"}</p>
                      {proposal.job && proposal.job.status !== "open" ? (
                        <p className="text-xs text-mut">Job {label({}, proposal.job.status).toLowerCase()}</p>
                      ) : null}
                    </TD>
                    <TD numeric className="font-semibold">
                      {formatKES(proposal.bid_kes)}
                    </TD>
                    <TD>
                      <Badge tone={STATUS_TONES[proposal.status]}>{STATUS_LABELS[proposal.status] ?? proposal.status}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap text-mut">{formatDate(proposal.created_at)}</TD>
                    <TD className="text-right">
                      {proposal.status === "pending" || proposal.status === "shortlisted" ? (
                        <Button variant="ghost" size="sm" onClick={() => setWithdrawing(proposal)}>
                          Withdraw
                        </Button>
                      ) : null}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
          <p className="text-xs text-mut">An accepted proposal becomes a contract, shown under Contracts and payments.</p>
        </>
      )}

      <Dialog
        open={Boolean(withdrawing)}
        onClose={() => (busy ? undefined : setWithdrawing(null))}
        title="Withdraw this proposal?"
        description={withdrawing?.job?.title}
        footer={
          <>
            <Button variant="secondary" onClick={() => setWithdrawing(null)} disabled={busy}>
              Keep proposal
            </Button>
            <Button variant="danger" onClick={confirmWithdraw} loading={busy}>
              Withdraw
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-mut">You cannot send another proposal for the same job after withdrawing.</p>
      </Dialog>
    </div>
  );
}
