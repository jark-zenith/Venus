import { useMemo, useState } from "react";
import { Link } from "@/app/router";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  IconList,
  IconPlus,
  IconSearch,
  IconTrash,
  Input,
  LoadingBlock,
  PageHeader,
  Segmented,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useToast,
} from "@/components/ui";
import {
  deleteTask,
  listMembers,
  listProjects,
  listTasks,
  updateTask,
  type MemberRow,
  type ProjectRow,
  type TaskInput,
  type TaskPriority,
  type TaskRow,
  type TaskStatus,
} from "@/lib/admin-api";
import { useAuth } from "@/lib/auth";
import { toUserError } from "@/lib/errors";
import { formatCalendarDate, formatNumber, nairobiToday, taskStatusLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RequirePermission } from "../shared/access";
import { PRIORITY_ORDER, priorityLabels } from "../shared/labels";
import { usePeople, type PeopleDirectory } from "../shared/people";
import { ConfirmDialog, OPEN_PROJECT_STATUSES, PriorityLabel, TASK_STATUSES, TaskFormDialog, isTaskOverdue, projectPath } from "./shared";

type View = "list" | "board";
type StatusFilter = "open" | "overdue" | "all" | TaskStatus;

const VIEWS: ReadonlyArray<{ value: View; label: string }> = [
  { value: "list", label: "List" },
  { value: "board", label: "Board" },
];

const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export default function TasksPage() {
  return (
    <RequirePermission anyOf={["projects.manage"]}>
      <Tasks />
    </RequirePermission>
  );
}

function Tasks() {
  const toast = useToast();
  const { user } = useAuth();
  const people = usePeople();
  const data = useAsync(async () => {
    const [tasks, projects, members] = await Promise.all([listTasks(), listProjects(), listMembers()]);
    return { tasks, projects, members };
  }, []);
  const [view, setView] = useState<View>("list");
  const [status, setStatus] = useState<StatusFilter>("open");
  const [projectId, setProjectId] = useState("all");
  const [assignee, setAssignee] = useState("all");
  const [priority, setPriority] = useState<"all" | TaskPriority>("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<TaskRow | null | "new">(null);
  const [deleting, setDeleting] = useState<TaskRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const today = nairobiToday();
  const projects = data.data?.projects ?? [];
  const members = data.data?.members ?? [];
  const projectsById = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);
  const assigneeOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const task of data.data?.tasks ?? []) if (task.assignee_id) ids.add(task.assignee_id);
    for (const member of members) ids.add(member.user_id);
    return [...ids].map((id) => ({ id, name: people.nameOf(id) })).sort((a, b) => a.name.localeCompare(b.name));
  }, [data.data, members, people]);

  const query = search.trim().toLowerCase();
  const rows = useMemo(() => {
    const filtered = (data.data?.tasks ?? []).filter((task) => {
      if (status === "open" && task.status === "done") return false;
      if (status === "overdue" && !isTaskOverdue(task, today)) return false;
      if (status !== "open" && status !== "overdue" && status !== "all" && task.status !== status) return false;
      if (projectId !== "all" && task.project_id !== projectId) return false;
      if (assignee === "unassigned" && task.assignee_id) return false;
      if (assignee === "me" && task.assignee_id !== user?.id) return false;
      if (assignee !== "all" && assignee !== "unassigned" && assignee !== "me" && task.assignee_id !== assignee) return false;
      if (priority !== "all" && task.priority !== priority) return false;
      if (query && !`${task.title} ${task.description ?? ""} ${projectsById.get(task.project_id)?.name ?? ""}`.toLowerCase().includes(query)) return false;
      return true;
    });
    return filtered.sort(
      (a, b) =>
        Number(b.due_date !== null) - Number(a.due_date !== null) ||
        (a.due_date ?? "").localeCompare(b.due_date ?? "") ||
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
    );
  }, [data.data, status, projectId, assignee, priority, query, today, user?.id, projectsById]);

  async function patch(task: TaskRow, change: Partial<TaskInput>, message?: string) {
    setBusyId(task.id);
    try {
      await updateTask(task.id, change);
      if (message) toast(message, "success");
      data.reload();
    } catch (failure) {
      toast(toUserError(failure).message, "error");
    } finally {
      setBusyId(null);
    }
  }

  const all = data.data?.tasks ?? [];
  const openCount = all.filter((task) => task.status !== "done").length;
  const overdueCount = all.filter((task) => isTaskOverdue(task, today)).length;
  const unassignedCount = all.filter((task) => task.status !== "done" && !task.assignee_id).length;
  const hasOpenProject = projects.some((project) => OPEN_PROJECT_STATUSES.has(project.status));

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Project management"
        title="Tasks"
        description="Every task across projects. Change status, priority and assignee here, or open the project for the full picture."
        actions={
          <Button onClick={() => setEditing("new")} disabled={!hasOpenProject} title={hasOpenProject ? undefined : "Create an open project first"}>
            <IconPlus size={16} />
            New task
          </Button>
        }
      />

      {data.error && !data.data ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : !data.data ? (
        <LoadingBlock label="Loading tasks" />
      ) : all.length === 0 ? (
        <EmptyState icon={<IconList size={22} />} title="No tasks yet" action={<Link to="/admin/pm" className="font-semibold text-link underline-offset-4 hover:underline">Go to projects</Link>}>
          Tasks are created inside projects. Open a project to break its work into tasks.
        </EmptyState>
      ) : (
        <>
          <section aria-label="Task totals" className="grid gap-3 sm:grid-cols-3">
            <Summary label="Open tasks" value={openCount} onClick={() => setStatus("open")} />
            <Summary label="Overdue" value={overdueCount} danger={overdueCount > 0} onClick={() => setStatus("overdue")} />
            <Summary
              label="Open and unassigned"
              value={unassignedCount}
              onClick={() => {
                setStatus("open");
                setAssignee("unassigned");
              }}
            />
          </section>

          <div className="grid gap-3 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="relative sm:col-span-2 lg:col-span-1">
              <span className="sr-only">Search tasks</span>
              <IconSearch size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mut" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks" className="h-10 pl-9" />
            </label>
            <Select aria-label="Filter by status" className="h-10" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
              <option value="open">Open (not done)</option>
              <option value="overdue">Overdue</option>
              {TASK_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {taskStatusLabels[value]}
                </option>
              ))}
              <option value="all">All statuses</option>
            </Select>
            <Select aria-label="Filter by project" className="h-10" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              <option value="all">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Filter by assignee" className="h-10" value={assignee} onChange={(event) => setAssignee(event.target.value)}>
              <option value="all">Anyone</option>
              <option value="me">Assigned to me</option>
              <option value="unassigned">Unassigned</option>
              {assigneeOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Filter by priority" className="h-10" value={priority} onChange={(event) => setPriority(event.target.value as "all" | TaskPriority)}>
              <option value="all">Any priority</option>
              {PRIORITY_ORDER.map((value) => (
                <option key={value} value={value}>
                  {priorityLabels[value]}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented label="Task view" value={view} options={VIEWS} onChange={setView} />
            <p className="text-sm text-mut" aria-live="polite">
              {formatNumber(rows.length)} task{rows.length === 1 ? "" : "s"} shown
            </p>
          </div>

          {rows.length === 0 ? (
            <p className="text-sm text-mut">No tasks match these filters.</p>
          ) : view === "list" ? (
            <TaskTable rows={rows} projectsById={projectsById} members={members} people={people} today={today} busyId={busyId} onPatch={patch} onEdit={setEditing} onDelete={setDeleting} />
          ) : (
            <TaskBoard rows={rows} projectsById={projectsById} people={people} today={today} busyId={busyId} onPatch={patch} onEdit={setEditing} />
          )}
        </>
      )}

      <TaskFormDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        task={editing === "new" ? null : editing}
        projectId={editing === "new" && projectId !== "all" ? projectId : undefined}
        projects={projects}
        members={members}
        people={people}
        onSaved={data.reload}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this task?"
        confirmLabel="Delete task"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await deleteTask(deleting.id);
          toast("Task deleted", "success");
          data.reload();
        }}
      >
        <p>“{deleting?.title}” will be removed for everyone. This cannot be undone.</p>
      </ConfirmDialog>
    </div>
  );
}

