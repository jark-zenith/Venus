import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

const tones: Record<BadgeTone, string> = {
  neutral: "border-line bg-card text-mut",
  accent: "border-transparent bg-acc-soft text-link",
  success: "border-transparent bg-ok-soft text-ok",
  warning: "border-transparent bg-wn-soft text-wn",
  danger: "border-transparent bg-er-soft text-er",
};

export function Badge({ tone = "neutral", className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold", tones[tone], className)}
      {...props}
    />
  );
}

const statusTones: Record<string, BadgeTone> = {
  // requests
  new: "accent",
  contacted: "accent",
  quoted: "warning",
  won: "success",
  lost: "neutral",
  // quotations and projects
  awaiting_deposit: "warning",
  in_progress: "accent",
  completed: "success",
  handed_over: "success",
  planning: "neutral",
  active: "accent",
  on_hold: "warning",
  // installments and payments
  locked: "neutral",
  due: "warning",
  link_issued: "warning",
  pending: "warning",
  awaiting_confirmation: "warning",
  paid: "success",
  failed: "danger",
  abandoned: "neutral",
  review_required: "danger",
  cancelled: "neutral",
  submitted: "accent",
  // tasks
  todo: "neutral",
  review: "warning",
  done: "success",
  blocked: "danger",
  // fulfilment
  blocked_pending_rights: "neutral",
  awaiting_delivery: "warning",
  sent: "success",
};

/** Badge whose colour follows a known status value. */
export function StatusBadge({ status, label, className }: { status: string; label: string; className?: string }) {
  return (
    <Badge tone={statusTones[status] ?? "neutral"} className={className}>
      {label}
    </Badge>
  );
}
