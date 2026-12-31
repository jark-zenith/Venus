import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/** Route path -> lazily loaded page component (keeps each area in its own chunk). */
export const pages: Record<string, LazyExoticComponent<ComponentType>> = {
  // Storefront
  "/": lazy(() => import("@/features/storefront/HomePage")),
  "/services": lazy(() => import("@/features/storefront/ServicesPage")),
  "/services/detail": lazy(() => import("@/features/storefront/ServiceDetailPage")),
  "/services/compare": lazy(() => import("@/features/storefront/ComparePage")),
  "/shop": lazy(() => import("@/features/storefront/ShopPage")),
  "/cart": lazy(() => import("@/features/storefront/CartPage")),
  "/checkout": lazy(() => import("@/features/storefront/CheckoutPage")),
  "/checkout/confirmation": lazy(() => import("@/features/storefront/ConfirmationPage")),

  // Venus City launch countdown (public, no backend dependency yet)
  "/venus-city": lazy(() => import("@/features/storefront/VenusCityCountdownPage")),
  // The city itself (earth-3000/): approved testers only, checked by its own database
  "/venus-city/world": lazy(() => import("@/features/storefront/VenusCityWorldPage")),

  // Host a meeting: Nairobi intro, Venus Tower, meeting room
  "/host-meeting": lazy(() => import("@/features/hostmeeting/pages/HostMeetingPage")),
  "/host-meeting/new": lazy(() => import("@/features/hostmeeting/pages/CreateMeetingPage")),
  "/host-meeting/join": lazy(() => import("@/features/hostmeeting/pages/JoinPage")),
  "/host-meeting/meeting": lazy(() => import("@/features/hostmeeting/pages/MeetingPage")),

  // Authentication
  "/login": lazy(() => import("@/features/auth/LoginPage")),
  "/signup": lazy(() => import("@/features/auth/SignupPage")),
  "/account/setup": lazy(() => import("@/features/auth/AccountSetupPage")),

  // Customer and freelancer workspace
  "/workspace": lazy(() => import("@/features/workspace/OverviewPage")),
  "/workspace/orders": lazy(() => import("@/features/workspace/OrdersPage")),
  "/admin/saas/showcase": lazy(() => import("@/features/admin/saas/ShowcasePage")),
  "/workspace/job-submit": lazy(() => import("@/features/workspace/JobSubmitPage")),
  "/workspace/requests": lazy(() => import("@/features/workspace/RequestsPage")),
  "/workspace/quotations": lazy(() => import("@/features/workspace/QuotationsPage")),
  "/workspace/payments": lazy(() => import("@/features/workspace/PaymentsPage")),
  "/workspace/receipts": lazy(() => import("@/features/workspace/ReceiptsPage")),
  "/workspace/receipt": lazy(() => import("@/features/workspace/ReceiptPage")),
  "/workspace/projects": lazy(() => import("@/features/workspace/ProjectsPage")),
  "/workspace/notifications": lazy(() => import("@/features/workspace/NotificationsPage")),
  "/workspace/support": lazy(() => import("@/features/workspace/SupportPage")),
  "/workspace/profile": lazy(() => import("@/features/workspace/ProfilePage")),
  "/workspace/settings": lazy(() => import("@/features/workspace/SettingsPage")),
  "/workspace/verification": lazy(() => import("@/features/workspace/VerificationPage")),
  "/workspace/jobs": lazy(() => import("@/features/workspace/JobsPage")),
  "/workspace/proposals": lazy(() => import("@/features/workspace/ProposalsPage")),
  "/workspace/contracts": lazy(() => import("@/features/workspace/ContractsPage")),
  "/workspace/assigned": lazy(() => import("@/features/workspace/AssignedProjectsPage")),
  "/workspace/tasks": lazy(() => import("@/features/workspace/TasksPage")),

  // Business analytics dashboard
  "/admin/analytics": lazy(() => import("@/features/admin/analytics/DashboardPage")),
  "/admin/analytics/insights": lazy(() => import("@/features/admin/analytics/InsightsPage")),
  "/admin/analytics/reports": lazy(() => import("@/features/admin/analytics/ReportsPage")),
  "/admin/analytics/finance": lazy(() => import("@/features/admin/analytics/FinancePage")),
  "/admin/analytics/users": lazy(() => import("@/features/admin/analytics/UsersPage")),
  "/admin/analytics/integrations": lazy(() => import("@/features/admin/analytics/IntegrationsPage")),

  // SaaS workspace dashboard
  "/admin/saas": lazy(() => import("@/features/admin/saas/OverviewPage")),
  "/admin/saas/gemma": lazy(() => import("@/features/admin/GemmaPage")),
  "/admin/saas/projects": lazy(() => import("@/features/admin/saas/ProjectsPage")),
  "/admin/saas/team": lazy(() => import("@/features/admin/saas/TeamPage")),
  "/admin/saas/settings": lazy(() => import("@/features/admin/saas/SettingsPage")),
  "/admin/saas/catalogue": lazy(() => import("@/features/admin/saas/CataloguePage")),
  "/admin/saas/products": lazy(() => import("@/features/admin/saas/ProductsPage")),
  "/admin/saas/commerce": lazy(() => import("@/features/admin/saas/CommercePage")),
  "/admin/saas/meetings": lazy(() => import("@/features/admin/saas/MeetingsPage")),

  // Venus Operations modules (dedicated React routes)
  "/admin/saas/contracts": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/jobs": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/freelancers": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/clients": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/movie-shop": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/movie-requests": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/messages": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/verifications": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/careers": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/notifications": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/profile": lazy(() => import("@/features/admin/saas/OperationsPages")),
  "/admin/saas/quote-requests": lazy(() => import("@/features/admin/saas/ClientWorkPage")),
  "/admin/saas/quote-payments": lazy(() => import("@/features/admin/saas/CommerceModulePage").then((module) => ({ default: module.QuotePaymentsPage }))),
  "/admin/saas/sales": lazy(() => import("@/features/admin/saas/CommerceModulePage").then((module) => ({ default: module.SalesPage }))),
  "/admin/saas/movie-orders": lazy(() => import("@/features/admin/saas/CommerceModulePage").then((module) => ({ default: module.MovieOrdersPage }))),
  "/admin/saas/team-applications": lazy(() => import("@/features/admin/saas/TeamPage")),
  
  // Project management dashboard
  "/admin/pm": lazy(() => import("@/features/admin/pm/ProjectsPage")),
  "/admin/pm/project": lazy(() => import("@/features/admin/pm/ProjectDetailPage")),
  "/admin/pm/tasks": lazy(() => import("@/features/admin/pm/TasksPage")),
  "/admin/pm/team": lazy(() => import("@/features/admin/pm/TeamPage")),
  "/admin/pm/calendar": lazy(() => import("@/features/admin/pm/CalendarPage")),
  "/admin/pm/reports": lazy(() => import("@/features/admin/pm/ReportsPage")),
};

