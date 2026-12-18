import { useMemo, type ReactNode } from "react";
import { Link } from "@/app/router";
import { ChartFrame, ChartTable, RankedBars } from "@/components/dashboard";
import {
  Badge,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  IconFolder,
  IconRefresh,
  LoadingBlock,
  PageHeader,
  StatusBadge,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { listProjects, listTasks, listWonRequestsWithoutProject, type ProjectRow, type TaskRow } from "@/lib/admin-api";
import { formatCalendarDate, formatNumber, label, nairobiToday, projectStatusLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RequirePermission } from "../shared/access";
import { useServiceTitles } from "../shared/people";

const STATUS_ORDER = ["planning", "active", "on_hold", "completed", "cancelled"] as const;

interface Portfolio {
  projects: ProjectRow[];
  tasks: TaskRow[];
  waiting: number;
}

async function loadPortfolio(): Promise<Portfolio> {
  const [projects, tasks, waiting] = await Promise.all([listProjects(), listTasks(), listWonRequestsWithoutProject()]);
  return { projects, tasks, waiting: waiting.length };
}

export default function ProjectsPage() {
  return (
    <RequirePermission anyOf={["projects.manage"]}>
      <Portfolio />
    </RequirePermission>
  );
}

function Portfolio() {
  const state = useAsync(loadPortfolio, []);
  const serviceTitle = useServiceTitles();
  const today = nairobiToday();

  const progress = useMemo(() => {
    const map = new Map<string, { total: number; done: number; overdue: number }>();
    for (const task of state.data?.tasks ?? []) {
      const entry = map.get(task.project_id) ?? { total: 0, done: 0, overdue: 0 };
      entry.total += 1;
      if (task.status === "done") entry.done += 1;
      else if (task.due_date && task.due_date < today) entry.overdue += 1;
      map.set(task.project_id, entry);
    }
    return map;
  }, [state.data, today]);

  const data = state.data;
  const open = (data?.projects ?? []).filter((project) => ["planning", "active", "on_hold"].includes(project.status));
  const statusRows = STATUS_ORDER.map((status) => ({
    key: status,
    label: label(projectStatusLabels, status),
    value: (data?.projects ?? []).filter((project) => project.status === status).length,
  }));
  const lateProjects = open.filter((project) => project.due_date && project.due_date < today).length;

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="SaaS workspace"
        title="Projects"
        description="A portfolio view of client projects. Plan tasks, assign people and post updates in Project management."
        actions={
          <>
            <Button variant="secondary" size="sm" loading={state.loading} onClick={state.reload}>
              <IconRefresh size={16} />
              Refresh
            </Button>
            <ButtonLink to="/admin/pm" size="sm">
              Open Project management
            </ButtonLink>
          </>
        }
      />

      {state.error ? (
        <ErrorState error={state.error} onRetry={state.reload} />
      ) : !data ? (
        <LoadingBlock label="Loading projects" rows={4} />
      ) : (
        <>
          <section aria-label="Portfolio figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Figure label="Open projects" value={formatNumber(open.length)} hint="Planning, active or on hold" />
            <Figure label="Past their due date" value={formatNumber(lateProjects)} hint="Open projects with a due date before today" />
            <Figure
              label="Open tasks overdue"
              value={formatNumber([...progress.values()].reduce((sum, entry) => sum + entry.overdue, 0))}
              hint="Across every project"
            />
            <Figure
              label="Won requests without a project"
              value={formatNumber(data.waiting)}
              hint={
                data.waiting > 0 ? (
                  <Link to="/admin/pm" className="font-semibold text-link underline-offset-4 hover:underline">
                    Start a project for them
                  </Link>
                ) : (
                  "Every approved request has a project"
                )
              }
            />
          </section>

          {data.projects.length === 0 ? (
            <EmptyState icon={<IconFolder size={22} />} title="No projects yet" action={<ButtonLink to="/admin/pm">Create a project</ButtonLink>}>
              Projects are created in Project management, usually from a service request marked as won.
            </EmptyState>
          ) : (
            <>
              <ChartFrame
                title="Projects by status"
                description="Every project, in delivery order."
                table={
                  <ChartTable
                    caption="Projects by status"
                    rows={statusRows}
                    rowKey={(row) => row.key}
                    columns={[
                      { key: "status", label: "Status", render: (row) => row.label },
                      { key: "count", label: "Projects", numeric: true, render: (row) => formatNumber(row.value) },
                    ]}
                  />
                }
              >
                <RankedBars items={statusRows} formatValue={formatNumber} ariaLabel="Projects by status" />
              </ChartFrame>

              <Table caption="Open projects">
                <THead>
                  <TR>
                    <TH>Project</TH>
                    <TH>Client</TH>
                    <TH>Status</TH>
                    <TH>Due</TH>
                    <TH className="text-right">Tasks done</TH>
                  </TR>
                </THead>
                <TBody>
                  {open.length === 0 ? (
                    <TR>
                      <TD colSpan={5} className="text-center text-mut">
                        No open projects. Completed and cancelled projects are in Project management.
                      </TD>
                    </TR>
                  ) : (
                    open.map((project) => {
                      const entry = progress.get(project.id) ?? { total: 0, done: 0, overdue: 0 };
                      const late = project.due_date !== null && project.due_date < today;
                      return (
                        <TR key={project.id}>
                          <TD>
                            <Link to={`/admin/pm/project?id=${encodeURIComponent(project.id)}`} className="font-medium text-link underline-offset-4 hover:underline">
                              {project.name}
                            </Link>
                            {project.request ? (
                              <p className="text-xs text-mut">
                                {serviceTitle(project.request.service)}
                                {project.request.package_name ? ` · ${project.request.package_name}` : ""}
                              </p>
                            ) : null}
                          </TD>
                          <TD className="text-mut">{project.request ? project.request.company || project.request.name : "Internal"}</TD>
                          <TD>
                            <StatusBadge status={project.status} label={label(projectStatusLabels, project.status)} />
                          </TD>
                          <TD className="whitespace-nowrap">
                            {project.due_date ? formatCalendarDate(project.due_date) : <span className="text-mut">Not set</span>}
                            {late ? (
                              <Badge tone="danger" className="ml-2">
                                Late
                              </Badge>
                            ) : null}
                          </TD>
                          <TD numeric>
                            {entry.total ? `${formatNumber(entry.done)} of ${formatNumber(entry.total)}` : <span className="text-mut">No tasks</span>}
                            {entry.overdue ? <span className="block text-xs text-er">{formatNumber(entry.overdue)} overdue</span> : null}
                          </TD>
                        </TR>
                      );
                    })
                  )}
                </TBody>
              </Table>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Figure({ label: title, value, hint }: { label: string; value: string; hint: ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <p className="text-sm text-mut">{title}</p>
      <p className="mt-1.5 text-[26px] font-semibold leading-tight tracking-tight text-ink">{value}</p>
      <div className="mt-1 text-xs text-mut">{hint}</div>
    </div>
  );
}
