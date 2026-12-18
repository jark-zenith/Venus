import { useMemo } from "react";
import { DateRangeFilter, rangeFileTag, useDateRange } from "@/components/dashboard";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ErrorState,
  IconDownload,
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
import { getReportRows, listProjects, listTasks, type TaskRow } from "@/lib/admin-api";
import { formatCalendarDate, formatDate, formatNumber, label, nairobiToday, projectStatusLabels, taskStatusLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RequirePermission } from "../shared/access";
import { buildCsv, columnsFor, downloadCsv, type CsvColumn } from "../shared/csv";
import { PRIORITY_ORDER, priorityLabels } from "../shared/labels";
import { usePeople } from "../shared/people";
import { TASK_STATUSES, isTaskOverdue } from "./shared";

export default function ReportsPage() {
  return (
    <RequirePermission anyOf={["projects.manage"]}>
      <Reports />
    </RequirePermission>
  );
}

/** Row shape of admin_report_rows('projects'). */
interface ProjectReportRow {
  name: string;
  status: string;
  start_date: string | null;
  due_date: string | null;
  completed_at: string | null;
  created_at: string;
  tasks_total: number;
  tasks_done: number;
  tasks_overdue: number;
}

const PROJECT_COLUMNS: CsvColumn[] = [
  { key: "name", label: "Project" },
  { key: "status", label: "Status" },
  { key: "start_date", label: "Start date" },
  { key: "due_date", label: "Due date" },
  { key: "completed_at", label: "Completed (EAT)", kind: "timestamp" },
  { key: "created_at", label: "Created (EAT)", kind: "timestamp" },
  { key: "tasks_total", label: "Tasks", kind: "number" },
  { key: "tasks_done", label: "Tasks done", kind: "number" },
  { key: "tasks_overdue", label: "Tasks overdue", kind: "number" },
];

const TASK_COLUMNS: CsvColumn[] = [
  { key: "project", label: "Project" },
  { key: "title", label: "Task" },
  { key: "status", label: "Status" },
  { key: "priority", label: "Priority" },
  { key: "assignee", label: "Assignee" },
  { key: "due_date", label: "Due date" },
  { key: "overdue", label: "Overdue" },
  { key: "customer_visible", label: "Customer milestone" },
  { key: "created_at", label: "Created (EAT)", kind: "timestamp" },
  { key: "completed_at", label: "Completed (EAT)", kind: "timestamp" },
];

