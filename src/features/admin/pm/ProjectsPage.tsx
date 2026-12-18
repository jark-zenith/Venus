import { useMemo, useState } from "react";
import { Link, useRouter } from "@/app/router";
import {
  Alert,
  Button,
  EmptyState,
  ErrorState,
  IconFolder,
  IconPlus,
  IconSearch,
  Input,
  LoadingBlock,
  PageHeader,
  ProgressBar,
  Segmented,
  StatusBadge,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { listMembers, listProjects, listTasks, listWonRequestsWithoutProject, type ProjectRow, type WonRequest } from "@/lib/admin-api";
import { formatCalendarDate, formatDate, formatNumber, label, nairobiToday, projectStatusLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RequirePermission } from "../shared/access";
import { useServiceTitles } from "../shared/people";
import { OPEN_PROJECT_STATUSES, ProjectFormDialog, isProjectOverdue, isTaskOverdue, projectPath, requestLabel } from "./shared";

type Filter = "open" | "planning" | "active" | "on_hold" | "completed" | "cancelled" | "all";

const FILTERS: ReadonlyArray<{ value: Filter; label: string }> = [
  { value: "open", label: "Open" },
  { value: "active", label: "Active" },
  { value: "planning", label: "Planning" },
  { value: "on_hold", label: "On hold" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];

export default function ProjectsPage() {
  return (
    <RequirePermission anyOf={["projects.manage"]}>
      <Projects />
    </RequirePermission>
  );
}

interface ProjectStats {
  total: number;
  done: number;
  overdue: number;
  members: number;
}

function Projects() {
  const { navigate } = useRouter();
  const serviceTitle = useServiceTitles();
  const data = useAsync(async () => {
    const [projects, tasks, members] = await Promise.all([listProjects(), listTasks(), listMembers()]);
    return { projects, tasks, members };
  }, []);
  const won = useAsync(listWonRequestsWithoutProject, []);
  const [filter, setFilter] = useState<Filter>("open");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState<{ request: WonRequest | null } | null>(null);

  const today = nairobiToday();
  const stats = useMemo(() => {
    const map = new Map<string, ProjectStats>();
    const entry = (id: string) => {
      let value = map.get(id);
      if (!value) {
        value = { total: 0, done: 0, overdue: 0, members: 0 };
        map.set(id, value);
      }
      return value;
    };
    for (const task of data.data?.tasks ?? []) {
      const value = entry(task.project_id);
      value.total += 1;
      if (task.status === "done") value.done += 1;
      if (isTaskOverdue(task, today)) value.overdue += 1;
    }
    for (const member of data.data?.members ?? []) entry(member.project_id).members += 1;
    return map;
  }, [data.data, today]);

  const projects = data.data?.projects ?? [];
  const query = search.trim().toLowerCase();
  const rows = projects.filter((project) => {
    if (filter === "open" && !OPEN_PROJECT_STATUSES.has(project.status)) return false;
    if (filter !== "open" && filter !== "all" && project.status !== filter) return false;
    if (!query) return true;
    return [project.name, project.summary, project.request?.name, project.request?.company].some((value) => value?.toLowerCase().includes(query));
  });

  const counts = {
    active: projects.filter((project) => project.status === "active").length,
    planning: projects.filter((project) => project.status === "planning").length,
    onHold: projects.filter((project) => project.status === "on_hold").length,
    overdue: projects.filter((project) => isProjectOverdue(project, today)).length,
  };
  const waiting = won.data ?? [];

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Project management"
        title="Projects"
        description="Delivery projects for approved service requests and internal work. Customers see progress only for projects linked to their request."
        actions={
          <Button onClick={() => setCreating({ request: null })}>
            <IconPlus size={16} />
            New project
          </Button>
        }
      />

      {won.error && !won.data ? <ErrorState error={won.error} onRetry={won.reload} /> : null}
      {waiting.length > 0 ? (
        <Alert tone="info" title={`${formatNumber(waiting.length)} approved request${waiting.length === 1 ? " has" : "s have"} no project yet`}>
          <ul className="mt-1 grid gap-2">
            {waiting.slice(0, 5).map((request) => (
              <li key={request.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-ink">
                  <strong>{request.company || request.name}</strong> · {serviceTitle(request.service)}
                  {request.package_name ? ` · ${request.package_name}` : ""} <span className="text-mut">(requested {formatDate(request.created_at)})</span>
                </span>
                <Button size="sm" variant="secondary" onClick={() => setCreating({ request })}>
                  Create project
                </Button>
              </li>
            ))}
          </ul>
          {waiting.length > 5 ? <p className="mt-2">Pick the others from the list in “New project”.</p> : null}
        </Alert>
      ) : null}

      {data.error && !data.data ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : !data.data ? (
        <LoadingBlock label="Loading projects" />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<IconFolder size={22} />}
          title="No projects yet"
          action={
            <Button onClick={() => setCreating({ request: null })}>
              <IconPlus size={16} />
              Create the first project
            </Button>
          }
        >
          Create a project when a service request is approved, or for internal work.
        </EmptyState>
      ) : (
        <>
          <section aria-label="Project totals" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Active" value={counts.active} onClick={() => setFilter("active")} />
            <Tile label="Planning" value={counts.planning} onClick={() => setFilter("planning")} />
            <Tile label="On hold" value={counts.onHold} onClick={() => setFilter("on_hold")} />
            <Tile label="Open and past due date" value={counts.overdue} danger={counts.overdue > 0} onClick={() => setFilter("open")} />
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented label="Filter projects by status" value={filter} options={FILTERS} onChange={setFilter} />
            <label className="relative w-full sm:w-72">
              <span className="sr-only">Search projects</span>
              <IconSearch size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mut" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or customer" className="h-10 pl-9" />
            </label>
          </div>

          {rows.length === 0 ? (
            <p className="text-sm text-mut">No projects match these filters.</p>
          ) : (
            <Table caption="Projects">
              <THead>
                <TR>
                  <TH>Project</TH>
                  <TH>Status</TH>
                  <TH>Dates</TH>
                  <TH className="min-w-44">Tasks</TH>
                  <TH className="text-right">Team</TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((project) => (
                  <ProjectRowView key={project.id} project={project} stats={stats.get(project.id)} serviceTitle={serviceTitle} today={today} />
                ))}
              </TBody>
            </Table>
          )}
        </>
      )}

      <ProjectFormDialog
        open={creating !== null}
        onClose={() => setCreating(null)}
        wonRequests={waiting}
        initialRequest={creating?.request ?? null}
        serviceTitle={serviceTitle}
        onSaved={(project) => {
          won.reload();
          if (project) navigate(projectPath(project.id));
          else data.reload();
        }}
      />
    </div>
  );
}

