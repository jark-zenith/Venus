import { createContext, useContext } from "react";
import type { AccountStatus, TeamApplication } from "@/lib/api";

/**
 * Who the workspace is arranged for. Navigation only: every query is still
 * limited by RLS policies and security-definer RPCs in the database.
 */
export type Audience = "client" | "freelancer" | "team" | "setup";

export interface WorkspaceValue {
  audience: Audience;
  teamApplication: TeamApplication | null;
  accountStatus: AccountStatus | null;
  unread: number;
  refreshUnread: () => void;
}

export const WorkspaceContext = createContext<WorkspaceValue | null>(null);

export function useWorkspace(): WorkspaceValue {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside WorkspaceLayout.");
  return value;
}

const NOTIFICATIONS_EVENT = "venus:notifications-changed";

/** Tell the workspace shell to recount unread notifications. */
export function announceNotificationsChanged(): void {
  window.dispatchEvent(new Event(NOTIFICATIONS_EVENT));
}

export function onNotificationsChanged(listener: () => void): () => void {
  window.addEventListener(NOTIFICATIONS_EVENT, listener);
  return () => window.removeEventListener(NOTIFICATIONS_EVENT, listener);
}
