import { useState, type FormEvent } from "react";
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
  Checkbox,
  DetailRow,
  EmptyState,
  ErrorState,
  Field,
  IconArrowLeft,
  IconFolder,
  IconPlus,
  IconTrash,
  LoadingBlock,
  PageHeader,
  ProgressBar,
  Select,
  StatusBadge,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
  useToast,
} from "@/components/ui";
import {
  addMember,
  deleteTask,
  deleteUpdate,
  getProject,
  listMembers,
  listTasks,
  listUpdates,
  postUpdate,
  removeMember,
  updateMemberRole,
  updateProject,
  updateTask,
  type MemberRole,
  type MemberRow,
  type ProjectRow,
  type ProjectStatus,
  type TaskRow,
  type TaskStatus,
  type UpdateRow,
} from "@/lib/admin-api";
import { toUserError } from "@/lib/errors";
import { formatCalendarDate, formatDateTime, label, nairobiToday, projectStatusLabels, relativeTime, taskStatusLabels } from "@/lib/format";
import { useAsync, type AsyncState } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RequirePermission } from "../shared/access";
import { memberRoleLabels, personKindLabel } from "../shared/labels";
import { usePeople, useServiceTitles, type PeopleDirectory } from "../shared/people";
import {
  ConfirmDialog,
  LIMITS,
  PROJECT_STATUSES,
  PriorityLabel,
  ProjectFormDialog,
  TASK_STATUSES,
  TaskFormDialog,
  isProjectOverdue,
  isTaskOverdue,
  requestLabel,
} from "./shared";

const ROLES: MemberRole[] = ["lead", "member", "reviewer"];

export default function ProjectDetailPage() {
  return (
    <RequirePermission anyOf={["projects.manage"]}>
      <ProjectDetail />
    </RequirePermission>
  );
}

function ProjectDetail() {
  const { params } = useRouter();
  const id = params.get("id") ?? "";
  const project = useAsync(() => getProject(id), [id]);

  if (project.error && !project.data) return <ErrorState error={project.error} onRetry={project.reload} />;
  if (project.loading && project.data === undefined) return <LoadingBlock label="Loading project" rows={4} />;
  if (!project.data) {
    return (
      <EmptyState
        icon={<IconFolder size={22} />}
        title="Project not found"
        action={<ButtonLink to="/admin/pm">Back to projects</ButtonLink>}
      >
        The link may be incomplete, or the project was removed.
      </EmptyState>
    );
  }
  return <ProjectView project={project.data} reloadProject={project.reload} />;
}

