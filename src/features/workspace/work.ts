import type { BadgeTone } from "@/components/ui";
import { nairobiToday } from "@/lib/format";

/** Badge colours for project, task, proposal and contract states used in the workspace. */
export const PROJECT_TONES: Record<string, BadgeTone> = {
  planning: "neutral",
  active: "accent",
  on_hold: "warning",
  completed: "success",
  cancelled: "neutral",
};

export const TASK_TONES: Record<string, BadgeTone> = {
  todo: "neutral",
  in_progress: "accent",
  review: "warning",
  done: "success",
  blocked: "danger",
};

export const PRIORITY_LABELS: Record<string, string> = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };
export const PRIORITY_TONES: Record<string, BadgeTone> = { low: "neutral", medium: "neutral", high: "warning", urgent: "danger" };

export const MEMBER_ROLE_LABELS: Record<string, string> = { lead: "Project lead", member: "Team member", reviewer: "Reviewer" };

/** True when a calendar date (YYYY-MM-DD) is before today in Nairobi and the work is still open. */
export function isOverdue(dueDate: string | null | undefined, open: boolean, today: string = nairobiToday()): boolean {
  return Boolean(open && dueDate && dueDate.slice(0, 10) < today);
}

export function tone(map: Record<string, BadgeTone>, value: string | null | undefined): BadgeTone {
  return (value && map[value]) || "neutral";
}
