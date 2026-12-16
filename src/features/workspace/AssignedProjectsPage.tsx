import { useState, type FormEvent } from "react";
import { Link } from "@/app/router";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  DetailRow,
  EmptyState,
  ErrorState,
  Field,
  IconFolder,
  LoadingBlock,
  PageHeader,
  ProgressBar,
  Textarea,
  useToast,
} from "@/components/ui";
import {
  getMyProjectMemberships,
  getProjectTasks,
  getProjectUpdates,
  postProjectTeamUpdate,
  type ProjectMembership,
  type WorkTask,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCalendarDate, formatDateTime, label, projectStatusLabels, taskStatusLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RefreshButton } from "./components";
import { MEMBER_ROLE_LABELS, PRIORITY_LABELS, PRIORITY_TONES, PROJECT_TONES, TASK_TONES, isOverdue, tone } from "./work";

const UPDATE_MIN = 2;
const UPDATE_MAX = 2000;

export default function AssignedProjectsPage() {
  const { data, error, loading, reload } = useAsync(getMyProjectMemberships, []);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Project work"
        title="Assigned projects"
        description="Projects Venus has added you to, with their tasks and team notes."
        actions={<RefreshButton onClick={reload} loading={loading && Boolean(data)} />}
      />

      {loading && !data ? (
        <LoadingBlock label="Loading your projects" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (data?.length ?? 0) === 0 ? (
        <EmptyState icon={<IconFolder size={22} />} title="No assigned projects">
          When a Venus project manager adds you to a project team, it appears here.
        </EmptyState>
      ) : (
        <ul className="grid gap-4">
          {data!.map((membership) => (
            <li key={membership.project!.id}>
              <MembershipCard
                membership={membership}
                open={openId === membership.project!.id}
                onToggle={() => setOpenId((current) => (current === membership.project!.id ? null : membership.project!.id))}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MembershipCard({ membership, open, onToggle }: { membership: ProjectMembership; open: boolean; onToggle: () => void }) {
  const project = membership.project!;
  const active = !["completed", "cancelled"].includes(project.status);
  const panelId = `project-${project.id}`;
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-ink">{project.name}</h2>
          <p className="mt-0.5 text-xs text-mut">
            {MEMBER_ROLE_LABELS[membership.role] ?? membership.role} · added {formatDateTime(membership.added_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={tone(PROJECT_TONES, project.status)}>{label(projectStatusLabels, project.status)}</Badge>
          {isOverdue(project.due_date, active) ? <Badge tone="warning">Past due date</Badge> : null}
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        {project.summary ? <p className="line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-mut">{project.summary}</p> : null}
        <div className="grid gap-x-6 sm:grid-cols-2">
          <DetailRow label="Start">{project.start_date ? formatCalendarDate(project.start_date) : "Not set"}</DetailRow>
          <DetailRow label="Due">{project.due_date ? formatCalendarDate(project.due_date) : "Not set"}</DetailRow>
        </div>
        <div>
          <Button variant="secondary" size="sm" onClick={onToggle} aria-expanded={open} aria-controls={panelId}>
            {open ? "Hide tasks and notes" : "Show tasks and notes"}
          </Button>
        </div>
        {open ? (
          <div id={panelId}>
            <ProjectDetail projectId={project.id} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ProjectDetail({ projectId }: { projectId: string }) {
  const { user } = useAuth();
  const tasks = useAsync(() => getProjectTasks(projectId), [projectId]);
  const updates = useAsync(() => getProjectUpdates(projectId), [projectId]);
  const list = tasks.data ?? [];
  const done = list.filter((task) => task.status === "done").length;

  return (
    <div className="grid gap-6 border-t border-line pt-4 lg:grid-cols-2">
      <section aria-label="Project tasks" className="grid content-start gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">Tasks</h3>
          <Link to="/workspace/tasks" className="text-xs font-semibold text-link underline-offset-4 hover:underline">
            My tasks
          </Link>
        </div>
        {tasks.loading && !tasks.data ? (
          <LoadingBlock label="Loading tasks" rows={2} />
        ) : tasks.error ? (
          <ErrorState error={tasks.error} onRetry={tasks.reload} />
        ) : list.length === 0 ? (
          <p className="text-sm text-mut">No tasks have been added to this project yet.</p>
        ) : (
          <>
            <ProgressBar value={(done / list.length) * 100} label={`${done} of ${list.length} tasks done`} />
            <ul className="grid gap-2">
              {list.map((task) => (
                <TaskLine key={task.id} task={task} mine={task.assignee_id === user?.id} />
              ))}
            </ul>
          </>
        )}
      </section>
      <section aria-label="Team notes" className="grid content-start gap-3">
        <h3 className="text-sm font-semibold text-ink">Team notes</h3>
        <PostUpdate projectId={projectId} onPosted={updates.reload} />
        {updates.loading && !updates.data ? (
          <LoadingBlock label="Loading notes" rows={2} />
        ) : updates.error ? (
          <ErrorState error={updates.error} onRetry={updates.reload} />
        ) : (updates.data?.length ?? 0) === 0 ? (
          <p className="text-sm text-mut">No notes yet.</p>
        ) : (
          <ul className="grid gap-3 border-l-2 border-line pl-4">
            {updates.data!.map((update) => (
              <li key={update.id}>
                <div className="flex flex-wrap items-center gap-2 text-xs text-mut">
                  <time dateTime={update.created_at}>{formatDateTime(update.created_at)}</time>
                  {update.created_by === user?.id ? <span>· you</span> : null}
                  <Badge tone={update.customer_visible ? "accent" : "neutral"}>{update.customer_visible ? "Shared with client" : "Team only"}</Badge>
                </div>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-ink">{update.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function TaskLine({ task, mine }: { task: WorkTask; mine: boolean }) {
  const late = isOverdue(task.due_date, task.status !== "done");
  return (
    <li className="rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 text-sm font-medium text-ink">{task.title}</p>
        <div className="flex flex-wrap gap-1.5">
          {mine ? <Badge tone="accent">Yours</Badge> : null}
          <Badge tone={tone(TASK_TONES, task.status)}>{label(taskStatusLabels, task.status)}</Badge>
        </div>
      </div>
      <p className="mt-1 text-xs text-mut">
        <Badge tone={tone(PRIORITY_TONES, task.priority)} className="mr-1.5">
          {label(PRIORITY_LABELS, task.priority)}
        </Badge>
        {task.due_date ? <span className={late ? "font-semibold text-wn" : undefined}>Due {formatCalendarDate(task.due_date)}</span> : "No due date"}
      </p>
    </li>
  );
}

function PostUpdate({ projectId, onPosted }: { projectId: string; onPosted: () => void }) {
  const toast = useToast();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = body.trim();
    if (text.length < UPDATE_MIN || text.length > UPDATE_MAX) {
      setError(`Write between ${UPDATE_MIN} and ${UPDATE_MAX} characters.`);
      return;
    }
    setError(null);
    setPosting(true);
    try {
      await postProjectTeamUpdate(projectId, text);
      setBody("");
      toast("Note posted for the team.", "success");
      onPosted();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Your note could not be posted.");
    } finally {
      setPosting(false);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-2">
      <Field label="Add a note" hint="Notes are visible to the project team. Project managers decide what clients see." error={error}>
        {({ id, describedBy, invalid }) => (
          <Textarea id={id} rows={3} maxLength={UPDATE_MAX} aria-describedby={describedBy} aria-invalid={invalid} value={body} onChange={(event) => setBody(event.target.value)} />
        )}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" size="sm" loading={posting} disabled={!body.trim()}>
          Post note
        </Button>
      </div>
    </form>
  );
}

