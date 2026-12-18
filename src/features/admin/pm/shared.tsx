import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Alert, Button, Checkbox, Dialog, Field, Input, Select, Textarea, useToast } from "@/components/ui";
import {
  createProject,
  createTask,
  updateProject,
  updateTask,
  type MemberRow,
  type ProjectInput,
  type ProjectRow,
  type ProjectStatus,
  type TaskInput,
  type TaskPriority,
  type TaskRow,
  type TaskStatus,
  type WonRequest,
} from "@/lib/admin-api";
import { nairobiToday, projectStatusLabels, taskStatusLabels } from "@/lib/format";
import { toUserError } from "@/lib/errors";
import { PRIORITY_ORDER, priorityLabels } from "../shared/labels";
import type { PeopleDirectory } from "../shared/people";

/* Limits mirror the CHECK constraints in 20261215120000_projects_tasks_workspace_reads.sql. */
export const LIMITS = {
  projectName: [3, 140],
  projectSummary: 2000,
  taskTitle: [2, 200],
  taskDescription: 4000,
  updateBody: [2, 2000],
} as const;

export const PROJECT_STATUSES: ProjectStatus[] = ["planning", "active", "on_hold", "completed", "cancelled"];
export const TASK_STATUSES: TaskStatus[] = ["todo", "in_progress", "review", "blocked", "done"];
export const OPEN_PROJECT_STATUSES = new Set<ProjectStatus>(["planning", "active", "on_hold"]);

export function projectPath(id: string): string {
  return `/admin/pm/project?id=${encodeURIComponent(id)}`;
}

export function isTaskOverdue(task: Pick<TaskRow, "status" | "due_date">, today = nairobiToday()): boolean {
  return task.status !== "done" && Boolean(task.due_date) && (task.due_date as string) < today;
}

export function isProjectOverdue(project: Pick<ProjectRow, "status" | "due_date">, today = nairobiToday()): boolean {
  return OPEN_PROJECT_STATUSES.has(project.status) && Boolean(project.due_date) && (project.due_date as string) < today;
}

/** Customer-facing label of the service request a project came from. */
export function requestLabel(project: ProjectRow, serviceTitle: (key: string | null | undefined) => string): string | null {
  if (!project.request) return null;
  const who = project.request.company ? `${project.request.name} (${project.request.company})` : project.request.name;
  const pkg = project.request.package_name ? ` · ${project.request.package_name}` : "";
  return `${who} · ${serviceTitle(project.request.service)}${pkg}`;
}

const priorityTone: Record<TaskPriority, string> = {
  urgent: "bg-er-soft text-er",
  high: "bg-wn-soft text-wn",
  medium: "bg-card text-mut",
  low: "bg-card text-mut",
};

