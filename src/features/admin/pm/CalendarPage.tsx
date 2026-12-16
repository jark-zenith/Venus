import { useMemo, useState } from "react";
import { Link } from "@/app/router";
import { Button, Checkbox, ErrorState, IconArrowLeft, IconArrowRight, LoadingBlock, PageHeader, StatusBadge } from "@/components/ui";
import { listProjects, listTasks, type ProjectRow, type TaskRow } from "@/lib/admin-api";
import { label, nairobiToday, projectStatusLabels, taskStatusLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RequirePermission } from "../shared/access";
import { usePeople } from "../shared/people";
import { OPEN_PROJECT_STATUSES, isProjectOverdue, isTaskOverdue, projectPath } from "./shared";

export default function CalendarPage() {
  return (
    <RequirePermission anyOf={["projects.manage"]}>
      <Calendar />
    </RequirePermission>
  );
}

type CalendarEvent =
  | { kind: "project"; day: string; id: string; title: string; project: ProjectRow; overdue: boolean }
  | { kind: "task"; day: string; id: string; title: string; task: TaskRow; project: ProjectRow | undefined; overdue: boolean };

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MAX_PER_CELL = 3;

/** YYYY-MM-DD for a UTC date (calendar arithmetic only; no time zone shift). */
function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function monthTitle(year: number, month: number): string {
  return new Intl.DateTimeFormat("en-KE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month, 1)));
}

function longDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-KE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Monday-first grid covering the whole month (5 or 6 weeks). */
function monthGrid(year: number, month: number): string[] {
  const first = new Date(Date.UTC(year, month, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const start = new Date(Date.UTC(year, month, 1 - offset));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells = Math.ceil((offset + daysInMonth) / 7) * 7;
  return Array.from({ length: cells }, (_, index) => dayKey(new Date(start.getTime() + index * 86_400_000)));
}

function Calendar() {
  const people = usePeople();
  const data = useAsync(async () => {
    const [projects, tasks] = await Promise.all([listProjects(), listTasks()]);
    return { projects, tasks };
  }, []);
  const today = nairobiToday();
  const [cursor, setCursor] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }));
  const [showClosed, setShowClosed] = useState(false);
  const [showTasks, setShowTasks] = useState(true);

  const monthPrefix = `${cursor.year}-${String(cursor.month + 1).padStart(2, "0")}`;
  const grid = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    if (!data.data) return map;
    const projectsById = new Map(data.data.projects.map((project) => [project.id, project]));
    const push = (event: CalendarEvent) => {
      const list = map.get(event.day) ?? [];
      list.push(event);
      map.set(event.day, list);
    };
    for (const project of data.data.projects) {
      if (!project.due_date) continue;
      if (!showClosed && !OPEN_PROJECT_STATUSES.has(project.status)) continue;
      push({ kind: "project", day: project.due_date, id: project.id, title: project.name, project, overdue: isProjectOverdue(project, today) });
    }
    if (showTasks) {
      for (const task of data.data.tasks) {
        if (!task.due_date) continue;
        if (!showClosed && task.status === "done") continue;
        const project = projectsById.get(task.project_id);
        if (!showClosed && project && !OPEN_PROJECT_STATUSES.has(project.status)) continue;
        push({ kind: "task", day: task.due_date, id: task.id, title: task.title, task, project, overdue: isTaskOverdue(task, today) });
      }
    }
    for (const list of map.values()) list.sort((a, b) => (a.kind === b.kind ? a.title.localeCompare(b.title) : a.kind === "project" ? -1 : 1));
    return map;
  }, [data.data, showClosed, showTasks, today]);

  const monthDays = [...byDay.keys()].filter((day) => day.startsWith(monthPrefix)).sort();
  const monthCount = monthDays.reduce((sum, day) => sum + (byDay.get(day)?.length ?? 0), 0);
  const undated = data.data
    ? data.data.projects.filter((project) => !project.due_date && OPEN_PROJECT_STATUSES.has(project.status)).length
    : 0;

  const move = (delta: number) =>
    setCursor((current) => {
      const date = new Date(Date.UTC(current.year, current.month + delta, 1));
      return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
    });

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Project management"
        title="Calendar"
        description="Project and task due dates by month. Dates are calendar days in Nairobi time."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => move(-1)} aria-label="Previous month">
            <IconArrowLeft size={16} />
          </Button>
          <h2 className="min-w-44 text-center text-lg font-semibold tracking-tight text-ink" aria-live="polite">
            {monthTitle(cursor.year, cursor.month)}
          </h2>
          <Button variant="secondary" size="sm" onClick={() => move(1)} aria-label="Next month">
            <IconArrowRight size={16} />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setCursor({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 })}>
            Today
          </Button>
        </div>
        <div className="flex flex-wrap gap-4">
          <Checkbox checked={showTasks} onChange={(event) => setShowTasks(event.target.checked)} label="Show tasks" />
          <Checkbox checked={showClosed} onChange={(event) => setShowClosed(event.target.checked)} label="Include done and closed" />
        </div>
      </div>

      {data.error && !data.data ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : !data.data ? (
        <LoadingBlock label="Loading calendar" />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-4 text-xs text-mut">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-acc" aria-hidden="true" /> Project due
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full border border-mut" aria-hidden="true" /> Task due
            </span>
            <span className="flex items-center gap-1.5">
              <span className="font-semibold text-er">Red</span> overdue
            </span>
            {undated > 0 ? <span>{undated} open project{undated === 1 ? " has" : "s have"} no due date.</span> : null}
          </div>

          {/* Month grid (tablet and desktop). */}
          <table className="hidden w-full table-fixed border-collapse overflow-hidden rounded-2xl border border-line md:table">
            <caption className="sr-only">Due dates in {monthTitle(cursor.year, cursor.month)}</caption>
            <thead>
              <tr>
                {WEEKDAYS.map((weekday) => (
                  <th key={weekday} scope="col" className="border-b border-line bg-card px-2 py-2 text-left text-xs font-semibold text-mut">
                    {weekday}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: grid.length / 7 }, (_, week) => (
                <tr key={week}>
                  {grid.slice(week * 7, week * 7 + 7).map((day) => {
                    const events = byDay.get(day) ?? [];
                    const inMonth = day.startsWith(monthPrefix);
                    const isToday = day === today;
                    return (
                      <td key={day} className={cn("h-28 border border-line p-1.5 align-top", !inMonth && "bg-card/50")}>
                        <p
                          className={cn(
                            "mb-1 inline-grid size-6 place-items-center rounded-full text-xs",
                            isToday ? "bg-ink font-semibold text-bg" : inMonth ? "text-ink" : "text-mut",
                          )}
                        >
                          <span className="sr-only">{longDay(day)}</span>
                          <span aria-hidden="true">{Number(day.slice(8))}</span>
                        </p>
                        <ul className="grid gap-0.5">
                          {events.slice(0, MAX_PER_CELL).map((event) => (
                            <li key={`${event.kind}-${event.id}`}>
                              <EventChip event={event} />
                            </li>
                          ))}
                          {events.length > MAX_PER_CELL ? <li className="px-1 text-[11px] text-mut">+{events.length - MAX_PER_CELL} more (see list)</li> : null}
                        </ul>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>

          {/* Agenda list: the only view on phones and the full list everywhere. */}
          <section aria-labelledby="agenda-heading" className="grid gap-3">
            <h2 id="agenda-heading" className="text-lg font-semibold tracking-tight text-ink">
              Due this month <span className="text-sm font-normal text-mut">({monthCount})</span>
            </h2>
            {monthDays.length === 0 ? (
              <p className="text-sm text-mut">Nothing is due in {monthTitle(cursor.year, cursor.month)}.</p>
            ) : (
              <ol className="grid gap-3">
                {monthDays.map((day) => (
                  <li key={day} className="rounded-2xl border border-line bg-surface p-4">
                    <h3 className={cn("text-sm font-semibold", day === today ? "text-link" : "text-ink")}>
                      {longDay(day)}
                      {day === today ? " · Today" : ""}
                    </h3>
                    <ul className="mt-2 grid gap-2">
                      {(byDay.get(day) ?? []).map((event) => (
                        <li key={`${event.kind}-${event.id}`} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <div className="min-w-0">
                            <Link
                              to={projectPath(event.kind === "project" ? event.project.id : event.task.project_id)}
                              className={cn("font-medium underline-offset-4 hover:underline", event.overdue ? "text-er" : "text-ink")}
                            >
                              {event.kind === "project" ? "Project due: " : ""}
                              {event.title}
                            </Link>
                            {event.kind === "task" ? (
                              <p className="text-xs text-mut">
                                {event.project?.name ?? "Unknown project"} · {people.nameOf(event.task.assignee_id)}
                              </p>
                            ) : null}
                          </div>
                          {event.kind === "project" ? (
                            <StatusBadge status={event.project.status} label={label(projectStatusLabels, event.project.status)} />
                          ) : (
                            <StatusBadge status={event.task.status} label={event.overdue ? "Overdue" : label(taskStatusLabels, event.task.status)} />
                          )}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function EventChip({ event }: { event: CalendarEvent }) {
  const projectId = event.kind === "project" ? event.project.id : event.task.project_id;
  const done = event.kind === "task" ? event.task.status === "done" : !OPEN_PROJECT_STATUSES.has(event.project.status);
  return (
    <Link
      to={projectPath(projectId)}
      title={event.kind === "task" ? `${event.title} (${event.project?.name ?? "project"})` : `Project due: ${event.title}`}
      className={cn(
        "block truncate rounded-md px-1.5 py-0.5 text-[11px] leading-4 transition-colors",
        event.kind === "project" ? "bg-acc-soft font-semibold text-link hover:bg-acc/20" : "border border-line text-ink hover:bg-card",
        event.overdue && "text-er",
        done && "line-through opacity-60",
      )}
    >
      {event.kind === "project" ? "Due: " : ""}
      {event.title}
    </Link>
  );
}
