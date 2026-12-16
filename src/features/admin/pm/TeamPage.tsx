import { useMemo } from "react";
import { Link } from "@/app/router";
import {
  Alert,
  Badge,
  EmptyState,
  ErrorState,
  IconUsers,
  LoadingBlock,
  PageHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { listMembers, listProjects, listTasks, type MemberRole, type ProjectRow } from "@/lib/admin-api";
import { useAuth } from "@/lib/auth";
import { formatCalendarDate, formatNumber, nairobiToday } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RequirePermission } from "../shared/access";
import { memberRoleLabels, personKindLabel } from "../shared/labels";
import { usePeople } from "../shared/people";
import { OPEN_PROJECT_STATUSES, isTaskOverdue, projectPath } from "./shared";

export default function TeamPage() {
  return (
    <RequirePermission anyOf={["projects.manage"]}>
      <Team />
    </RequirePermission>
  );
}

interface Workload {
  userId: string;
  projects: Array<{ project: ProjectRow; role: MemberRole }>;
  open: number;
  inProgress: number;
  overdue: number;
  blocked: number;
  doneRecently: number;
  nextDue: string | null;
}

function Team() {
  const { access } = useAuth();
  const people = usePeople();
  const data = useAsync(async () => {
    const [projects, members, tasks] = await Promise.all([listProjects(), listMembers(), listTasks()]);
    return { projects, members, tasks };
  }, []);
  const today = nairobiToday();

  const workloads = useMemo(() => {
    if (!data.data) return [];
    const projectsById = new Map(data.data.projects.map((project) => [project.id, project]));
    const map = new Map<string, Workload>();
    const entry = (userId: string) => {
      let value = map.get(userId);
      if (!value) {
        value = { userId, projects: [], open: 0, inProgress: 0, overdue: 0, blocked: 0, doneRecently: 0, nextDue: null };
        map.set(userId, value);
      }
      return value;
    };
    for (const member of data.data.members) {
      const project = projectsById.get(member.project_id);
      if (project) entry(member.user_id).projects.push({ project, role: member.role });
    }
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    for (const task of data.data.tasks) {
      if (!task.assignee_id) continue;
      const value = entry(task.assignee_id);
      if (task.status === "done") {
        if (task.completed_at && task.completed_at >= since) value.doneRecently += 1;
        continue;
      }
      value.open += 1;
      if (task.status === "in_progress") value.inProgress += 1;
      if (task.status === "blocked") value.blocked += 1;
      if (isTaskOverdue(task, today)) value.overdue += 1;
      if (task.due_date && (!value.nextDue || task.due_date < value.nextDue)) value.nextDue = task.due_date;
    }
    return [...map.values()].sort((a, b) => b.open - a.open || people.nameOf(a.userId).localeCompare(people.nameOf(b.userId)));
  }, [data.data, today, people]);

  const busyIds = new Set(workloads.map((workload) => workload.userId));
  const available = people.people.filter((person) => !busyIds.has(person.user_id));

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Project management"
        title="Team"
        description="Who is on which project and how much open work each person has. Add or remove people from a project on its page."
      />

      <Alert tone="info" title="Who can join projects">
        Venus owners, staff with a permission and verified freelancers can be added to projects. Project membership only gives access to that project.
        {access.isOwner ? (
          <>
            {" "}
            Staff permissions are managed in{" "}
            <Link to="/admin/saas/team" className="font-semibold text-link underline-offset-4 hover:underline">
              Team and access
            </Link>
            .
          </>
        ) : null}
      </Alert>

      {data.error && !data.data ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : !data.data ? (
        <LoadingBlock label="Loading team workload" />
      ) : workloads.length === 0 ? (
        <EmptyState icon={<IconUsers size={22} />} title="Nobody is on a project yet">
          Open a project and add people to it. Their workload will show here.
        </EmptyState>
      ) : (
        <Table caption="Team workload">
          <THead>
            <TR>
              <TH>Person</TH>
              <TH>Projects</TH>
              <TH className="text-right">Open tasks</TH>
              <TH className="text-right">Overdue</TH>
              <TH className="text-right">Done (30 days)</TH>
              <TH>Next due</TH>
            </TR>
          </THead>
          <TBody>
            {workloads.map((workload) => {
              const person = people.find(workload.userId);
              const openProjects = workload.projects.filter((item) => OPEN_PROJECT_STATUSES.has(item.project.status));
              return (
                <TR key={workload.userId}>
                  <TD className="min-w-48">
                    <p className="font-medium text-ink">{people.nameOf(workload.userId)}</p>
                    <p className="text-xs text-mut">
                      {person ? personKindLabel(person.kind) : "No longer assignable"}
                      {person?.email ? ` · ${person.email}` : ""}
                    </p>
                  </TD>
                  <TD className="min-w-56">
                    {workload.projects.length === 0 ? (
                      <span className="text-sm text-mut">Assigned tasks only</span>
                    ) : (
                      <ul className="grid gap-1">
                        {openProjects.map(({ project, role }) => (
                          <li key={project.id} className="flex flex-wrap items-center gap-1.5 text-sm">
                            <Link to={projectPath(project.id)} className="text-ink underline-offset-4 hover:text-link hover:underline">
                              {project.name}
                            </Link>
                            <Badge>{memberRoleLabels[role]}</Badge>
                          </li>
                        ))}
                        {workload.projects.length > openProjects.length ? (
                          <li className="text-xs text-mut">+{workload.projects.length - openProjects.length} closed</li>
                        ) : null}
                      </ul>
                    )}
                  </TD>
                  <TD numeric>
                    {formatNumber(workload.open)}
                    {workload.inProgress || workload.blocked ? (
                      <span className="block text-xs font-normal text-mut">
                        {workload.inProgress} in progress{workload.blocked ? ` · ${workload.blocked} blocked` : ""}
                      </span>
                    ) : null}
                  </TD>
                  <TD numeric className={cn(workload.overdue > 0 && "font-semibold text-er")}>
                    {formatNumber(workload.overdue)}
                  </TD>
                  <TD numeric>{formatNumber(workload.doneRecently)}</TD>
                  <TD className="whitespace-nowrap text-sm">{formatCalendarDate(workload.nextDue)}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}

      {data.data && available.length > 0 ? (
        <section aria-labelledby="available-heading" className="grid gap-3">
          <h2 id="available-heading" className="text-lg font-semibold tracking-tight text-ink">
            Not on any project
          </h2>
          <ul className="flex flex-wrap gap-2">
            {available.map((person) => (
              <li key={person.user_id} className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm">
                <span className="font-medium text-ink">{person.name || person.email || "Team member"}</span>{" "}
                <span className="text-mut">· {personKindLabel(person.kind)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
