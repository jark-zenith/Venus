import type { MemberRole, RequestStatus, TaskPriority } from "@/lib/admin-api";
import type { Permission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/auth";

/** Staff-facing names for service request states (customers see friendlier wording). */
export const requestStatusAdminLabels: Record<RequestStatus, string> = {
  new: "New",
  contacted: "Contacted",
  quoted: "Quoted",
  won: "Won (approved)",
  lost: "Lost (closed)",
};

export const REQUEST_STATUS_ORDER: RequestStatus[] = ["new", "contacted", "quoted", "won", "lost"];

export const priorityLabels: Record<TaskPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export const PRIORITY_ORDER: TaskPriority[] = ["urgent", "high", "medium", "low"];

export const memberRoleLabels: Record<MemberRole, string> = {
  lead: "Lead",
  member: "Member",
  reviewer: "Reviewer",
};

export const accountTypeLabels: Record<string, string> = {
  client: "Client",
  freelancer: "Freelancer",
};

export const sourceLabels: Record<string, string> = {
  service_quote: "Service quotation",
  movie_shop: "Movie Shop",
};

export function permissionLabel(permission: Permission | string): string {
  return PERMISSIONS.find((item) => item.key === permission)?.label ?? permission;
}

export function personKindLabel(kind: "owner" | "staff" | "freelancer"): string {
  return kind === "owner" ? "Owner" : kind === "staff" ? "Staff" : "Verified freelancer";
}
