import type { ReactNode } from "react";
import { FeatureUnavailableError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { IconAlert, IconCheck, IconInfo } from "./icons";

export type AlertTone = "info" | "success" | "warning" | "danger";

const alertTones: Record<AlertTone, string> = {
  info: "border-acc/25 bg-acc-soft text-ink",
  success: "border-ok/25 bg-ok-soft text-ink",
  warning: "border-wn/30 bg-wn-soft text-ink",
  danger: "border-er/30 bg-er-soft text-ink",
};

const alertIcons: Record<AlertTone, ReactNode> = {
  info: <IconInfo className="text-link" />,
  success: <IconCheck className="text-ok" />,
  warning: <IconAlert className="text-wn" />,
  danger: <IconAlert className="text-er" />,
};

export function Alert({
  tone = "info",
  title,
  children,
  className,
  action,
}: {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex gap-3 rounded-xl border p-4 text-sm leading-relaxed", alertTones[tone], className)}
    >
      <span className="mt-0.5 shrink-0">{alertIcons[tone]}</span>
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn(title ? "mt-1 text-mut" : "")}>{children}</div> : null}
        {action ? <div className="mt-3">{action}</div> : null}
      </div>
    </div>
  );
}

export function Spinner({ className, label = "Loading" }: { className?: string; label?: string }) {
  return (
    <span role="status" className={cn("inline-flex items-center gap-2 text-sm text-mut", className)}>
      <span className="size-4 animate-spin rounded-full border-2 border-line border-t-acc" aria-hidden="true" />
      <span>{label}…</span>
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-card", className)} aria-hidden="true" />;
}

export function LoadingBlock({ label = "Loading", rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div className="grid gap-3" aria-busy="true">
      <Spinner label={label} />
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-16 w-full" />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
  icon,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center rounded-2xl border border-dashed border-line px-6 py-12 text-center", className)}>
      {icon ? <div className="mb-3 grid size-12 place-items-center rounded-full bg-card text-mut">{icon}</div> : null}
      <p className="text-base font-semibold text-ink">{title}</p>
      {children ? <div className="mt-1.5 max-w-md text-sm leading-relaxed text-mut">{children}</div> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/** Error panel; migrations-not-applied errors read as a pending update, not a failure. */
export function ErrorState({ error, onRetry, className }: { error: Error; onRetry?: () => void; className?: string }) {
  const pending = error instanceof FeatureUnavailableError;
  return (
    <Alert
      tone={pending ? "info" : "danger"}
      title={pending ? "Coming soon" : "Something went wrong"}
      className={className}
      action={
        onRetry && !pending ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        ) : undefined
      }
    >
      {error.message}
    </Alert>
  );
}
