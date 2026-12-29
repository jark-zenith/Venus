import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useRouter } from "@/app/router";
import { AppShell, type ShellNavSection } from "@/components/layout/AppShell";
import {
  Alert,
  Button,
  ButtonLink,
  IconArrowLeft,
  IconBell,
  IconBriefcase,
  IconCard,
  IconChart,
  IconFile,
  IconFolder,
  IconGrid,
  IconHome,
  IconLayers,
  IconList,
  IconLogout,
  IconMessage,
  IconReceipt,
  IconSettings,
  IconShield,
  IconUser,
  Spinner,
} from "@/components/ui";
import {
  countUnreadNotifications,
  getMyAccountStatus,
  getMyTeamApplication,
  type AccountStatus,
  type TeamApplication,
} from "@/lib/api";
import { displayName, useAuth } from "@/lib/auth";
import { initials } from "@/lib/format";
import { WorkspaceContext, onNotificationsChanged, type Audience, type WorkspaceValue } from "./context";

const ICON = 18;

function navFor(audience: Audience, options: { unread: number; teamWork: boolean }): ShellNavSection[] {
  const overview: ShellNavSection = { items: [{ to: "/workspace", label: "Overview", icon: <IconHome size={ICON} /> }] };
  const account = (supportLabel: string, withProfile = true): ShellNavSection => ({
    title: "Account",
    items: [
      { to: "/workspace/notifications", label: "Notifications", icon: <IconBell size={ICON} />, badge: options.unread || undefined },
      { to: "/workspace/support", label: supportLabel, icon: <IconMessage size={ICON} /> },
      ...(withProfile ? [{ to: "/workspace/profile", label: "Profile", icon: <IconUser size={ICON} /> }] : []),
      { to: "/workspace/settings", label: "Settings", icon: <IconSettings size={ICON} /> },
    ],
  });
  const teamWork: ShellNavSection = {
    title: "Project work",
    items: [
      { to: "/workspace/assigned", label: "Assigned projects", icon: <IconFolder size={ICON} /> },
      { to: "/workspace/tasks", label: "My tasks", icon: <IconList size={ICON} /> },
    ],
  };
  const purchases: ShellNavSection = {
    title: "Purchases",
    items: [
      { to: "/workspace/orders", label: "My orders", icon: <IconLayers size={ICON} /> },
      { to: "/workspace/quotations", label: "Quotations", icon: <IconFile size={ICON} /> },
      { to: "/workspace/payments", label: "Payments", icon: <IconCard size={ICON} /> },
    ],
  };

  if (audience === "client") {
    return [
      overview,
      {
        title: "Orders and payments",
        items: [
          { to: "/workspace/orders", label: "My orders", icon: <IconLayers size={ICON} /> },
          { to: "/workspace/requests", label: "Service requests", icon: <IconList size={ICON} /> },
          { to: "/workspace/job-submit", label: "Post a job", icon: <IconBriefcase size={ICON} /> },
          { to: "/workspace/quotations", label: "Quotations", icon: <IconFile size={ICON} /> },
          { to: "/workspace/payments", label: "Payments", icon: <IconCard size={ICON} /> },
          { to: "/workspace/receipts", label: "Receipts", icon: <IconReceipt size={ICON} />, matchPrefix: "/workspace/receipt" },
          { to: "/workspace/projects", label: "Project progress", icon: <IconChart size={ICON} /> },
        ],
      },
      ...(options.teamWork ? [teamWork] : []),
      account("Support"),
    ];
  }
  if (audience === "freelancer") {
    return [
      overview,
      {
        title: "Freelance work",
        items: [
          { to: "/workspace/verification", label: "Verification", icon: <IconShield size={ICON} /> },
          { to: "/workspace/jobs", label: "Jobs", icon: <IconBriefcase size={ICON} /> },
          { to: "/workspace/proposals", label: "Proposals", icon: <IconFile size={ICON} /> },
          { to: "/workspace/contracts", label: "Contracts and payments", icon: <IconCard size={ICON} /> },
        ],
      },
      teamWork,
      account("Messages"),
      purchases,
    ];
  }
  if (audience === "team") {
    return [overview, ...(options.teamWork ? [teamWork] : []), account("Support"), purchases];
  }
  return [overview, account("Support", false)];
}

