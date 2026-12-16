import { useMemo, useState } from "react";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  IconList,
  LoadingBlock,
  PageHeader,
  Segmented,
  Select,
  useToast,
} from "@/components/ui";
import { getMyAssignedTasks, updateMyTaskStatus, type WorkTask } from "@/lib/api";
import { formatCalendarDate, label, nairobiToday, projectStatusLabels, taskStatusLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RefreshButton, StatTile } from "./components";
import { PRIORITY_LABELS, PRIORITY_TONES, TASK_TONES, isOverdue, tone } from "./work";

type Filter = "open" | "overdue" | "review" | "done" | "all";

const STATUS_ORDER: WorkTask["status"][] = ["todo", "in_progress", "review", "blocked", "done"];
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

function sortTasks(a: WorkTask, b: WorkTask): number {
  const dueA = a.due_date ?? "9999-12-31";
  const dueB = b.due_date ?? "9999-12-31";
  if (dueA !== dueB) return dueA < dueB ? -1 : 1;
  return (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
}

export default function TasksPage() {
  const { data, error, loading, reload } = useAsync(getMyAssignedTasks, []);
  const [filter, setFilter] = useState<Filter>("open");
  const [overrides, setOverrides] = useState<Record<string, WorkTask["status"]>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const toast = useToast();
  const today = nairobiToday();

  const tasks = useMemo(
    () => (data ?? []).map((task) => (overrides[task.id] ? { ...task, status: overrides[task.id] } : task)).sort(sortTasks),
    [data, overrides],
  );
  const openTasks = tasks.filter((task) => task.status !== "done");
  const overdue = openTasks.filter((task) => isOverdue(task.due_date, true, today));
  const dueToday = openTasks.filter((task) => task.due_date?.slice(0, 10) === today);

  const visible = tasks.filter((task) => {
    if (filter === "open") return task.status !== "done";
    if (filter === "overdue") return task.status !== "done" && isOverdue(task.due_date, true, today);
    if (filter === "review") return task.status === "review";
    if (filter === "done") return task.status === "done";
    return true;
  });

  const changeStatus = async (task: WorkTask, status: WorkTask["status"]) => {
    if (status === task.status) return;
    setSaving(task.id);
    try {
      await updateMyTaskStatus(task.id, status);
      setOverrides((current) => ({ ...current, [task.id]: status }));
      toast(`"${task.title}" moved to ${label(taskStatusLabels, status).toLowerCase()}.`, "success");
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : "The task could not be updated.", "error");
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Project work"
        title="My tasks"
        description="Tasks assigned to you across Venus projects. Update the status as you work."
        actions={
          <RefreshButton
            onClick={() => {
              setOverrides({});
              reload();
            }}
            loading={loading && Boolean(data)}
          />
        }
      />

      {loading && !data ? (
        <LoadingBlock label="Loading your tasks" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : tasks.length === 0 ? (
        <EmptyState icon={<IconList size={22} />} title="No tasks assigned to you">
          Tasks a project manager assigns to you appear here.
        </EmptyState>
      ) : (
        <>
          <section aria-label="Task summary" className="grid gap-3 sm:grid-cols-3">
            <StatTile label="Open tasks" value={openTasks.length} />
            <StatTile label="Due today" value={dueToday.length} />
            <StatTile label="Overdue" value={overdue.length} hint={overdue.length ? "Past their due date" : "Nothing overdue"} />
          </section>

          <Segmented
            label="Filter tasks"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "open", label: "Open" },
              { value: "overdue", label: "Overdue" },
              { value: "review", label: "In review" },
              { value: "done", label: "Done" },
              { value: "all", label: "All" },
            ]}
          />

          {visible.length === 0 ? (
            <p className="text-sm text-mut">No tasks match this filter.</p>
          ) : (
            <ul className="grid gap-3">
              {visible.map((task) => {
                const late = isOverdue(task.due_date, task.status !== "done", today);
                const projectClosed = task.project ? ["completed", "cancelled"].includes(task.project.status) : false;
                return (
                  <li key={task.id}>
                    <Card className={cn("p-4 sm:p-5", late && "border-wn/50")}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs text-mut">
                            {task.project?.name ?? "Project"}
                            {projectClosed ? ` · ${label(projectStatusLabels, task.project!.status).toLowerCase()}` : ""}
                          </p>
                          <h2 className="mt-0.5 text-base font-semibold text-ink">{task.title}</h2>
                          {task.description ? (
                            <p className="mt-1.5 line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-mut">{task.description}</p>
                          ) : null}
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-mut">
                            <Badge tone={tone(PRIORITY_TONES, task.priority)}>{label(PRIORITY_LABELS, task.priority)} priority</Badge>
                            {task.due_date ? (
                              <span className={late ? "font-semibold text-wn" : undefined}>
                                {late ? "Overdue · " : ""}Due {formatCalendarDate(task.due_date)}
                              </span>
                            ) : (
                              <span>No due date</span>
                            )}
                          </div>
                        </div>
                        <div className="grid w-full gap-1.5 sm:w-48">
                          <Badge tone={tone(TASK_TONES, task.status)} className="justify-self-start sm:justify-self-end">
                            {label(taskStatusLabels, task.status)}
                          </Badge>
                          <label className="text-xs text-mut">
                            <span className="sr-only">Status for {task.title}</span>
                            <Select
                              value={task.status}
                              disabled={saving !== null || projectClosed}
                              onChange={(event) => void changeStatus(task, event.target.value as WorkTask["status"])}
                              aria-busy={saving === task.id || undefined}
                            >
                              {STATUS_ORDER.map((status) => (
                                <option key={status} value={status}>
                                  {label(taskStatusLabels, status)}
                                </option>
                              ))}
                            </Select>
                          </label>
                        </div>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
