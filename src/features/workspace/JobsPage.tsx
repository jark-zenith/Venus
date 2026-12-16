import { useMemo, useState, type FormEvent } from "react";
import { Link } from "@/app/router";
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconBriefcase,
  IconSearch,
  Input,
  LoadingBlock,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from "@/components/ui";
import { getOpenJobs, type OpenJob } from "@/lib/api";
import { formatDate, formatKES } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { AudienceGate, PayoutNotice, RefreshButton } from "./components";
import { useWorkspace } from "./context";
import { BID_MAX_KES, BID_MIN_KES, COVER_LETTER_MAX, COVER_LETTER_MIN, getMyProposalJobIds, submitProposal } from "./freelance-api";

export default function JobsPage() {
  return (
    <AudienceGate allow={["freelancer"]}>
      <Jobs />
    </AudienceGate>
  );
}

async function loadJobs(): Promise<{ jobs: OpenJob[]; proposed: Set<string> }> {
  const [jobs, proposed] = await Promise.all([getOpenJobs(), getMyProposalJobIds()]);
  return { jobs, proposed };
}

function Jobs() {
  const { accountStatus } = useWorkspace();
  const { data, error, loading, reload } = useAsync(loadJobs, []);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [selected, setSelected] = useState<OpenJob | null>(null);
  const verified = accountStatus?.verification_status === "verified" && !accountStatus.is_suspended;

  const categories = useMemo(() => Array.from(new Set((data?.jobs ?? []).map((job) => job.category))).sort(), [data]);
  const jobs = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.jobs ?? []).filter(
      (job) =>
        (category === "all" || job.category === category) &&
        (!term || job.title.toLowerCase().includes(term) || job.description.toLowerCase().includes(term)),
    );
  }, [data, search, category]);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Freelance work"
        title="Jobs"
        description="Open briefs published on Venus. Verified freelancers can send a proposal with their price."
        actions={<RefreshButton onClick={reload} loading={loading && Boolean(data)} />}
      />

      {!verified ? (
        <Alert
          tone="info"
          title={accountStatus?.is_suspended ? "Your account is suspended" : "Get verified to send proposals"}
          action={
            accountStatus?.is_suspended ? undefined : (
              <ButtonLink to="/workspace/verification" size="sm" variant="secondary">
                View verification
              </ButtonLink>
            )
          }
        >
          {accountStatus?.is_suspended
            ? "You can browse jobs, but proposals are paused. Contact Venus support for help."
            : "You can browse open jobs now. Proposals open once Venus has verified your identity."}
        </Alert>
      ) : null}

      {loading && !data ? (
        <LoadingBlock label="Loading open jobs" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (data?.jobs.length ?? 0) === 0 ? (
        <EmptyState icon={<IconBriefcase size={22} />} title="No open jobs right now">
          New briefs appear here as soon as they are published. Check back soon.
        </EmptyState>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
            <label className="relative block">
              <span className="sr-only">Search jobs</span>
              <IconSearch size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mut" />
              <Input className="pl-10" type="search" placeholder="Search jobs" value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
            <label>
              <span className="sr-only">Category</span>
              <Select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="all">All categories</option>
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          {jobs.length === 0 ? (
            <p className="text-sm text-mut">No jobs match your search.</p>
          ) : (
            <ul className="grid gap-4">
              {jobs.map((job) => {
                const proposed = data!.proposed.has(job.id);
                return (
                  <li key={job.id}>
                    <Card className="p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="text-base font-semibold text-ink">{job.title}</h2>
                          <p className="mt-1 text-xs text-mut">
                            {job.category} · posted {formatDate(job.created_at)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-mut">Budget</p>
                          <p className="text-base font-semibold text-ink">{formatKES(job.budget_kes)}</p>
                        </div>
                      </div>
                      <p className="mt-3 line-clamp-5 whitespace-pre-line text-sm leading-relaxed text-mut">{job.description}</p>
                      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                        {proposed ? (
                          <>
                            <Badge tone="success">Proposal sent</Badge>
                            <Link to="/workspace/proposals" className="text-sm font-semibold text-link underline-offset-4 hover:underline">
                              View proposals
                            </Link>
                          </>
                        ) : (
                          <Button size="sm" onClick={() => setSelected(job)} disabled={!verified}>
                            Send a proposal
                          </Button>
                        )}
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <PayoutNotice />

      <ProposalDialog
        job={selected}
        onClose={() => setSelected(null)}
        onSent={() => {
          setSelected(null);
          reload();
        }}
      />
    </div>
  );
}

function ProposalDialog({ job, onClose, onSent }: { job: OpenJob | null; onClose: () => void; onSent: () => void }) {
  const toast = useToast();
  const [cover, setCover] = useState("");
  const [bid, setBid] = useState("");
  const [errors, setErrors] = useState<{ cover?: string; bid?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const close = () => {
    if (sending) return;
    setCover("");
    setBid("");
    setErrors({});
    setFailure(null);
    onClose();
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!job || sending) return;
    setFailure(null);
    const letter = cover.trim();
    const amount = bid.replace(/[\s,]/g, "");
    const nextErrors: typeof errors = {};
    if (letter.length < COVER_LETTER_MIN) nextErrors.cover = `Write at least ${COVER_LETTER_MIN} characters.`;
    else if (letter.length > COVER_LETTER_MAX) nextErrors.cover = `Keep it under ${COVER_LETTER_MAX} characters.`;
    if (!/^\d+$/.test(amount) || Number(amount) < BID_MIN_KES || Number(amount) > BID_MAX_KES) {
      nextErrors.bid = `Enter a whole number of shillings between ${formatKES(BID_MIN_KES)} and ${formatKES(BID_MAX_KES)}.`;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSending(true);
    try {
      await submitProposal({ jobId: job.id, coverLetter: letter, bidKes: Number(amount) });
      toast("Your proposal has been sent.", "success");
      setCover("");
      setBid("");
      onSent();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Your proposal could not be sent.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={Boolean(job)} onClose={close} title="Send a proposal" description={job ? `${job.title} · budget ${formatKES(job.budget_kes)}` : undefined}>
      <form id="proposal-form" onSubmit={onSubmit} noValidate className="grid gap-4">
        {failure ? <Alert tone="danger">{failure}</Alert> : null}
        <Field label="Your price (KES)" hint="The full amount you would charge for this job." error={errors.bid}>
          {({ id, describedBy, invalid }) => (
            <Input id={id} inputMode="numeric" aria-describedby={describedBy} aria-invalid={invalid} value={bid} onChange={(event) => setBid(event.target.value)} />
          )}
        </Field>
        <Field label="Cover letter" hint="Explain how you would approach the work and share relevant experience." error={errors.cover}>
          {({ id, describedBy, invalid }) => (
            <Textarea id={id} rows={7} maxLength={COVER_LETTER_MAX} aria-describedby={describedBy} aria-invalid={invalid} value={cover} onChange={(event) => setCover(event.target.value)} />
          )}
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={sending}>
            Cancel
          </Button>
          <Button type="submit" loading={sending}>
            Send proposal
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
