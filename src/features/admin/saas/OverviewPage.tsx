import type { ReactNode } from "react";
import { Link } from "@/app/router";
import { Badge, Card, CardContent, CardHeader, CardTitle, IconExternal, PageHeader, Skeleton } from "@/components/ui";
import { legacyConsoleUrl, overviewCounts } from "@/lib/admin-api";
import { displayName, useAuth, type Permission } from "@/lib/auth";
import { formatNumber, nairobiToday } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { LEGACY_MODULES } from "../nav";
import { permissionLabel } from "../shared/labels";

interface Tile {
  key: string;
  label: string;
  hint: string;
  to: string;
  anyOf: Permission[];
  load: () => Promise<number>;
  /** A non-zero value needs someone's attention. */
  attention?: boolean;
}

const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;

const TILES: Tile[] = [
  { key: "requests", label: "New service requests", hint: "Waiting for a first response", to: "/admin/saas/clients", anyOf: ["operations.manage"], load: overviewCounts.newRequests, attention: true },
  {
    key: "orders",
    label: "Orders in the last 7 days",
    hint: "Storefront orders submitted",
    to: "/admin/saas/commerce",
    anyOf: ["operations.manage", "finance.view"],
    load: () => overviewCounts.ordersSince(new Date(Date.now() - SEVEN_DAYS)),
  },
  { key: "review", label: "Payments under review", hint: "Amount or currency did not match", to: "/admin/saas/commerce", anyOf: ["finance.view"], load: overviewCounts.milestonesInReview, attention: true },
  { key: "awaiting", label: "Milestones awaiting payment", hint: "Due, link issued, in progress or failed", to: "/admin/saas/commerce", anyOf: ["finance.view"], load: overviewCounts.milestonesAwaitingPayment },
  { key: "projects", label: "Open projects", hint: "Planning or active", to: "/admin/saas/projects", anyOf: ["projects.manage"], load: overviewCounts.activeProjects },
  { key: "overdue", label: "Overdue tasks", hint: "Past their due date and not done", to: "/admin/pm/tasks", anyOf: ["projects.manage"], load: () => overviewCounts.overdueTasks(nairobiToday()), attention: true },
  { key: "services", label: "Services on sale", hint: "Active in the public catalogue", to: "/admin/saas/catalogue", anyOf: ["catalogue.manage"], load: overviewCounts.activeServices },
  {
    key: "movie",
    label: "Movie Shop deliveries waiting",
    hint: "Live paid orders not yet delivered",
    to: "/admin/saas/commerce",
    anyOf: ["finance.view", "operations.manage"],
    load: overviewCounts.movieDeliveriesWaiting,
    attention: true,
  },
];

export default function OverviewPage() {
  const { access, can, profile, user } = useAuth();
  const tiles = TILES.filter((tile) => tile.anyOf.some((permission) => can(permission)));

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="SaaS workspace"
        title={`Welcome, ${displayName(profile, user)}`}
        description={
          access.isOwner
            ? "You are a Venus owner, so every workspace is open to you. Counts below are live."
            : "This overview shows the areas your permissions cover. The database checks each permission again on every read and change."
        }
      />

      {tiles.length > 0 ? (
        <section aria-label="Work waiting" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {tiles.map((tile) => (
            <CountTile key={tile.key} tile={tile} />
          ))}
        </section>
      ) : null}

      {!access.isOwner ? <YourAccess permissions={access.permissions} /> : null}

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Workspaces</CardTitle>
            <p className="mt-1 text-sm text-mut">Each dashboard covers one area of the business.</p>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <WorkspaceLink to="/admin/analytics" title="Business analytics" text="Revenue, request pipeline, reports and the user directory." available={can("analytics.view") || can("finance.view") || can("operations.manage") || can("users.view")} />
          <WorkspaceLink to="/admin/saas/clients" title="Client work and commerce" text="Service requests, orders, milestones, refunds and the catalogue." available={can("operations.manage") || can("finance.view") || can("catalogue.manage")} />
          <WorkspaceLink to="/admin/saas/meetings" title="Virtual meetings" text="Host Meeting rooms, live attendees, payments, and ending or moderating meetings." available={can("meetings.manage")} />
          <WorkspaceLink to="/admin/pm" title="Project management" text="Projects, tasks, team assignments, calendar and reports." available={can("projects.manage")} />
        </CardContent>
      </Card>

      {access.isOwner ? <LegacyConsole /> : null}
    </div>
  );
}

function CountTile({ tile }: { tile: Tile }) {
  const state = useAsync(tile.load, [tile.key]);
  const value = state.data;
  const flagged = tile.attention && (value ?? 0) > 0;
  return (
    <Link to={tile.to} className={cn("block rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-acc/50 hover:bg-card", flagged && "border-wn/60")}>
      <p className="text-sm text-mut">{tile.label}</p>
      {state.error ? (
        <p className="mt-1.5 text-sm text-er">Could not load this count</p>
      ) : value === undefined ? (
        <Skeleton className="mt-2 h-7 w-16" />
      ) : (
        <p className="mt-1.5 flex items-center gap-2 text-[26px] font-semibold leading-tight tracking-tight text-ink">
          {formatNumber(value)}
          {flagged ? <Badge tone="warning">Needs attention</Badge> : null}
        </p>
      )}
      <p className="mt-1 text-xs text-mut">{tile.hint}</p>
    </Link>
  );
}

function YourAccess({ permissions }: { permissions: Permission[] }) {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Your access</CardTitle>
          <p className="mt-1 text-sm text-mut">Granted by a Venus owner. Ask an owner if your role needs more.</p>
        </div>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {permissions.length === 0 ? <p className="text-sm text-mut">No permissions yet.</p> : permissions.map((permission) => <Badge key={permission} tone="accent">{permissionLabel(permission)}</Badge>)}
      </CardContent>
    </Card>
  );
}

function WorkspaceLink({ to, title, text, available }: { to: string; title: string; text: string; available: boolean }): ReactNode {
  if (!available) {
    return (
      <div className="rounded-xl border border-dashed border-line p-4">
        <p className="font-semibold text-mut">{title}</p>
        <p className="mt-1 text-sm text-mut">{text}</p>
        <p className="mt-2 text-xs text-mut">Not included in your access.</p>
      </div>
    );
  }
  return (
    <Link to={to} className="rounded-xl border border-line p-4 transition-colors hover:border-acc/50 hover:bg-card">
      <p className="font-semibold text-ink">{title}</p>
      <p className="mt-1 text-sm text-mut">{text}</p>
    </Link>
  );
}

function LegacyConsole() {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Operations console</CardTitle>
          <p className="mt-1 text-sm text-mut">
            The established owner console remains the place to build quotations, review verifications and applications, and manage Movie Shop titles and rights.
          </p>
        </div>
        <a href={legacyConsoleUrl()} className="inline-flex items-center gap-1.5 text-sm font-semibold text-link underline-offset-4 hover:underline">
          Open the console
          <IconExternal size={15} />
        </a>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {LEGACY_MODULES.map((module) => (
            <li key={module.section}>
              <a href={legacyConsoleUrl(module.section)} className="block rounded-xl border border-line px-4 py-3 transition-colors hover:border-acc/50 hover:bg-card">
                <span className="block text-sm font-semibold text-ink">{module.label}</span>
                <span className="block text-xs text-mut">{module.description}</span>
              </a>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