export function PriorityLabel({ priority }: { priority: TaskPriority }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${priorityTone[priority]}`}>
      {priorityLabels[priority]}
    </span>
  );
}

/** Confirmation step for anything destructive. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) setError(null);
  }, [open]);
  return (
    <Dialog
      open={open}
      onClose={() => (busy ? undefined : onClose())}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Keep it
          </Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onConfirm();
                onClose();
              } catch (failure) {
                setError(toUserError(failure).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 text-sm leading-relaxed text-mut">
        {children}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Project form
// ---------------------------------------------------------------------------

interface ProjectDraft {
  name: string;
  summary: string;
  status: ProjectStatus;
  start_date: string;
  due_date: string;
  quote_request_id: string;
}

function projectDraft(project?: ProjectRow | null, request?: WonRequest | null): ProjectDraft {
  return {
    name: project?.name ?? (request ? `${request.company || request.name} project`.slice(0, 140) : ""),
    summary: project?.summary ?? "",
    status: project?.status ?? "planning",
    start_date: project?.start_date ?? "",
    due_date: project?.due_date ?? "",
    quote_request_id: project?.quote_request_id ?? request?.id ?? "",
  };
}

export function validateProject(draft: ProjectDraft): Partial<Record<keyof ProjectDraft, string>> {
  const errors: Partial<Record<keyof ProjectDraft, string>> = {};
  const name = draft.name.trim();
  if (name.length < LIMITS.projectName[0] || name.length > LIMITS.projectName[1]) {
    errors.name = `Use ${LIMITS.projectName[0]}–${LIMITS.projectName[1]} characters.`;
  }
  if (draft.summary.trim().length > LIMITS.projectSummary) errors.summary = `Keep the summary under ${LIMITS.projectSummary} characters.`;
  if (draft.start_date && draft.due_date && draft.due_date < draft.start_date) errors.due_date = "The due date cannot be before the start date.";
  return errors;
}

export function ProjectFormDialog({
  open,
  onClose,
  project,
  wonRequests = [],
  initialRequest,
  serviceTitle,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** Existing project to edit; omit to create one. */
  project?: ProjectRow | null;
  wonRequests?: WonRequest[];
  initialRequest?: WonRequest | null;
  serviceTitle: (key: string | null | undefined) => string;
  onSaved: (project: ProjectRow | null) => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<ProjectDraft>(() => projectDraft(project, initialRequest));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(projectDraft(project, initialRequest));
      setTouched(false);
      setError(null);
    }
  }, [open, project, initialRequest]);

  const errors = validateProject(draft);
  const shownErrors = touched ? errors : {};
  const set = <K extends keyof ProjectDraft>(key: K, value: ProjectDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length > 0) return;
    setBusy(true);
    setError(null);
    const input: ProjectInput = {
      name: draft.name.trim(),
      summary: draft.summary.trim() || null,
      status: draft.status,
      start_date: draft.start_date || null,
      due_date: draft.due_date || null,
    };
    try {
      if (project) {
        await updateProject(project.id, input);
        toast("Project updated", "success");
        onSaved(null);
      } else {
        const created = await createProject({ ...input, quote_request_id: draft.quote_request_id || null });
        toast("Project created", "success");
        onSaved(created);
      }
      onClose();
    } catch (failure) {
      const message = toUserError(failure).message;
      setError(/duplicate|unique/i.test(message) ? "That service request already has a project." : message);
    } finally {
      setBusy(false);
    }
  }

  const formId = project ? `project-edit-${project.id}` : "project-create";
  return (
    <Dialog
      open={open}
      onClose={() => (busy ? undefined : onClose())}
      title={project ? "Edit project" : "New project"}
      description={
        project
          ? "Changes are saved to the audit log."
          : "Link an approved service request so the customer can follow progress in their workspace."
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {project ? "Save changes" : "Create project"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="grid gap-4" noValidate>
        {!project ? (
          <Field
            label="Approved service request"
            optional
            hint={
              wonRequests.length === 0
                ? "No approved requests are waiting for a project. Internal projects have no customer."
                : "The customer on the request is linked automatically. Leave empty for an internal project."
            }
          >
            {({ id, describedBy }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                value={draft.quote_request_id}
                onChange={(event) => {
                  const value = event.target.value;
                  const request = wonRequests.find((item) => item.id === value);
                  setDraft((current) => ({
                    ...current,
                    quote_request_id: value,
                    name: current.name.trim() || !request ? current.name : `${request.company || request.name} project`.slice(0, 140),
                  }));
                }}
              >
                <option value="">Internal project (no customer)</option>
                {wonRequests.map((request) => (
                  <option key={request.id} value={request.id}>
                    {request.company || request.name} · {serviceTitle(request.service)}
                    {request.package_name ? ` · ${request.package_name}` : ""}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}

        <Field label="Project name" error={shownErrors.name}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              value={draft.name}
              maxLength={LIMITS.projectName[1]}
              required
              onChange={(event) => set("name", event.target.value)}
            />
          )}
        </Field>

        <Field label="Summary" optional error={shownErrors.summary} hint={`${draft.summary.length}/${LIMITS.projectSummary}`}>
          {({ id, describedBy, invalid }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              value={draft.summary}
              maxLength={LIMITS.projectSummary}
              onChange={(event) => set("summary", event.target.value)}
            />
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Status">
            {({ id }) => (
              <Select id={id} value={draft.status} onChange={(event) => set("status", event.target.value as ProjectStatus)}>
                {PROJECT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {projectStatusLabels[status]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Start date" optional>
            {({ id }) => <Input id={id} type="date" value={draft.start_date} onChange={(event) => set("start_date", event.target.value)} />}
          </Field>
          <Field label="Due date" optional error={shownErrors.due_date}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                type="date"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                min={draft.start_date || undefined}
                value={draft.due_date}
                onChange={(event) => set("due_date", event.target.value)}
              />
            )}
          </Field>
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Task form
// ---------------------------------------------------------------------------

interface TaskDraft {
  project_id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: string;
  due_date: string;
  customer_visible: boolean;
}

function taskDraft(task: TaskRow | null | undefined, projectId: string): TaskDraft {
  return {
    project_id: task?.project_id ?? projectId,
    title: task?.title ?? "",
    description: task?.description ?? "",
    status: task?.status ?? "todo",
    priority: task?.priority ?? "medium",
    assignee_id: task?.assignee_id ?? "",
    due_date: task?.due_date ?? "",
    customer_visible: task?.customer_visible ?? false,
  };
}

/**
 * Create or edit a task. Assignees are limited to the project's members,
 * because only members can see and update a project's tasks (RLS).
 */
export function TaskFormDialog({
  open,
  onClose,
  task,
  projectId,
  projects,
  members,
  people,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  task?: TaskRow | null;
  /** Fixed project; when empty the person picks one from `projects`. */
  projectId?: string;
  projects?: ProjectRow[];
  members: MemberRow[];
  people: PeopleDirectory;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<TaskDraft>(() => taskDraft(task, projectId ?? ""));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(taskDraft(task, projectId ?? ""));
      setTouched(false);
      setError(null);
    }
  }, [open, task, projectId]);

  const set = <K extends keyof TaskDraft>(key: K, value: TaskDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const projectMembers = members.filter((member) => member.project_id === draft.project_id);
  const assigneeIds = new Set(projectMembers.map((member) => member.user_id));
  const staleAssignee = draft.assignee_id && !assigneeIds.has(draft.assignee_id) ? draft.assignee_id : null;

  const title = draft.title.trim();
  const errors: Partial<Record<keyof TaskDraft, string>> = {};
  if (!draft.project_id) errors.project_id = "Choose a project.";
  if (title.length < LIMITS.taskTitle[0] || title.length > LIMITS.taskTitle[1]) errors.title = `Use ${LIMITS.taskTitle[0]}–${LIMITS.taskTitle[1]} characters.`;
  if (draft.description.trim().length > LIMITS.taskDescription) errors.description = `Keep the description under ${LIMITS.taskDescription} characters.`;
  const shown = touched ? errors : {};

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length > 0) return;
    setBusy(true);
    setError(null);
    const input: TaskInput = {
      title,
      description: draft.description.trim() || null,
      status: draft.status,
      priority: draft.priority,
      assignee_id: draft.assignee_id || null,
      due_date: draft.due_date || null,
      customer_visible: draft.customer_visible,
    };
    try {
      if (task) await updateTask(task.id, input);
      else await createTask(draft.project_id, input);
      toast(task ? "Task updated" : "Task added", "success");
      onSaved();
      onClose();
    } catch (failure) {
      setError(toUserError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  const formId = task ? `task-edit-${task.id}` : "task-create";
  const pickProject = !projectId && !task;
  return (
    <Dialog
      open={open}
      onClose={() => (busy ? undefined : onClose())}
      title={task ? "Edit task" : "New task"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {task ? "Save task" : "Add task"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="grid gap-4" noValidate>
        {pickProject ? (
          <Field label="Project" error={shown.project_id}>
            {({ id, describedBy, invalid }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={draft.project_id}
                onChange={(event) => setDraft((current) => ({ ...current, project_id: event.target.value, assignee_id: "" }))}
              >
                <option value="">Choose a project</option>
                {(projects ?? [])
                  .filter((project) => OPEN_PROJECT_STATUSES.has(project.status))
                  .map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        ) : null}

        <Field label="Title" error={shown.title}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              value={draft.title}
              maxLength={LIMITS.taskTitle[1]}
              onChange={(event) => set("title", event.target.value)}
            />
          )}
        </Field>

        <Field label="Description" optional error={shown.description}>
          {({ id, describedBy, invalid }) => (
            <Textarea
              id={id}
              rows={3}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              value={draft.description}
              maxLength={LIMITS.taskDescription}
              onChange={(event) => set("description", event.target.value)}
            />
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Status">
            {({ id }) => (
              <Select id={id} value={draft.status} onChange={(event) => set("status", event.target.value as TaskStatus)}>
                {TASK_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {taskStatusLabels[status]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Priority">
            {({ id }) => (
              <Select id={id} value={draft.priority} onChange={(event) => set("priority", event.target.value as TaskPriority)}>
                {PRIORITY_ORDER.map((priority) => (
                  <option key={priority} value={priority}>
                    {priorityLabels[priority]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Assignee"
            optional
            hint={draft.project_id && projectMembers.length === 0 ? "Add people to the project first; only members can be assigned." : undefined}
          >
            {({ id, describedBy }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                value={draft.assignee_id}
                disabled={!draft.project_id}
                onChange={(event) => set("assignee_id", event.target.value)}
              >
                <option value="">Unassigned</option>
                {projectMembers.map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {people.nameOf(member.user_id)}
                  </option>
                ))}
                {staleAssignee ? <option value={staleAssignee}>{people.nameOf(staleAssignee)} (no longer a member)</option> : null}
              </Select>
            )}
          </Field>
          <Field label="Due date" optional>
            {({ id }) => <Input id={id} type="date" value={draft.due_date} onChange={(event) => set("due_date", event.target.value)} />}
          </Field>
        </div>

        <Checkbox
          checked={draft.customer_visible}
          onChange={(event) => set("customer_visible", event.target.checked)}
          label={
            <>
              Show as a milestone to the customer
              <span className="block text-xs text-mut">Only for projects linked to a customer. The title, status and due date become visible in their workspace.</span>
            </>
          }
        />
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </form>
    </Dialog>
  );
}
