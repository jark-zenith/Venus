import { Link } from "@/app/router";
import {
  Alert,
  ButtonLink,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  IconArrowRight,
  IconCheck,
  IconLayers,
  LoadingBlock,
  PageHeader,
  StatusBadge,
} from "@/components/ui";
import {
  getMyAccountStatus,
  getMyAssignedTasks,
  getMyContracts,
  getMyFreelancerVerification,
  getMyProjectMemberships,
  getMyProjects,
  getMyProposals,
  getOpenJobs,
  loadMyServiceRequests,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { FeatureUnavailableError } from "@/lib/errors";
import {
  formatCalendarDate,
  formatDate,
  formatKES,
  label,
  nairobiToday,
  requestStatusLabels,
  stageLabels,
  taskStatusLabels,
} from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { PayoutNotice, StatTile } from "./components";
import { useWorkspace } from "./context";
import { milestonesNeedingAction } from "./installments";

/** Run a loader but turn "not enabled yet" into null so one missing feature cannot blank the page. */
async function optional<T>(loader: () => Promise<T>): Promise<T | null> {
  try {
    return await loader();
  } catch (failure) {
    if (failure instanceof FeatureUnavailableError) return null;
    throw failure;
  }
}

export default function OverviewPage() {
  const { audience } = useWorkspace();
  if (audience === "client") return <ClientOverview />;
  if (audience === "freelancer") return <FreelancerOverview />;
  if (audience === "team") return <TeamOverview />;
  return <SetupOverview />;
}

function Greeting({ description }: { description: string }) {
  const { profile } = useAuth();
  const first = profile?.first_name?.trim();
  return <PageHeader eyebrow="Workspace" title={first ? `Welcome back, ${first}` : "Welcome to your workspace"} description={description} />;
}

function ClientOverview() {
  const { unread } = useWorkspace();
  const { data, error, loading, reload } = useAsync(async () => {
    const [requests, projects] = await Promise.all([loadMyServiceRequests(), optional(getMyProjects)]);
    return { ...requests, projects };
  }, []);

  if (loading && !data) return <LoadingBlock label="Loading your workspace" />;
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  const requests = data?.requests ?? [];
  const projects = data?.projects ?? null;
  const openRequests = requests.filter((item) => ["new", "contacted", "quoted"].includes(item.status));
  const actions = milestonesNeedingAction(requests);
  const payable = actions.filter((item) => item.action === "pay" || item.action === "resume");
  const dueTotal = payable.reduce((sum, item) => sum + item.installment.amount_kes, 0);
  const activeProjects = projects?.filter((project) => ["planning", "active", "on_hold"].includes(project.status)) ?? [];

  return (
    <div className="grid gap-6">
      <Greeting description="Track your orders, approved quotations, milestone payments and project progress in one place." />

      <section aria-label="Summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Open service requests" value={openRequests.length} hint="Being reviewed by Venus" to="/workspace/requests" />
        <StatTile
          label="Payments due"
          value={payable.length ? formatKES(dueTotal) : "None"}
          hint={payable.length ? `${payable.length} milestone${payable.length === 1 ? "" : "s"} ready to pay` : "Nothing to pay right now"}
          to="/workspace/quotations"
        />
        <StatTile
          label="Active projects"
          value={projects ? activeProjects.length : "—"}
          hint={projects ? "Planning, active or on hold" : "Project tracking is being enabled"}
          to="/workspace/projects"
        />
        <StatTile label="Unread notifications" value={unread} hint="Updates on orders and payments" to="/workspace/notifications" />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Next steps</CardTitle>
              <CardDescription>Things that need your attention.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="pt-3">
            {actions.length === 0 && openRequests.length === 0 ? (
              <div className="flex items-start gap-3 rounded-xl bg-card p-4 text-sm">
                <IconCheck className="mt-0.5 shrink-0 text-ok" />
                <div>
                  <p className="font-semibold text-ink">You are all caught up</p>
                  <p className="mt-1 text-mut">
                    When you order a service, Venus reviews your requirements and sends an approved quotation before any payment is due.
                  </p>
                </div>
              </div>
            ) : (
              <ul className="grid gap-2">
                {actions.slice(0, 6).map((item) => (
                  <li key={item.installment.id}>
                    <Link
                      to={`/workspace/quotations#quote-${item.quotation.id}`}
                      className="flex items-center gap-3 rounded-xl border border-line p-3 text-sm hover:bg-card"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-ink">
                          {item.action === "review"
                            ? `${label(stageLabels, item.installment.stage)} payment is under review`
                            : item.action === "resume"
                              ? `Finish paying the ${label(stageLabels, item.installment.stage).toLowerCase()}`
                              : `Pay the ${label(stageLabels, item.installment.stage).toLowerCase()}`}
                        </p>
                        <p className="truncate text-mut">
                          {item.request.service_title} · {formatKES(item.installment.amount_kes)}
                        </p>
                      </div>
                      <IconArrowRight className="shrink-0 text-mut" />
                    </Link>
                  </li>
                ))}
                {openRequests.slice(0, Math.max(0, 6 - actions.length)).map((request) => (
                  <li key={request.id}>
                    <Link to="/workspace/requests" className="flex items-center gap-3 rounded-xl border border-line p-3 text-sm hover:bg-card">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-ink">{request.service_title}</p>
                        <p className="truncate text-mut">
                          {label(requestStatusLabels, request.status)} · sent {formatDate(request.created_at)}
                        </p>
                      </div>
                      <StatusBadge status={request.status} label={label(requestStatusLabels, request.status)} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Order something new</CardTitle>
              <CardDescription>Choose a service and package, then describe what you need.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3 pt-3 text-sm text-mut">
            <ol className="grid gap-2">
              <li>1. Pick a service and package from the live catalogue.</li>
              <li>2. Describe your requirements and submit your order.</li>
              <li>3. Venus reviews it and sends an approved quotation.</li>
              <li>4. Pay the 40% deposit securely through Paystack to start.</li>
            </ol>
            <div className="flex flex-wrap gap-2 pt-1">
              <ButtonLink to="/services" size="sm">
                Browse services
              </ButtonLink>
              <ButtonLink to="/services/compare" size="sm" variant="secondary">
                Compare packages
              </ButtonLink>
            </div>
          </CardContent>
        </Card>
      </div>

      {data?.limited ? (
        <Alert tone="info" title="Quotations and project tracking are being enabled">
          Your past requests are listed, but approved quotations, workspace payments and project progress will appear once this
          update is switched on. Until then, use the secure payment link Venus emails you.
        </Alert>
      ) : null}

      <section aria-labelledby="recent-requests">
        <div className="mb-3 flex items-end justify-between gap-3">
          <h2 id="recent-requests" className="text-lg font-semibold tracking-tight text-ink">
            Recent service requests
          </h2>
          <Link to="/workspace/requests" className="text-sm font-semibold text-link underline-offset-4 hover:underline">
            View all
          </Link>
        </div>
        {requests.length === 0 ? (
          <EmptyState
            icon={<IconLayers size={22} />}
            title="No service requests yet"
            action={<ButtonLink to="/services">Browse services</ButtonLink>}
          >
            Orders you submit and quote requests you send while signed in appear here.
          </EmptyState>
        ) : (
          <ul className="grid gap-2">
            {requests.slice(0, 5).map((request) => (
              <li key={request.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-4 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">
                    {request.service_title}
                    {request.package_name ? <span className="font-normal text-mut"> · {request.package_name}</span> : null}
                  </p>
                  <p className="text-mut">
                    Sent {formatDate(request.created_at)}
                    {request.order_number ? ` · Order ${request.order_number}` : ""}
                  </p>
                </div>
                <StatusBadge status={request.status} label={label(requestStatusLabels, request.status)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function FreelancerOverview() {
  const { data, error, loading, reload } = useAsync(async () => {
    const [verification, jobs, proposals, contracts, tasks] = await Promise.all([
      getMyFreelancerVerification(),
      getOpenJobs(),
      getMyProposals(),
      getMyContracts(),
      optional(getMyAssignedTasks),
    ]);
    return { verification, jobs, proposals, contracts, tasks };
  }, []);

  if (loading && !data) return <LoadingBlock label="Loading your workspace" />;
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const status = data.verification.status;
  const verified = status?.verification_status === "verified";
  const openTasks = data.tasks?.filter((task) => task.status !== "done") ?? null;
  const today = nairobiToday();

  return (
    <div className="grid gap-6">
      <Greeting description="Your verification, work with Venus and assigned project tasks." />

      {verified ? null : (
        <Alert
          tone={status?.verification_status === "rejected" ? "warning" : "info"}
          title={
            status?.verification_status === "rejected"
              ? "Venus needs more information to verify you"
              : data.verification.applicationSubmittedAt
                ? "Your verification is under review"
                : "Verify your freelancer account"
          }
          action={
            <ButtonLink to="/workspace/verification" size="sm" variant="secondary">
              View verification
            </ButtonLink>
          }
        >
          {data.verification.applicationSubmittedAt
            ? "Venus reviews verification details by hand and will email you when the review is complete."
            : "Submit your details and accept the Freelancer Agreement so Venus can consider you for work."}
        </Alert>
      )}

      <section aria-label="Summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Verification"
          value={verified ? "Verified" : label({ pending: "Pending", rejected: "More info needed" }, status?.verification_status ?? "pending")}
          to="/workspace/verification"
        />
        <StatTile label="Open jobs" value={data.jobs.length} hint="Briefs published by Venus" to="/workspace/jobs" />
        <StatTile
          label="Active contracts"
          value={data.contracts.filter((contract) => ["pending", "active"].includes(contract.status)).length}
          to="/workspace/contracts"
        />
        <StatTile
          label="Open tasks"
          value={openTasks ? openTasks.length : "—"}
          hint={openTasks ? "Assigned to you" : "Project tasks are being enabled"}
          to="/workspace/tasks"
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Upcoming tasks</CardTitle>
              <CardDescription>Tasks assigned to you on Venus projects.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="pt-3">
            {!openTasks ? (
              <p className="text-sm text-mut">Project tasks will appear here once project tracking is switched on.</p>
            ) : openTasks.length === 0 ? (
              <p className="text-sm text-mut">You have no open tasks.</p>
            ) : (
              <ul className="grid gap-2">
                {openTasks.slice(0, 5).map((task) => (
                  <li key={task.id} className="flex items-center gap-3 rounded-xl border border-line p-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-ink">{task.title}</p>
                      <p className="truncate text-mut">
                        {task.project?.name ?? "Project"} · {task.due_date ? `due ${formatCalendarDate(task.due_date)}` : "no due date"}
                        {task.due_date && task.due_date < today ? " · overdue" : ""}
                      </p>
                    </div>
                    <StatusBadge status={task.status} label={label(taskStatusLabels, task.status)} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <PayoutNotice />
      </div>
    </div>
  );
}

function TeamOverview() {
  const { teamApplication } = useWorkspace();
  const { isStaff } = useAuth();
  const approved = teamApplication?.status === "approved";
  const { data, error, loading, reload } = useAsync(async () => {
    if (!approved && !isStaff) return null;
    const [memberships, tasks] = await Promise.all([optional(getMyProjectMemberships), optional(getMyAssignedTasks)]);
    return { memberships, tasks };
  }, [approved, isStaff]);

  const status = teamApplication?.status ?? "pending";
  return (
    <div className="grid gap-6">
      <Greeting description="Your Venus team application and project work." />
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Venus team application</CardTitle>
            <CardDescription>
              {teamApplication ? `Submitted ${formatDate(teamApplication.submitted_at)}` : "Application details"}
            </CardDescription>
          </div>
          <StatusBadge
            status={status === "approved" ? "completed" : status === "rejected" ? "lost" : "pending"}
            label={status === "approved" ? "Approved" : status === "rejected" ? "Not approved" : "Awaiting review"}
          />
        </CardHeader>
        <CardContent className="pt-3 text-sm leading-relaxed text-mut">
          {status === "approved"
            ? "Your team account has been approved. A Venus project lead adds you to projects; they will then appear under Assigned projects."
            : status === "rejected"
              ? teamApplication?.review_note || "Your application was not approved. Contact Venus for more information."
              : "Your application is awaiting review. Venus will contact you by email; you can sign in again at any time to check its status."}
        </CardContent>
      </Card>

      {approved || isStaff ? (
        loading && !data ? (
          <LoadingBlock label="Loading your project work" rows={2} />
        ) : error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : (
          <section aria-label="Project work" className="grid gap-3 sm:grid-cols-2">
            <StatTile
              label="Assigned projects"
              value={data?.memberships ? data.memberships.length : "—"}
              hint={data?.memberships ? undefined : "Project tracking is being enabled"}
              to="/workspace/assigned"
            />
            <StatTile
              label="Open tasks"
              value={data?.tasks ? data.tasks.filter((task) => task.status !== "done").length : "—"}
              hint={data?.tasks ? undefined : "Project tracking is being enabled"}
              to="/workspace/tasks"
            />
          </section>
        )
      ) : null}
    </div>
  );
}

function SetupOverview() {
  const { data } = useAsync(() => optional(getMyAccountStatus), []);
  return (
    <div className="grid gap-6">
      <Greeting description="One more step before your workspace is ready." />
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Finish setting up your account</CardTitle>
            <CardDescription>Choose how you will use Venus.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 pt-3 text-sm leading-relaxed text-mut">
          <p>
            Your account does not have an account type yet. This usually happens after signing in with Google for the first time.
            Choose a client account to order services, or apply to join the Venus team. The choice is made once on your account page.
          </p>
          {data?.is_suspended ? null : (
            <div>
              <ButtonLink to="/account">
                Choose my account type
                <IconArrowRight />
              </ButtonLink>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
