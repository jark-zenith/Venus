import type { ReactNode } from "react";
import { Link } from "@/app/router";
import { Alert, Button, ButtonLink, EmptyState, IconRefresh, IconShield } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { useWorkspace, type Audience } from "./context";

const AUDIENCE_COPY: Record<Audience, string> = {
  client: "client accounts",
  freelancer: "freelancer accounts",
  team: "Venus team accounts",
  setup: "accounts that have finished setup",
};

/** Shows a section only to the audiences it is built for (navigation aid, not access control). */
export function AudienceGate({
  allow,
  allowStaff = false,
  children,
}: {
  allow: Audience[];
  allowStaff?: boolean;
  children: ReactNode;
}) {
  const { audience } = useWorkspace();
  const { isStaff } = useAuth();
  if (allow.includes(audience) || (allowStaff && isStaff)) return <>{children}</>;
  const audiences = allow.map((item) => AUDIENCE_COPY[item]).join(" and ");
  return (
    <EmptyState
      icon={<IconShield size={22} />}
      title="This section is not part of your workspace"
      action={<ButtonLink to="/workspace">Go to your overview</ButtonLink>}
    >
      It is available to {audiences}.
      {audience === "setup" ? " Finish setting up your account to see the tools for your account type." : null}
    </EmptyState>
  );
}

/** Headline figure tile: label, value and an optional supporting line or link. */
export function StatTile({
  label,
  value,
  hint,
  to,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  to?: string;
  className?: string;
}) {
  const body = (
    <>
      <p className="text-sm text-mut">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tracking-tight text-ink">{value}</p>
      {hint ? <p className="mt-1 text-xs text-mut">{hint}</p> : null}
    </>
  );
  const classes = cn("block rounded-2xl border border-line bg-surface p-4 sm:p-5", className);
  if (to) {
    return (
      <Link to={to} className={cn(classes, "transition-colors hover:border-acc/50 hover:bg-card")}>
        {body}
      </Link>
    );
  }
  return <div className={classes}>{body}</div>;
}

export function RefreshButton({ onClick, loading }: { onClick: () => void; loading?: boolean }) {
  return (
    <Button variant="secondary" size="sm" onClick={onClick} loading={loading} aria-label="Refresh">
      {loading ? null : <IconRefresh size={16} />}
      Refresh
    </Button>
  );
}

/** Plain statement of how freelancers are paid (no escrow or automatic payouts exist). */
export function PayoutNotice({ className }: { className?: string }) {
  return (
    <Alert tone="info" title="How freelancer payments work" className={className}>
      Venus pays freelancers directly for work it has agreed with them, using the terms set out for each engagement.
      Venus Work does not hold client funds in escrow and does not make automatic payouts. For a payment question,{" "}
      <Link to="/workspace/support" className="font-semibold text-link underline-offset-4 hover:underline">
        message Venus support
      </Link>
      .
    </Alert>
  );
}

/** Shown when a list comes from the pre-migration fallback with fewer details. */
export function LimitedDataNotice({ children }: { children: ReactNode }) {
  return (
    <Alert tone="info" title="More detail is on the way">
      {children}
    </Alert>
  );
}