function ProjectView({ project, reloadProject }: { project: ProjectRow; reloadProject: () => void }) {
  const toast = useToast();
  const people = usePeople();
  const serviceTitle = useServiceTitles();
  const tasks = useAsync(() => listTasks(project.id), [project.id]);
  const members = useAsync(() => listMembers(project.id), [project.id]);
  const [editing, setEditing] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  const taskRows = tasks.data ?? [];
  const done = taskRows.filter((task) => task.status === "done").length;
  const customer = requestLabel(project, serviceTitle);
  const overdue = isProjectOverdue(project);

  async function changeStatus(status: ProjectStatus) {
    setStatusBusy(true);
    try {
      await updateProject(project.id, { status });
      toast(`Status changed to ${label(projectStatusLabels, status)}`, "success");
      reloadProject();
    } catch (failure) {
      toast(toUserError(failure).message, "error");
    } finally {
      setStatusBusy(false);
    }
  }

  return (
    <div className="grid gap-6">
      <div>
        <Link to="/admin/pm" className="inline-flex items-center gap-1.5 text-sm font-semibold text-link underline-offset-4 hover:underline">
          <IconArrowLeft size={16} />
          All projects
        </Link>
      </div>
      <PageHeader
        eyebrow="Project"
        title={project.name}
        description={customer ?? "Internal project (no customer)"}
        actions={
          <>
            <label className="flex items-center gap-2 text-sm text-mut">
              <span>Status</span>
              <Select
                className="h-10 w-40"
                value={project.status}
                disabled={statusBusy}
                onChange={(event) => void changeStatus(event.target.value as ProjectStatus)}
              >
                {PROJECT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {projectStatusLabels[status]}
                  </option>
                ))}
              </Select>
            </label>
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Edit details
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1">
            <DetailRow label="Status">
              <StatusBadge status={project.status} label={label(projectStatusLabels, project.status)} />
            </DetailRow>
            <DetailRow label="Start date">{formatCalendarDate(project.start_date)}</DetailRow>
            <DetailRow label="Due date">
              <span className={cn(overdue && "font-semibold text-er")}>
                {formatCalendarDate(project.due_date)}
                {overdue ? " (past due)" : ""}
              </span>
            </DetailRow>
            {project.completed_at ? <DetailRow label="Completed">{formatDateTime(project.completed_at)}</DetailRow> : null}
            <DetailRow label="Created">{formatDateTime(project.created_at)}</DetailRow>
            <DetailRow label="Customer view">
              {project.customer_id
                ? "The customer follows this project, its milestones and shared updates in their workspace."
                : "No customer is linked, so nothing here is shown outside the team."}
            </DetailRow>
            {project.summary ? <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink">{project.summary}</p> : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Progress</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm text-mut">
            {taskRows.length === 0 ? (
              <p>No tasks yet.</p>
            ) : (
              <>
                <ProgressBar value={(done / taskRows.length) * 100} label={`${done} of ${taskRows.length} tasks done`} />
                <p>
                  {taskRows.filter((task) => isTaskOverdue(task)).length} overdue ·{" "}
                  {taskRows.filter((task) => task.status === "blocked").length} blocked ·{" "}
                  {taskRows.filter((task) => task.customer_visible).length} shown to the customer
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <TasksSection project={project} tasks={tasks} members={members.data ?? []} people={people} />
      <MembersSection project={project} members={members} tasks={taskRows} people={people} onTasksChanged={tasks.reload} />
      <UpdatesSection project={project} people={people} />

      <ProjectFormDialog open={editing} onClose={() => setEditing(false)} project={project} serviceTitle={serviceTitle} onSaved={() => reloadProject()} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

function TasksSection({
  project,
  tasks,
  members,
  people,
}: {
  project: ProjectRow;
  tasks: AsyncState<TaskRow[]>;
  members: MemberRow[];
  people: PeopleDirectory;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<TaskRow | null | "new">(null);
  const [deleting, setDeleting] = useState<TaskRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const today = nairobiToday();
  const rows = tasks.data ?? [];

  async function setStatus(task: TaskRow, status: TaskStatus) {
    setBusyId(task.id);
    try {
      await updateTask(task.id, { status });
      tasks.reload();
    } catch (failure) {
      toast(toUserError(failure).message, "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>Tasks</CardTitle>
        <Button size="sm" onClick={() => setEditing("new")}>
          <IconPlus size={16} />
          Add task
        </Button>
      </CardHeader>
      <CardContent>
        {tasks.error && !tasks.data ? (
          <ErrorState error={tasks.error} onRetry={tasks.reload} />
        ) : !tasks.data ? (
          <LoadingBlock label="Loading tasks" rows={2} />
        ) : rows.length === 0 ? (
          <p className="text-sm text-mut">No tasks yet. Break the work into tasks and assign them to project members.</p>
        ) : (
          <Table caption={`Tasks for ${project.name}`}>
            <THead>
              <TR>
                <TH>Task</TH>
                <TH>Assignee</TH>
                <TH>Due</TH>
                <TH>Status</TH>
                <TH>
                  <span className="sr-only">Actions</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((task) => {
                const overdue = isTaskOverdue(task, today);
                return (
                  <TR key={task.id}>
                    <TD>
                      <p className="font-medium text-ink">{task.title}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <PriorityLabel priority={task.priority} />
                        {task.customer_visible ? <Badge tone="accent">Customer milestone</Badge> : null}
                      </div>
                    </TD>
                    <TD className="text-sm">{people.nameOf(task.assignee_id)}</TD>
                    <TD className={cn("whitespace-nowrap text-sm", overdue && "font-semibold text-er")}>
                      {formatCalendarDate(task.due_date)}
                      {overdue ? <span className="block text-xs">Overdue</span> : null}
                    </TD>
                    <TD>
                      <Select
                        aria-label={`Status of ${task.title}`}
                        className="h-9 w-36 text-sm"
                        value={task.status}
                        disabled={busyId === task.id}
                        onChange={(event) => void setStatus(task, event.target.value as TaskStatus)}
                      >
                        {TASK_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {taskStatusLabels[status]}
                          </option>
                        ))}
                      </Select>
                    </TD>
                    <TD className="whitespace-nowrap text-right">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(task)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={`Delete ${task.title}`} onClick={() => setDeleting(task)}>
                        <IconTrash size={16} />
                      </Button>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </CardContent>
      <TaskFormDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        task={editing === "new" ? null : editing}
        projectId={project.id}
        members={members}
        people={people}
        onSaved={tasks.reload}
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
          tasks.reload();
        }}
      >
        <p>
          “{deleting?.title}” will be removed for everyone{deleting?.customer_visible ? ", including the customer milestone view" : ""}. This cannot be
          undone.
        </p>
      </ConfirmDialog>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

function MembersSection({
  project,
  members,
  tasks,
  people,
  onTasksChanged,
}: {
  project: ProjectRow;
  members: AsyncState<MemberRow[]>;
  tasks: TaskRow[];
  people: PeopleDirectory;
  onTasksChanged: () => void;
}) {
  const toast = useToast();
  const [person, setPerson] = useState("");
  const [role, setRole] = useState<MemberRole>("member");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<MemberRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const rows = members.data ?? [];
  const memberIds = new Set(rows.map((member) => member.user_id));
  const available = people.people.filter((candidate) => !memberIds.has(candidate.user_id));

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!person) return;
    setAdding(true);
    try {
      await addMember(project.id, person, role);
      toast(`${people.nameOf(person)} added`, "success");
      setPerson("");
      setRole("member");
      members.reload();
    } catch (failure) {
      toast(toUserError(failure).message, "error");
    } finally {
      setAdding(false);
    }
  }

  async function changeRole(member: MemberRow, next: MemberRole) {
    setBusyId(member.user_id);
    try {
      await updateMemberRole(project.id, member.user_id, next);
      members.reload();
    } catch (failure) {
      toast(toUserError(failure).message, "error");
    } finally {
      setBusyId(null);
    }
  }

  const assignedToRemoving = removing ? tasks.filter((task) => task.assignee_id === removing.user_id && task.status !== "done") : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Team</CardTitle>
        <p className="mt-1 text-sm text-mut">Members can see this project and its tasks, update their own tasks and post team updates.</p>
      </CardHeader>
      <CardContent className="grid gap-5">
        {members.error && !members.data ? (
          <ErrorState error={members.error} onRetry={members.reload} />
        ) : !members.data ? (
          <LoadingBlock label="Loading team" rows={1} />
        ) : rows.length === 0 ? (
          <p className="text-sm text-mut">Nobody is on this project yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {rows.map((member) => {
              const found = people.find(member.user_id);
              return (
                <li key={member.user_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium text-ink">{people.nameOf(member.user_id)}</p>
                    <p className="text-xs text-mut">
                      {found ? personKindLabel(found.kind) : "No longer assignable"}
                      {found?.email ? ` · ${found.email}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      aria-label={`Role of ${people.nameOf(member.user_id)}`}
                      className="h-9 w-32 text-sm"
                      value={member.role}
                      disabled={busyId === member.user_id}
                      onChange={(event) => void changeRole(member, event.target.value as MemberRole)}
                    >
                      {ROLES.map((value) => (
                        <option key={value} value={value}>
                          {memberRoleLabels[value]}
                        </option>
                      ))}
                    </Select>
                    <Button size="sm" variant="ghost" aria-label={`Remove ${people.nameOf(member.user_id)}`} onClick={() => setRemoving(member)}>
                      <IconTrash size={16} />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <form onSubmit={add} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end">
          <Field label="Add a person" hint={people.loading ? "Loading people…" : available.length === 0 ? "Everyone who can be assigned is already on this project." : "Owners, staff and verified freelancers."}>
            {({ id, describedBy }) => (
              <Select id={id} aria-describedby={describedBy} value={person} disabled={available.length === 0} onChange={(event) => setPerson(event.target.value)}>
                <option value="">Choose a person</option>
                {available.map((candidate) => (
                  <option key={candidate.user_id} value={candidate.user_id}>
                    {candidate.name || candidate.email || "Team member"} · {personKindLabel(candidate.kind)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Role">
            {({ id }) => (
              <Select id={id} value={role} onChange={(event) => setRole(event.target.value as MemberRole)}>
                {ROLES.map((value) => (
                  <option key={value} value={value}>
                    {memberRoleLabels[value]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Button type="submit" loading={adding} disabled={!person} className="sm:mb-px">
            Add to project
          </Button>
        </form>
      </CardContent>
      <ConfirmDialog
        open={removing !== null}
        title="Remove from project?"
        confirmLabel="Remove"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          await removeMember(project.id, removing.user_id);
          toast("Removed from the project", "success");
          members.reload();
          onTasksChanged();
        }}
      >
        <p>{removing ? people.nameOf(removing.user_id) : ""} will lose access to this project, its tasks and its updates.</p>
        {assignedToRemoving.length > 0 ? (
          <Alert tone="warning">
            {assignedToRemoving.length} open task{assignedToRemoving.length === 1 ? " is" : "s are"} still assigned to them. Reassign{" "}
            {assignedToRemoving.length === 1 ? "it" : "them"} afterwards so the work is not lost.
          </Alert>
        ) : null}
      </ConfirmDialog>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Updates
// ---------------------------------------------------------------------------

function UpdatesSection({ project, people }: { project: ProjectRow; people: PeopleDirectory }) {
  const toast = useToast();
  const updates = useAsync(() => listUpdates(project.id), [project.id]);
  const [body, setBody] = useState("");
  const [shared, setShared] = useState(false);
  const [touched, setTouched] = useState(false);
  const [posting, setPosting] = useState(false);
  const [deleting, setDeleting] = useState<UpdateRow | null>(null);
  const canShare = Boolean(project.customer_id);
  const length = body.trim().length;
  const error = touched && (length < LIMITS.updateBody[0] || length > LIMITS.updateBody[1]) ? `Write ${LIMITS.updateBody[0]}–${LIMITS.updateBody[1]} characters.` : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (length < LIMITS.updateBody[0] || length > LIMITS.updateBody[1]) return;
    setPosting(true);
    try {
      await postUpdate(project.id, body, canShare && shared);
      toast(canShare && shared ? "Update shared with the customer" : "Team update posted", "success");
      setBody("");
      setShared(false);
      setTouched(false);
      updates.reload();
    } catch (failure) {
      toast(toUserError(failure).message, "error");
    } finally {
      setPosting(false);
    }
  }

  const rows = updates.data ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Updates</CardTitle>
        <p className="mt-1 text-sm text-mut">Progress notes. Shared updates also appear in the customer's workspace and notify them.</p>
      </CardHeader>
      <CardContent className="grid gap-5">
        <form onSubmit={submit} className="grid gap-3" noValidate>
          <Field label="New update" error={error} hint={`${body.length}/${LIMITS.updateBody[1]}`}>
            {({ id, describedBy, invalid }) => (
              <Textarea
                id={id}
                rows={3}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={body}
                maxLength={LIMITS.updateBody[1]}
                onChange={(event) => setBody(event.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Checkbox
              checked={canShare && shared}
              disabled={!canShare}
              onChange={(event) => setShared(event.target.checked)}
              label={canShare ? "Share with the customer" : "Team only (no customer is linked to this project)"}
            />
            <Button type="submit" loading={posting}>
              Post update
            </Button>
          </div>
        </form>

        {updates.error && !updates.data ? (
          <ErrorState error={updates.error} onRetry={updates.reload} />
        ) : !updates.data ? (
          <LoadingBlock label="Loading updates" rows={1} />
        ) : rows.length === 0 ? (
          <p className="text-sm text-mut">No updates yet.</p>
        ) : (
          <ol className="grid gap-3">
            {rows.map((update) => (
              <li key={update.id} className="rounded-xl border border-line p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-mut">
                    <span className="font-semibold text-ink">{people.nameOf(update.created_by)}</span> ·{" "}
                    <time dateTime={update.created_at} title={formatDateTime(update.created_at)}>
                      {relativeTime(update.created_at)}
                    </time>
                  </p>
                  <div className="flex items-center gap-1.5">
                    {update.customer_visible ? <Badge tone="accent">Shared with customer</Badge> : <Badge>Team only</Badge>}
                    <Button size="sm" variant="ghost" aria-label="Delete update" onClick={() => setDeleting(update)}>
                      <IconTrash size={16} />
                    </Button>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink">{update.body}</p>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this update?"
        confirmLabel="Delete update"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await deleteUpdate(deleting.id);
          toast("Update deleted", "success");
          updates.reload();
        }}
      >
        <p>
          The update is removed from the project{deleting?.customer_visible ? " and from the customer's workspace" : ""}. A notification already sent to
          the customer is not recalled.
        </p>
      </ConfirmDialog>
    </Card>
  );
}