function Summary({ label, value, danger, onClick }: { label: string; value: number; danger?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-2xl border border-line bg-surface p-4 text-left transition-colors hover:border-acc/50 hover:bg-card sm:p-5">
      <span className="block text-sm text-mut">{label}</span>
      <span className={cn("mt-1.5 block text-2xl font-semibold tracking-tight", danger ? "text-er" : "text-ink")}>{formatNumber(value)}</span>
    </button>
  );
}

interface ViewProps {
  rows: TaskRow[];
  projectsById: Map<string, ProjectRow>;
  people: PeopleDirectory;
  today: string;
  busyId: string | null;
  onPatch: (task: TaskRow, change: Partial<TaskInput>, message?: string) => void;
  onEdit: (task: TaskRow) => void;
}

function ProjectLink({ project }: { project: ProjectRow | undefined }) {
  if (!project) return <span className="text-xs text-mut">Unknown project</span>;
  return (
    <Link to={projectPath(project.id)} className="text-xs font-semibold text-link underline-offset-4 hover:underline">
      {project.name}
    </Link>
  );
}

function TaskTable({ rows, projectsById, members, people, today, busyId, onPatch, onEdit, onDelete }: ViewProps & { members: MemberRow[]; onDelete: (task: TaskRow) => void }) {
  return (
    <Table caption="Tasks across projects">
      <THead>
        <TR>
          <TH>Task</TH>
          <TH>Due</TH>
          <TH>Status</TH>
          <TH>Priority</TH>
          <TH>Assignee</TH>
          <TH>
            <span className="sr-only">Actions</span>
          </TH>
        </TR>
      </THead>
      <TBody>
        {rows.map((task) => {
          const overdue = isTaskOverdue(task, today);
          const projectMembers = members.filter((member) => member.project_id === task.project_id);
          const stale = task.assignee_id && !projectMembers.some((member) => member.user_id === task.assignee_id);
          const busy = busyId === task.id;
          return (
            <TR key={task.id}>
              <TD className="min-w-56">
                <p className="font-medium text-ink">{task.title}</p>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  <ProjectLink project={projectsById.get(task.project_id)} />
                  {task.customer_visible ? <Badge tone="accent">Customer milestone</Badge> : null}
                </div>
              </TD>
              <TD className={cn("whitespace-nowrap text-sm", overdue && "font-semibold text-er")}>
                {formatCalendarDate(task.due_date)}
                {overdue ? <span className="block text-xs">Overdue</span> : null}
              </TD>
              <TD>
                <Select
                  aria-label={`Status of ${task.title}`}
                  className="h-9 w-34 text-sm"
                  value={task.status}
                  disabled={busy}
                  onChange={(event) => onPatch(task, { status: event.target.value as TaskStatus })}
                >
                  {TASK_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {taskStatusLabels[value]}
                    </option>
                  ))}
                </Select>
              </TD>
              <TD>
                <Select
                  aria-label={`Priority of ${task.title}`}
                  className="h-9 w-28 text-sm"
                  value={task.priority}
                  disabled={busy}
                  onChange={(event) => onPatch(task, { priority: event.target.value as TaskPriority })}
                >
                  {PRIORITY_ORDER.map((value) => (
                    <option key={value} value={value}>
                      {priorityLabels[value]}
                    </option>
                  ))}
                </Select>
              </TD>
              <TD>
                <Select
                  aria-label={`Assignee of ${task.title}`}
                  className="h-9 w-44 text-sm"
                  value={task.assignee_id ?? ""}
                  disabled={busy}
                  onChange={(event) => onPatch(task, { assignee_id: event.target.value || null }, "Assignee updated")}
                >
                  <option value="">Unassigned</option>
                  {projectMembers.map((member) => (
                    <option key={member.user_id} value={member.user_id}>
                      {people.nameOf(member.user_id)}
                    </option>
                  ))}
                  {stale && task.assignee_id ? <option value={task.assignee_id}>{people.nameOf(task.assignee_id)} (not a member)</option> : null}
                </Select>
              </TD>
              <TD className="whitespace-nowrap text-right">
                <Button size="sm" variant="ghost" onClick={() => onEdit(task)}>
                  Edit
                </Button>
                <Button size="sm" variant="ghost" aria-label={`Delete ${task.title}`} onClick={() => onDelete(task)}>
                  <IconTrash size={16} />
                </Button>
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}

/** Board grouped by status. Cards move with a status menu (keyboard and screen-reader friendly; no drag and drop). */
function TaskBoard({ rows, projectsById, people, today, busyId, onPatch, onEdit }: ViewProps) {
  return (
    <div className="grid gap-4 overflow-x-auto pb-2 md:grid-cols-5">
      {TASK_STATUSES.map((column) => {
        const cards = rows.filter((task) => task.status === column);
        return (
          <section key={column} aria-labelledby={`board-${column}`} className="min-w-56 rounded-2xl border border-line bg-card/60 p-3">
            <h2 id={`board-${column}`} className="mb-3 flex items-center justify-between text-sm font-semibold text-ink">
              {taskStatusLabels[column]}
              <span className="rounded-full bg-surface px-2 py-0.5 text-xs text-mut">{cards.length}</span>
            </h2>
            {cards.length === 0 ? (
              <p className="px-1 py-4 text-center text-xs text-mut">Nothing here</p>
            ) : (
              <ul className="grid gap-2">
                {cards.map((task) => {
                  const overdue = isTaskOverdue(task, today);
                  return (
                    <li key={task.id} className="rounded-xl border border-line bg-surface p-3 shadow-sm">
                      <button type="button" onClick={() => onEdit(task)} className="text-left text-sm font-medium text-ink underline-offset-4 hover:underline">
                        {task.title}
                      </button>
                      <div className="mt-1">
                        <ProjectLink project={projectsById.get(task.project_id)} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <PriorityLabel priority={task.priority} />
                        {task.due_date ? (
                          <span className={cn("text-xs", overdue ? "font-semibold text-er" : "text-mut")}>
                            {overdue ? "Overdue · " : "Due "}
                            {formatCalendarDate(task.due_date)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-xs text-mut">{people.nameOf(task.assignee_id)}</p>
                      <Select
                        aria-label={`Move ${task.title}`}
                        className="mt-2 h-8 text-xs"
                        value={task.status}
                        disabled={busyId === task.id}
                        onChange={(event) => onPatch(task, { status: event.target.value as TaskStatus })}
                      >
                        {TASK_STATUSES.map((value) => (
                          <option key={value} value={value}>
                            {taskStatusLabels[value]}
                          </option>
                        ))}
                      </Select>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
