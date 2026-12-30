import type { ReactNode } from "react";
import {
  IconBriefcase,
  IconCalendar,
  IconCard,
  IconChart,
  IconDownload,
  IconFolder,
  IconGrid,
  IconLayers,
  IconList,
  IconPlug,
  IconSettings,
  IconShield,
  IconUsers,
  IconVideo,
} from "@/components/ui";
import type { Permission } from "@/lib/auth";

export type DashboardKey = "analytics" | "saas" | "pm";

export interface AccessContext {
  isOwner: boolean;
  can: (permission: Permission) => boolean;
}

export interface AdminNavItem {
  to: string;
  label: string;
  icon: ReactNode;
  matchPrefix?: string;
  visible: (access: AccessContext) => boolean;
}

export interface DashboardDefinition {
  key: DashboardKey;
  label: string;
  description: string;
  icon: ReactNode;
  items: AdminNavItem[];
}

const any =
  (...permissions: Permission[]) =>
  (access: AccessContext) =>
    permissions.some((permission) => access.can(permission));
const ownersOnly = (access: AccessContext) => access.isOwner;
const everyone = () => true;

export const DASHBOARDS: DashboardDefinition[] = [
  {
    key: "analytics",
    label: "Business analytics",
    description: "Revenue, requests, reports and users",
    icon: <IconChart size={18} />,
    items: [
      { to: "/admin/analytics", label: "Dashboard", icon: <IconChart size={18} />, visible: any("analytics.view") },
      { to: "/admin/analytics/insights", label: "Analytics", icon: <IconLayers size={18} />, visible: any("analytics.view") },
      { to: "/admin/analytics/reports", label: "Reports", icon: <IconDownload size={18} />, visible: any("finance.view", "operations.manage", "projects.manage") },
      { to: "/admin/analytics/finance", label: "Wallet & receipts", icon: <IconCard size={18} />, visible: any("finance.view") },
      { to: "/admin/analytics/users", label: "Users", icon: <IconUsers size={18} />, visible: any("users.view") },
      { to: "/admin/analytics/integrations", label: "Integrations", icon: <IconPlug size={18} />, visible: ownersOnly },
    ],
  },
  {
    key: "saas",
    label: "SaaS workspace",
    description: "Client work, commerce, meetings, catalogue and team",
    icon: <IconGrid size={18} />,
    items: [
      { to: "/admin/saas", label: "Overview", icon: <IconGrid size={18} />, visible: everyone },
      { to: "/admin/saas/gemma", label: "Gemma", icon: <IconGrid size={18} />, visible: ownersOnly },
      { to: "/admin/saas/contracts", label: "Contracts", icon: <IconBriefcase size={18} />, visible: any("operations.manage") },
      { to: "/admin/saas/jobs", label: "Jobs", icon: <IconList size={18} />, visible: any("operations.manage") },
      { to: "/admin/saas/freelancers", label: "Freelancers", icon: <IconUsers size={18} />, visible: any("users.view", "operations.manage") },
      { to: "/admin/saas/clients", label: "Clients", icon: <IconUsers size={18} />, visible: any("users.view", "operations.manage") },
      { to: "/admin/saas/messages", label: "Messages", icon: <IconBriefcase size={18} />, visible: any("operations.manage") },
      { to: "/admin/saas/team-applications", label: "Team applications", icon: <IconUsers size={18} />, visible: ownersOnly },
      { to: "/admin/saas/verifications", label: "Verifications", icon: <IconShield size={18} />, visible: any("operations.manage") },
      { to: "/admin/saas/careers", label: "Career applications", icon: <IconBriefcase size={18} />, visible: any("operations.manage") },
      { to: "/admin/saas/notifications", label: "Notifications", icon: <IconGrid size={18} />, visible: any("operations.manage") },
      { to: "/admin/saas/profile", label: "Profile", icon: <IconUsers size={18} />, visible: ownersOnly },
      { to: "/admin/saas/sales", label: "Sales", icon: <IconChart size={18} />, visible: any("finance.view") },
      { to: "/admin/saas/movie-shop", label: "Movie Shop", icon: <IconCard size={18} />, visible: ownersOnly },
      { to: "/admin/saas/movie-orders", label: "Movie orders", icon: <IconCard size={18} />, visible: any("finance.view", "operations.manage") },
      { to: "/admin/saas/quote-requests", label: "Quote requests", icon: <IconBriefcase size={18} />, visible: any("operations.manage") },
      { to: "/admin/saas/quote-payments", label: "Quote payments", icon: <IconCard size={18} />, visible: any("finance.view") },
      { to: "/admin/saas/catalogue", label: "Service catalogue", icon: <IconList size={18} />, visible: any("catalogue.manage") },
      { to: "/admin/saas/products", label: "Shop products", icon: <IconCard size={18} />, visible: ownersOnly },
      { to: "/admin/saas/showcase", label: "Homepage showcase", icon: <IconLayers size={18} />, visible: ownersOnly },
      { to: "/admin/saas/meetings", label: "Virtual meetings", icon: <IconVideo size={18} />, visible: any("meetings.manage") },
      { to: "/admin/saas/projects", label: "Projects", icon: <IconFolder size={18} />, visible: any("projects.manage") },
      { to: "/admin/saas/team", label: "Team and access", icon: <IconShield size={18} />, visible: ownersOnly },
      { to: "/admin/saas/settings", label: "Settings", icon: <IconSettings size={18} />, visible: ownersOnly },
    ],
  },
  {
    key: "pm",
    label: "Project management",
    description: "Projects, tasks, team and calendar",
    icon: <IconFolder size={18} />,
    items: [
      { to: "/admin/pm", label: "Projects", icon: <IconFolder size={18} />, matchPrefix: "/admin/pm/project", visible: any("projects.manage") },
      { to: "/admin/pm/tasks", label: "Tasks", icon: <IconList size={18} />, visible: any("projects.manage") },
      { to: "/admin/pm/team", label: "Team", icon: <IconUsers size={18} />, visible: any("projects.manage") },
      { to: "/admin/pm/calendar", label: "Calendar", icon: <IconCalendar size={18} />, visible: any("projects.manage") },
      { to: "/admin/pm/reports", label: "Reports", icon: <IconDownload size={18} />, visible: any("projects.manage") },
    ],
  },
];

export function dashboardForPath(pathname: string): DashboardKey {
  if (pathname.startsWith("/admin/pm")) return "pm";
  if (pathname.startsWith("/admin/saas")) return "saas";
  return "analytics";
}

export function visibleItems(dashboard: DashboardDefinition, access: AccessContext): AdminNavItem[] {
  return dashboard.items.filter((item) => item.visible(access));
}

/** First page of a dashboard the person can open, or null if none. */
export function dashboardHome(dashboard: DashboardDefinition, access: AccessContext): string | null {
  return visibleItems(dashboard, access)[0]?.to ?? null;
}