function Reports() {
  const [range, setRange] = useDateRange();
  const people = usePeople();
  const deps = [range.from.getTime(), range.to.getTime()];
  const projectReport = useAsync(async () => (await getReportRows("projects", range.from, range.to)) as unknown as ProjectReportRow[], deps);
  const taskData = useAsync(async () => {
    const [tasks, projects] = await Promise.all([listTasks(), listProjects()]);
    return { tasks, projects };
  }, []);
  const today = nairobiToday();

  /* Tasks in scope: created in the range, completed in the range, or still open. */
  const scopedTasks = useMemo(() => {
    if (!taskData.data) return [];
    const from = range.from.toISOString();
    const to = range.to.toISOString();
    const inRange = (value: string | null) => Boolean(value) && (value as string) >= from && (value as string) < to;
    return taskData.data.tasks.filter((task) => task.status !== "done" || inRange(task.created_at) || inRange(task.completed_at));
  }, [taskData.data, range]);

  const projectRows = projectReport.data ?? [];
  const tag = rangeFileTag(range);

  function exportProjects() {
    const rows = projectRows.map((row) => ({ ...row, status: label(projectStatusLabels, row.status) }));
    downloadCsv(`venus-projects-${tag}.csv`, buildCsv(rows, columnsFor(rows, PROJECT_COLUMNS)));
  }

  function exportTasks() {
    const names = new Map((taskData.data?.projects ?? []).map((project) => [project.id, project.name]));
    const rows = scopedTasks.map((task) => ({
      project: names.get(task.project_id) ?? "",
      title: task.title,
      status: label(taskStatusLabels, task.status),
      priority: priorityLabels[task.priority],
      assignee: task.assignee_id ? people.nameOf(task.assignee_id) : "Unassigned",
      due_date: task.due_date,
      overdue: isTaskOverdue(task, today),
      customer_visible: task.customer_visible,
      created_at: task.created_at,
      completed_at: task.completed_at,
    }));
    downloadCsv(`venus-tasks-${tag}.csv`, buildCsv(rows, TASK_COLUMNS));
  }

  const totals = projectRows.reduce(
    (sum, row) => ({
      tasks: sum.tasks + Number(row.tasks_total ?? 0),
      done: sum.done + Number(row.tasks_done ?? 0),
      overdue: sum.overdue + Number(row.tasks_overdue ?? 0),
      completed: sum.completed + (row.status === "completed" ? 1 : 0),
    }),
    { tasks: 0, done: 0, overdue: 0, completed: 0 },
  );

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Project management"
        title="Reports"
        description="Project delivery and task reports from live records, with CSV export. Exports include only what your permission allows."
      />

      <DateRangeFilter range={range} onChange={setRange} />

      <Card>
        <CardHeader className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Project delivery</CardTitle>
            <p className="mt-1 text-sm text-mut">Projects that were open at any point in {range.label.toLowerCase()}.</p>
          </div>
          <Button variant="secondary" size="sm" onClick={exportProjects} disabled={projectRows.length === 0}>
            <IconDownload size={16} />
            Export CSV
          </Button>
        </CardHeader>
        <CardContent className="grid gap-4">
          {projectReport.error ? (
            <ErrorState error={projectReport.error} onRetry={projectReport.reload} />
          ) : !projectReport.data ? (
            <LoadingBlock label="Loading project report" rows={2} />
          ) : projectRows.length === 0 ? (
            <p className="text-sm text-mut">No projects were open in this period.</p>
          ) : (
            <>
              <dl className="grid gap-3 sm:grid-cols-4">
                <Figure label="Projects" value={projectRows.length} />
                <Figure label="Completed" value={totals.completed} />
                <Figure label="Tasks done" value={totals.done} hint={`of ${formatNumber(totals.tasks)}`} />
                <Figure label="Tasks overdue" value={totals.overdue} danger={totals.overdue > 0} />
              </dl>
              <div className={cn("transition-opacity", projectReport.loading && "opacity-55")}>
                <Table caption="Project delivery report">
                  <THead>
                    <TR>
                      <TH>Project</TH>
                      <TH>Status</TH>
                      <TH>Start</TH>
                      <TH>Due</TH>
                      <TH>Completed</TH>
                      <TH className="text-right">Tasks done</TH>
                      <TH className="text-right">Overdue</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {projectRows.map((row, index) => (
                      <TR key={`${row.name}-${row.created_at}-${index}`}>
                        <TD className="font-medium text-ink">{row.name}</TD>
                        <TD>
                          <StatusBadge status={row.status} label={label(projectStatusLabels, row.status)} />
                        </TD>
                        <TD className="whitespace-nowrap text-sm">{formatCalendarDate(row.start_date)}</TD>
                        <TD className="whitespace-nowrap text-sm">{formatCalendarDate(row.due_date)}</TD>
                        <TD className="whitespace-nowrap text-sm">{formatDate(row.completed_at)}</TD>
                        <TD numeric>
                          {formatNumber(row.tasks_done)} / {formatNumber(row.tasks_total)}
                        </TD>
                        <TD numeric className={cn(Number(row.tasks_overdue) > 0 && "font-semibold text-er")}>
                          {formatNumber(row.tasks_overdue)}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Tasks</CardTitle>
            <p className="mt-1 text-sm text-mut">Open tasks, plus tasks created or completed in {range.label.toLowerCase()}.</p>
          </div>
          <Button variant="secondary" size="sm" onClick={exportTasks} disabled={scopedTasks.length === 0}>
            <IconDownload size={16} />
            Export CSV
          </Button>
        </CardHeader>
        <CardContent>
          {taskData.error ? (
            <ErrorState error={taskData.error} onRetry={taskData.reload} />
          ) : !taskData.data ? (
            <LoadingBlock label="Loading tasks" rows={2} />
          ) : scopedTasks.length === 0 ? (
            <p className="text-sm text-mut">No tasks in this period.</p>
          ) : (
            <TaskBreakdown tasks={scopedTasks} today={today} nameOf={people.nameOf} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Figure({ label: text, value, hint, danger }: { label: string; value: number; hint?: string; danger?: boolean }) {
  return (
    <div className="rounded-xl border border-line p-4">
      <dt className="text-sm text-mut">{text}</dt>
      <dd className={cn("mt-1 text-xl font-semibold tracking-tight", danger ? "text-er" : "text-ink")}>
        {formatNumber(value)}
        {hint ? <span className="ml-1 text-sm font-normal text-mut">{hint}</span> : null}
      </dd>
    </div>
  );
}

function TaskBreakdown({ tasks, today, nameOf }: { tasks: TaskRow[]; today: string; nameOf: (id: string | null | undefined) => string }) {
  const byAssignee = new Map<string, { open: number; overdue: number; done: number }>();
  for (const task of tasks) {
    const key = task.assignee_id ?? "";
    const value = byAssignee.get(key) ?? { open: 0, overdue: 0, done: 0 };
    if (task.status === "done") value.done += 1;
    else value.open += 1;
    if (isTaskOverdue(task, today)) value.overdue += 1;
    byAssignee.set(key, value);
  }
  const assignees = [...byAssignee.entries()].sort((a, b) => b[1].open - a[1].open);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Table caption="Tasks by status and priority">
        <THead>
          <TR>
            <TH>Status</TH>
            {PRIORITY_ORDER.map((priority) => (
              <TH key={priority} className="text-right">
                {priorityLabels[priority]}
              </TH>
            ))}
            <TH className="text-right">Total</TH>
          </TR>
        </THead>
        <TBody>
          {TASK_STATUSES.map((status) => {
            const inStatus = tasks.filter((task) => task.status === status);
            return (
              <TR key={status}>
                <TD>{taskStatusLabels[status]}</TD>
                {PRIORITY_ORDER.map((priority) => (
                  <TD key={priority} numeric>
                    {formatNumber(inStatus.filter((task) => task.priority === priority).length)}
                  </TD>
                ))}
                <TD numeric className="font-semibold">
                  {formatNumber(inStatus.length)}
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
      <Table caption="Tasks by assignee">
        <THead>
          <TR>
            <TH>Assignee</TH>
            <TH className="text-right">Open</TH>
            <TH className="text-right">Overdue</TH>
            <TH className="text-right">Done</TH>
          </TR>
        </THead>
        <TBody>
          {assignees.map(([id, value]) => (
            <TR key={id || "unassigned"}>
              <TD>{id ? nameOf(id) : "Unassigned"}</TD>
              <TD numeric>{formatNumber(value.open)}</TD>
              <TD numeric className={cn(value.overdue > 0 && "font-semibold text-er")}>
                {formatNumber(value.overdue)}
              </TD>
              <TD numeric>{formatNumber(value.done)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}