function Tile({ label: text, value, danger, onClick }: { label: string; value: number; danger?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-2xl border border-line bg-surface p-4 text-left transition-colors hover:border-acc/50 hover:bg-card sm:p-5"
    >
      <span className="block text-sm text-mut">{text}</span>
      <span className={cn("mt-1.5 block text-2xl font-semibold tracking-tight", danger ? "text-er" : "text-ink")}>{formatNumber(value)}</span>
    </button>
  );
}

function ProjectRowView({
  project,
  stats,
  serviceTitle,
  today,
}: {
  project: ProjectRow;
  stats: ProjectStats | undefined;
  serviceTitle: (key: string | null | undefined) => string;
  today: string;
}) {
  const customer = requestLabel(project, serviceTitle);
  const overdue = isProjectOverdue(project, today);
  const total = stats?.total ?? 0;
  const done = stats?.done ?? 0;
  return (
    <TR>
      <TD>
        <Link to={projectPath(project.id)} className="font-semibold text-ink underline-offset-4 hover:text-link hover:underline">
          {project.name}
        </Link>
        <p className="mt-0.5 text-xs text-mut">{customer ?? "Internal project"}</p>
      </TD>
      <TD>
        <StatusBadge status={project.status} label={label(projectStatusLabels, project.status)} />
      </TD>
      <TD className="whitespace-nowrap text-sm">
        <span className="text-mut">Start</span> {formatCalendarDate(project.start_date)}
        <br />
        <span className="text-mut">Due</span> <span className={cn(overdue && "font-semibold text-er")}>{formatCalendarDate(project.due_date)}</span>
        {overdue ? <span className="sr-only"> (past due)</span> : null}
      </TD>
      <TD>
        {total === 0 ? (
          <span className="text-sm text-mut">No tasks yet</span>
        ) : (
          <>
            <ProgressBar value={(done / total) * 100} label={`${done} of ${total} done`} />
            {stats?.overdue ? <p className="mt-1 text-xs font-semibold text-er">{stats.overdue} overdue</p> : null}
          </>
        )}
      </TD>
      <TD numeric>{formatNumber(stats?.members ?? 0)}</TD>
    </TR>
  );
}
