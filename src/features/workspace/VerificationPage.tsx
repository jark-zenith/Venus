import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  IconCheck,
  IconClock,
  LoadingBlock,
  PageHeader,
  buttonClasses,
} from "@/components/ui";
import { getMyFreelancerVerification, type FreelancerVerification } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { AudienceGate, RefreshButton } from "./components";

export default function VerificationPage() {
  return (
    <AudienceGate allow={["freelancer"]}>
      <Verification />
    </AudienceGate>
  );
}

function Verification() {
  const { data, error, loading, reload } = useAsync(getMyFreelancerVerification, []);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Freelance work"
        title="Verification"
        description="Venus checks every freelancer's identity by hand before assigning project work."
        actions={<RefreshButton onClick={reload} loading={loading && Boolean(data)} />}
      />
      {loading && !data ? (
        <LoadingBlock label="Checking your verification" rows={2} />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : data ? (
        <VerificationDetails data={data} />
      ) : null}
    </div>
  );
}

function VerificationDetails({ data }: { data: FreelancerVerification }) {
  const state = data.status?.verification_status ?? "pending";
  const submitted = Boolean(data.applicationSubmittedAt);
  const verified = state === "verified";

  const steps: Array<{ title: string; done: boolean; detail: string }> = [
    {
      title: "Accept the Freelancer Agreement",
      done: data.agreementAccepted,
      detail: data.agreementAccepted ? "Accepted." : "Accept it as part of the verification form.",
    },
    {
      title: "Submit your details and ID document",
      done: submitted,
      detail: submitted ? `Submitted ${formatDateTime(data.applicationSubmittedAt)}.` : "Not submitted yet.",
    },
    {
      title: "Review by Venus",
      done: verified,
      detail: verified ? "You are verified." : state === "rejected" ? "Venus needs more information." : submitted ? "In review." : "Starts after you submit.",
    },
  ];

  return (
    <>
      {verified ? (
        <Alert tone="success" title="You are verified">
          Venus can now add you to project teams. Assigned work appears under Assigned projects and My tasks.
        </Alert>
      ) : state === "rejected" ? (
        <Alert tone="warning" title="Venus needs more information">
          {data.status?.review_note || "Please review your details and submit them again."}
        </Alert>
      ) : submitted ? (
        <Alert tone="info" title="Your verification is under review">
          Venus reviews details by hand and will email you when the review is complete.
        </Alert>
      ) : null}

      {data.status?.is_suspended ? (
        <Alert tone="danger" title="Your account is suspended">
          Verification changes are paused. Please contact Venus support.
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Verification steps</CardTitle>
            <CardDescription>Your ID document is stored privately and only Venus reviewers can open it.</CardDescription>
          </div>
          <Badge tone={verified ? "success" : state === "rejected" ? "warning" : "neutral"}>
            {verified ? "Verified" : state === "rejected" ? "More information needed" : submitted ? "In review" : "Not started"}
          </Badge>
        </CardHeader>
        <CardContent className="grid gap-4">
          <ol className="grid gap-2">
            {steps.map((step, index) => (
              <li key={step.title} className="flex items-start gap-3 rounded-xl border border-line p-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold",
                    step.done ? "bg-ok-soft text-ok" : "bg-card text-mut",
                  )}
                >
                  {step.done ? <IconCheck size={15} /> : index === 2 && submitted ? <IconClock size={15} /> : index + 1}
                </span>
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {step.title}
                    <span className="sr-only">{step.done ? " (done)" : " (not done)"}</span>
                  </p>
                  <p className="text-xs text-mut">{step.detail}</p>
                </div>
              </li>
            ))}
          </ol>
          {data.applicationUpdatedAt && data.applicationUpdatedAt !== data.applicationSubmittedAt ? (
            <p className="text-xs text-mut">Details last updated {formatDateTime(data.applicationUpdatedAt)}.</p>
          ) : null}
          {!verified && !data.status?.is_suspended ? (
            <div>
              {/* The existing /verify page handles the form, agreement and private ID upload. */}
              <a href="/verify" className={buttonClasses("primary", "md")}>
                {submitted ? "Update my verification details" : "Start verification"}
              </a>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </>
  );
}
