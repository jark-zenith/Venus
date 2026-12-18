import {
  Badge,
  ButtonLink,
  Card,
  CardContent,
  CardHeader,
  DetailRow,
  EmptyState,
  ErrorState,
  IconChart,
  IconCheck,
  IconClock,
  LoadingBlock,
  PageHeader,
  ProgressBar,
} from "@/components/ui";
import { getMyProjects, type CustomerProject } from "@/lib/api";
import { formatCalendarDate, formatDate, formatDateTime, label, projectStatusLabels, taskStatusLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RefreshButton } from "./components";
import { PROJECT_TONES, TASK_TONES, isOverdue, tone } from "./work";

export default function ProjectsPage() {
  const { data, error, loading, reload } = useAsync(getMyProjects, []);
  const projects = data ?? [];
  const open = projects.filter((project) => !["completed", "cancelled"].includes(project.status));
  const closed = projects.filter((project) => ["completed", "cancelled"].includes(project.status));

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Orders and payments"
        title="Project progress"
        description="Milestones and updates the Venus team shares on work for you."
        actions={<RefreshButton onClick={reload} loading={loading && Boolean(data)} />}
      />

      {loading && !data ? (
        <LoadingBlock label="Loading your projects" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : projects.length === 0 ? (
        <EmptyState icon={<IconChart size={22} />} title="No projects yet" action={<ButtonLink to="/workspace/quotations">View quotations</ButtonLink>}>
          A project starts once Venus approves your request and the work is scheduled. Its milestones and updates will appear here.
        </EmptyState>
      ) : (
        <>
          {open.length > 0 ? (
            <section aria-labelledby="open-projects" className="grid gap-4">
              <h2 id="open-projects" className="text-lg font-semibold tracking-tight text-ink">
                In progress
              </h2>
              {open.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </section>
          ) : null}
          {closed.length > 0 ? (
            <section aria-labelledby="closed-projects" className="grid gap-4">
              <h2 id="closed-projects" className="text-lg font-semibold tracking-tight text-ink">
                Finished
              </h2>
              {closed.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function ProjectCard({ project }: { project: CustomerProject }) {
  const progress = project.task_total > 0 ? (project.task_done / project.task_total) * 100 : project.status === "completed" ? 100 : 0;
  const openProject = !["completed", "cancelled"].includes(project.status);
  const overdue = isOverdue(project.due_date, openProject);

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-ink">{project.name}</h3>
          {project.service_title ? <p className="mt-0.5 text-sm text-mut">{project.service_title}</p> : null}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={tone(PROJECT_TONES, project.status)}>{label(projectStatusLabels, project.status)}</Badge>
          {overdue ? <Badge tone="warning">Past target date</Badge> : null}
        </div>
      </CardHeader>
      <CardContent className="grid gap-5">
        {project.summary ? <p className="whitespace-pre-line text-sm leading-relaxed text-mut">{project.summary}</p> : null}

        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="divide-y divide-line">
            <DetailRow label="Started">{project.start_date ? formatCalendarDate(project.start_date) : "Not scheduled yet"}</DetailRow>
            <DetailRow label="Target date">{project.due_date ? formatCalendarDate(project.due_date) : "To be confirmed"}</DetailRow>
            {project.completed_at ? <DetailRow label="Completed">{formatDate(project.completed_at)}</DetailRow> : null}
          </div>
          <div className="grid content-start gap-2">
            <ProgressBar value={progress} label="Milestones done" />
            <p className="text-xs text-mut">
              {project.task_total > 0
                ? `${project.task_done} of ${project.task_total} shared milestones complete`
                : "Venus has not shared milestones for this project yet."}
            </p>
          </div>
        </div>

        {project.milestones.length > 0 ? (
          <div>
            <h4 className="text-sm font-semibold text-ink">Milestones</h4>
            <ol className="mt-2 grid gap-2">
              {project.milestones.map((milestone, index) => {
                const done = milestone.status === "done";
                const late = isOverdue(milestone.due_date, !done);
                return (
                  <li key={`${milestone.title}-${index}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3">
                    <span
                      aria-hidden="true"
                      className={cn("grid size-7 shrink-0 place-items-center rounded-full", done ? "bg-ok-soft text-ok" : "bg-card text-mut")}
                    >
                      {done ? <IconCheck size={15} /> : <IconClock size={15} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink">{milestone.title}</p>
                      <p className="text-xs text-mut">
                        {done && milestone.completed_at
                          ? `Completed ${formatDate(milestone.completed_at)}`
                          : milestone.due_date
                            ? `Target ${formatCalendarDate(milestone.due_date)}`
                            : "No target date"}
                      </p>
                    </div>
                    <Badge tone={late ? "warning" : tone(TASK_TONES, milestone.status)}>
                      {late ? "Past target date" : label(taskStatusLabels, milestone.status)}
                    </Badge>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : null}

        <div>
          <h4 className="text-sm font-semibold text-ink">Updates from Venus</h4>
          {project.updates.length === 0 ? (
            <p className="mt-2 text-sm text-mut">No updates yet. Venus posts progress notes here as work moves forward.</p>
          ) : (
            <ul className="mt-2 grid gap-3 border-l-2 border-line pl-4">
              {project.updates.map((update, index) => (
                <li key={`${update.created_at}-${index}`}>
                  <time className="text-xs text-mut" dateTime={update.created_at}>
                    {formatDateTime(update.created_at)}
                  </time>
                  <p className="mt-0.5 whitespace-pre-line text-sm leading-relaxed text-ink">{update.body}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