const AUDIENCE_LABEL: Record<Audience, string> = {
  client: "Client account",
  freelancer: "Freelancer account",
  team: "Venus team",
  setup: "Account setup needed",
};

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { user, profile, isStaff, signOut, error: authError } = useAuth();
  const { pathname } = useRouter();
  const accountType = profile?.account_type ?? null;

  const [teamApplication, setTeamApplication] = useState<TeamApplication | null>(null);
  const [teamState, setTeamState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [accountStatus, setAccountStatus] = useState<AccountStatus | null>(null);
  const [unread, setUnread] = useState(0);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (accountType || isStaff) {
      setTeamApplication(null);
      setTeamState("ready");
      return;
    }
    let active = true;
    setTeamState("loading");
    getMyTeamApplication().then(
      (application) => {
        if (!active) return;
        setTeamApplication(application);
        setTeamState("ready");
      },
      () => {
        if (active) setTeamState("error");
      },
    );
    return () => {
      active = false;
    };
  }, [accountType, isStaff, user?.id]);

  useEffect(() => {
    let active = true;
    getMyAccountStatus().then(
      (status) => active && setAccountStatus(status),
      () => active && setAccountStatus(null),
    );
    return () => {
      active = false;
    };
  }, [user?.id]);

  const refreshUnread = useCallback(() => {
    countUnreadNotifications().then(setUnread, () => setUnread(0));
  }, []);

  useEffect(() => refreshUnread(), [refreshUnread, pathname]);
  useEffect(() => onNotificationsChanged(refreshUnread), [refreshUnread]);

  // Staff membership takes precedence over a legacy client/freelancer profile: employees and owners always land in their own team workspace.
  const audience: Audience = isStaff ? "team" : accountType === "client" ? "client" : accountType === "freelancer" ? "freelancer" : teamApplication ? "team" : "setup";
  const teamWork = audience === "freelancer" || isStaff || (audience === "team" && teamApplication?.status === "approved");

  const value = useMemo<WorkspaceValue>(
    () => ({ audience, teamApplication, accountStatus, unread, refreshUnread }),
    [audience, teamApplication, accountStatus, unread, refreshUnread],
  );

  const name = displayName(profile, user);
  const sections = navFor(audience, { unread, teamWork });

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      window.location.assign("/");
    }
  };

  const sidebarTop = (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3">
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-full bg-acc-soft text-sm font-bold text-link"
      >
        {initials(profile?.first_name, profile?.last_name, (user?.email ?? "V").slice(0, 1).toUpperCase())}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-ink">{name}</p>
        <p className="truncate text-xs text-mut">{AUDIENCE_LABEL[audience]}</p>
      </div>
    </div>
  );

  const sidebarBottom = (
    <div className="grid gap-1">
      {isStaff ? (
        <Link to="/admin/analytics" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-mut hover:bg-card hover:text-ink">
          <IconGrid size={ICON} />
          Admin dashboards
        </Link>
      ) : null}
      <Link to="/services" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-mut hover:bg-card hover:text-ink">
        <IconLayers size={ICON} />
        Browse services
      </Link>
      <Link to="/" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-mut hover:bg-card hover:text-ink">
        <IconArrowLeft size={ICON} />
        Back to Venus
      </Link>
      <button
        type="button"
        onClick={handleSignOut}
        disabled={signingOut}
        className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-mut hover:bg-card hover:text-ink disabled:opacity-60"
      >
        <IconLogout size={ICON} />
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
    </div>
  );

  const topbar = (
    <>
      {audience === "client" ? (
        <ButtonLink to="/services" variant="ghost" size="sm" className="hidden sm:inline-flex">
          Browse services
        </ButtonLink>
      ) : null}
      <Link
        to="/workspace/notifications"
        className="relative grid size-10 place-items-center rounded-full text-ink hover:bg-card"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      >
        <IconBell size={20} />
        {unread ? (
          <span className="absolute right-0.5 top-0.5 grid min-w-4.5 place-items-center rounded-full bg-acc-strong px-1 text-[10px] font-bold leading-[18px] text-on-acc">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Link>
      <Link
        to="/workspace/profile"
        className="grid size-10 place-items-center rounded-full bg-acc-soft text-sm font-bold text-link"
        aria-label="Your profile"
      >
        {initials(profile?.first_name, profile?.last_name, (user?.email ?? "V").slice(0, 1).toUpperCase())}
      </Link>
    </>
  );

  let content: ReactNode = children;
  if (!accountType && teamState === "loading") {
    content = (
      <div className="grid min-h-[40vh] place-items-center">
        <Spinner label="Loading your workspace" />
      </div>
    );
  }

  return (
    <WorkspaceContext.Provider value={value}>
      <AppShell label="Workspace navigation" className="venus-dashboard-background" sections={sections} sidebarTop={sidebarTop} sidebarBottom={sidebarBottom} topbar={topbar}>
        <div className="grid gap-4">
          {authError ? (
            <Alert tone="warning" title="Some account details could not be loaded">
              {authError}
            </Alert>
          ) : null}
          {teamState === "error" ? (
            <Alert
              tone="warning"
              title="We could not check your Venus team application"
              action={
                <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
                  Reload
                </Button>
              }
            >
              Reload the page to try again. If this continues, contact Venus support.
            </Alert>
          ) : null}
          {accountStatus?.is_suspended ? (
            <Alert tone="danger" title="This account is suspended">
              You can still view your records, but new orders and changes are paused. Contact Venus support for help.
            </Alert>
          ) : null}
          <div>{content}</div>
        </div>
      </AppShell>
    </WorkspaceContext.Provider>
  );
}
