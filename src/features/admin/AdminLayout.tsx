import type { ReactNode } from "react";
import { AppShell, type ShellNavSection } from "@/components/layout/AppShell";
import { Logo } from "@/components/layout/Logo";
import { Alert, Button, ButtonLink, Card, IconExternal, IconLogout, IconShield } from "@/components/ui";
import { Link, useRouter } from "@/app/router";
import { displayName, useAuth } from "@/lib/auth";
import { legacyConsoleUrl } from "@/lib/admin-api";
import { cn } from "@/lib/utils";
import { DASHBOARDS, dashboardForPath, dashboardHome, visibleItems, type AccessContext } from "./nav";

function NoStaffAccess() {
  const { user, profile, error, refresh, signOut } = useAuth();
  return (
    <div className="grid min-h-screen place-items-center bg-bg px-4 py-10">
      <Card className="w-full max-w-lg p-6 sm:p-8">
        <Logo />
        <div className="mt-6 grid size-12 place-items-center rounded-full bg-card text-mut">
          <IconShield size={22} />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink">Staff access required</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-mut">
          The Venus dashboards are for Venus owners and staff who have been granted access. You are signed in as{" "}
          <span className="font-semibold text-ink">{user?.email ?? displayName(profile, user)}</span>. If your role needs access, ask a Venus
          owner to grant it.
        </p>
        {error ? (
          <Alert tone="warning" className="mt-4" title="We could not confirm your access">
            {error}
          </Alert>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <ButtonLink to="/workspace">Go to my workspace</ButtonLink>
          {error ? (
            <Button variant="secondary" onClick={() => void refresh()}>
              Try again
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </Card>
    </div>
  );
}

function DashboardSwitcher({ access }: { access: AccessContext }) {
  const { pathname } = useRouter();
  const current = dashboardForPath(pathname);
  const options = DASHBOARDS.map((dashboard) => ({ dashboard, home: dashboardHome(dashboard, access) })).filter((option) => option.home);
  return (
    <nav aria-label="Dashboards">
      <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-mut">Dashboards</p>
      <ul className="grid min-w-0 grid-cols-1 gap-1 rounded-2xl border border-line bg-card p-1">
        {options.map(({ dashboard, home }) => {
          const active = dashboard.key === current;
          return (
            <li key={dashboard.key} className="min-w-0">
              <Link
                to={home as string}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "flex min-w-0 items-start gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors",
                  active ? "bg-surface text-ink shadow-[0_1px_2px_rgba(20,20,20,0.08)]" : "text-mut hover:bg-surface hover:text-ink",
                )}
              >
                <span className={cn("mt-0.5 shrink-0", active ? "text-link" : "")}>{dashboard.icon}</span>
                <span className="min-w-0">
                  <span className="block font-semibold">{dashboard.label}</span>
                  <span className="block text-xs leading-snug text-mut">{dashboard.description}</span>
                </span>
              </Link>
            </li>
          );
        })}
        {access.isOwner ? (
          <li className="min-w-0">
            <a
              href={legacyConsoleUrl()}
              className="flex min-w-0 items-start gap-2.5 rounded-xl px-3 py-2 text-sm text-mut transition-colors hover:bg-surface hover:text-ink"
            >
              <span className="mt-0.5 shrink-0">
                <IconExternal size={18} />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold">Operations console</span>
                <span className="block text-xs leading-snug text-mut">Quotes, verifications, Movie Shop</span>
              </span>
            </a>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}

/**
 * Shell for the three admin dashboards. Navigation is filtered by the
 * signed-in person's staff access; that is a convenience only, because every
 * query and action is authorised again by the database.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const { access, can, isStaff, user, profile, signOut } = useAuth();
  const { pathname } = useRouter();

  if (!isStaff) return <NoStaffAccess />;

  const context: AccessContext = { isOwner: access.isOwner, can };
  const current = DASHBOARDS.find((dashboard) => dashboard.key === dashboardForPath(pathname)) ?? DASHBOARDS[0];
  const items = visibleItems(current, context);
  const sections: ShellNavSection[] = items.length
    ? [
        {
          title: current.label,
          items: items.map((item) => ({ to: item.to, label: item.label, icon: item.icon, matchPrefix: item.matchPrefix })),
        },
      ]
    : [];

  const name = displayName(profile, user);

  return (
    <AppShell
      label={`${current.label} navigation`}
      className="venus-dashboard-background"
      sections={sections}
      sidebarTop={<DashboardSwitcher access={context} />}
      sidebarBottom={
        <div className="grid gap-2">
          <div className="min-w-0 px-2">
            <p className="truncate text-sm font-semibold text-ink">{name}</p>
            <p className="truncate text-xs text-mut">{access.isOwner ? "Owner" : `Staff · ${access.permissions.length} permission${access.permissions.length === 1 ? "" : "s"}`}</p>
          </div>
          <div className="flex flex-wrap gap-1">
            <ButtonLink to="/workspace" variant="ghost" size="sm">
              My workspace
            </ButtonLink>
            <Button variant="ghost" size="sm" onClick={() => void signOut()}>
              <IconLogout size={16} />
              Sign out
            </Button>
          </div>
        </div>
      }
      topbar={
        <>
          <p className="mr-auto hidden min-w-0 truncate text-sm font-semibold text-ink lg:block">{current.label}</p>
          {access.isOwner ? (
            <a href={legacyConsoleUrl()} className="hidden items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold text-link hover:bg-card sm:inline-flex">
              Operations console
              <IconExternal size={15} />
            </a>
          ) : null}
        </>
      }
    >
      {children}
    </AppShell>
  );
}
