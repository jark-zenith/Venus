import type { Permission } from "./auth";
import { toUserError } from "./errors";
import { getSupabase } from "./supabase";

/**
 * Data access for the admin dashboards. Every function is authorised in the
 * database (RLS policies, column grants, or security-definer RPCs that check
 * staff permissions); the dashboards only hide what the signed-in person
 * cannot use. Nothing here uses a service-role key.
 */

async function adminRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const client = await getSupabase();
  const { data, error } = await client.rpc(name, args);
  if (error) throw toUserError(error);
  return data as T;
}

/** For RPCs that always return a JSON object: an empty reply is an error, not a blank page. */
async function adminObjectRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const data = await adminRpc<T | null>(name, args);
  if (data === null || typeof data !== "object") {
    throw new Error("Venus returned no figures for this request. Refresh to try again, or contact support if it continues.");
  }
  return data;
}

const NOT_ALLOWED = "You do not have access to change this. Ask a Venus owner if you need it.";

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

// ---------------------------------------------------------------------------
// Business analytics
// ---------------------------------------------------------------------------

export interface DailyMetric {
  day: string;
  services_kes: number;
  movie_kes: number;
  shop_kes: number;
  meetings_kes: number;
  contracts_kes: number;
  refunds_kes: number;
  expenses_kes: number;
  gross_kes: number;
  net_kes: number;
  requests: number;
  orders: number;
}

export type RequestStatus = "new" | "contacted" | "quoted" | "won" | "lost";

export interface BusinessMetrics {
  range: { from: string; to: string; previous_from: string };
  revenue: {
    services_kes: number; movie_kes: number; shop_kes: number; meetings_kes: number; contracts_kes: number;
    refunds_kes: number; expenses_kes: number; gross_revenue_kes: number; net_kes: number;
    paid_count: number; pending_count: number; failed_count: number; review_count: number; transaction_count: number;
  };
  previous: {
    services_kes: number; movie_kes: number; shop_kes: number; meetings_kes: number; contracts_kes: number;
    refunds_kes: number; expenses_kes: number; gross_revenue_kes: number; net_kes: number;
    paid_count: number; pending_count: number; failed_count: number; review_count: number; transaction_count: number;
    requests: number; orders: number; new_users: number;
  };
  daily: DailyMetric[];
  requests: {
    total: number;
    from_orders: number;
    by_status: Record<RequestStatus, number>;
    by_service: Array<{ service: string; title: string; count: number; won: number }>;
  };
  orders: { total: number; cancelled: number; indicative_kes: number };
  quotations: { created: number; total_kes: number; average_kes: number; cancelled: number };
  payments: Record<"pending" | "paid" | "failed" | "abandoned" | "review_required", number>;
  outstanding: { due_kes: number; due_count: number; review_required: number; locked_kes: number };
  users: { total: number; new_total: number; new_clients: number; new_freelancers: number; new_unassigned: number };
  projects: Record<"planning" | "active" | "on_hold" | "completed" | "cancelled" | "overdue_tasks", number>;
  movie: { paid_orders: number; awaiting_delivery: number; overdue_deliveries: number };
  generated_at: string;
}

export function getBusinessMetrics(from: Date, to: Date): Promise<BusinessMetrics> {
  return adminObjectRpc<BusinessMetrics>("admin_business_metrics", { p_from: from.toISOString(), p_to: to.toISOString() });
}

/** Cohort funnel: requests created in the range and how far each one got. */
export interface RequestFunnel {
  range: { from: string; to: string };
  requests: number;
  quoted: number;
  paid: number;
  started: number;
}

export function getRequestFunnel(from: Date, to: Date): Promise<RequestFunnel> {
  return adminObjectRpc<RequestFunnel>("admin_request_funnel", { p_from: from.toISOString(), p_to: to.toISOString() });
}

export type ReportKind = "payments" | "refunds" | "requests" | "projects";

export const REPORT_PERMISSIONS: Record<ReportKind, Permission> = {
  payments: "finance.view",
  refunds: "finance.view",
  requests: "operations.manage",
  projects: "projects.manage",
};

export async function getReportRows(kind: ReportKind, from: Date, to: Date): Promise<Array<Record<string, unknown>>> {
  if (kind === "payments") {
    const [rows, finance] = await Promise.all([
      adminRpc<AdminFinanceReceiptRow[] | null>("admin_finance_receipts", {
        p_from: from.toISOString(), p_to: to.toISOString(), p_limit: 1000,
      }),
      getAdminFinanceReport(from, to, 1000),
    ]);
    const usdById = new Map((finance.transactions ?? []).map((row) => [row.id, row]));
    return (rows ?? []).filter((row) => row.transaction_type === "payment").map((row) => ({
      created_at: row.occurred_at,
      paid_at: row.is_confirmed ? row.occurred_at : null,
      reference: row.provider_receipt ?? row.reference,
      source: row.source,
      customer_email: row.customer_email,
      description: row.description,
      amount_kes: row.amount_kes,
      amount_usd: usdById.get(row.id)?.amount_usd ?? null,
      fx_rate: usdById.get(row.id)?.fx_rate ?? null,
      fx_date: usdById.get(row.id)?.fx_date ?? null,
      fx_status: usdById.get(row.id)?.fx_status ?? "missing_rate",
      status: row.status,
      channel: row.provider,
      refunded_kes: row.refunded_kes,
    }));
  }
  return (
    (await adminRpc<Array<Record<string, unknown>> | null>("admin_report_rows", {
      p_kind: kind, p_from: from.toISOString(), p_to: to.toISOString(),
    })) ?? []
  );
}

/** Row shape of admin_report_rows('payments'). */
export interface PaymentReportRow {
  created_at: string;
  paid_at: string | null;
  reference: string | null;
  source: "service_quote" | "movie_shop" | "electronics_shop" | "meeting" | "contract_payment";
  customer_email: string | null;
  description: string;
  amount_kes: number;
  amount_usd?: number | null;
  fx_rate?: number | null;
  fx_date?: string | null;
  fx_status?: string | null;
  status: string;
  channel: string | null;
  refunded_kes: number;
}

/** Row shape of admin_report_rows('refunds'). */
export interface RefundReportRow {
  refunded_at: string;
  payment_reference: string;
  source: "service_quote" | "movie_shop";
  amount_kes: number;
  reason: string;
  provider_reference: string | null;
}

export interface DirectoryUser {
  user_id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  account_type: "client" | "freelancer" | null;
  verification_status: string | null;
  is_suspended: boolean;
  is_owner: boolean;
  is_staff: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  company_name: string | null;
  headline: string | null;
}

export async function getUserDirectory(search: string, limit = 200): Promise<DirectoryUser[]> {
  return (await adminRpc<DirectoryUser[] | null>("admin_user_directory", { p_search: search || null, p_limit: limit })) ?? [];
}

export interface IntegrationActivity {
  paystack: {
    last_service_payment_at: string | null;
    last_movie_payment_at: string | null;
    last_test_movie_payment_at: string | null;
    attempts_30d: number;
    paid_30d: number;
    review_required_open: number;
  };
  mpesa: { payments_total: number; last_payment_at: string | null; callbacks_total: number };
  auth: { users_total: number; google_users: number; email_users: number };
  notifications: { customer_notifications_30d: number };
  generated_at: string;
}

export function getIntegrationActivity(): Promise<IntegrationActivity> {
  return adminObjectRpc<IntegrationActivity>("admin_integration_activity");
}

// ---------------------------------------------------------------------------
// Staff access (owners only)
// ---------------------------------------------------------------------------

export interface StaffMember {
  user_id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  is_owner: boolean;
  is_suspended: boolean;
  permissions: Array<{ permission: Permission; granted_at: string; note: string | null }>;
}

export async function listStaff(): Promise<StaffMember[]> {
  return (await adminRpc<StaffMember[] | null>("admin_list_staff")) ?? [];
}

export function grantStaffPermission(email: string, permission: Permission, note: string): Promise<unknown> {
  return adminRpc("admin_grant_staff_permission", { p_email: email.trim(), p_permission: permission, p_note: note.trim() || null });
}

export function revokeStaffPermission(userId: string, permission: Permission): Promise<boolean> {
  return adminRpc<boolean>("admin_revoke_staff_permission", { p_user_id: userId, p_permission: permission });
}

// Venus owner-only team applications and private team directory.
export interface VenusTeamApplication {
  user_id: string;
  first_name: string;
  last_name: string;
  email: string;
  status: "pending" | "approved" | "rejected";
  applicant_kind: "human" | "ai_agent";
  submitted_at: string;
  reviewed_at: string | null;
  email_confirmed: boolean;
  account_type: "client" | "freelancer" | null;
  verification_status: string | null;
  is_suspended: boolean;
  has_freelancer_profile: boolean;
  has_freelancer_application: boolean;
  agreement_accepted: boolean;
}

export interface VenusTeamMember {
  user_id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  account_type: "client" | "freelancer" | null;
  role_title: string;
  engagement_type: "freelancer" | "employee" | "contractor" | "advisor";
  headline: string | null;
  bio: string | null;
  location: string | null;
  skills: string[];
  portfolio_url: string | null;
  profile_image_url: string | null;
  is_active: boolean;
  verification_status: string | null;
  is_suspended: boolean;
  agreement_accepted: boolean;
  application_status: "pending" | "approved" | "rejected" | null;
  updated_at: string;
}

export interface VenusTeamSnapshot {
  applications: VenusTeamApplication[];
  members: VenusTeamMember[];
}

export function listVenusTeam(): Promise<VenusTeamSnapshot> {
  return adminObjectRpc<VenusTeamSnapshot>("admin_list_venus_team");
}

export function reviewVenusTeamApplication(userId: string, status: "approved" | "rejected", note = ""): Promise<unknown> {
  return adminRpc("admin_review_venus_team_application", { p_user_id: userId, p_status: status, p_note: note.trim() || null });
}

export function activateVenusFreelancer(userId: string): Promise<unknown> {
  return adminRpc("admin_activate_venus_freelancer", { p_user_id: userId });
}

export interface SaveVenusTeamMemberInput {
  email: string;
  role_title: string;
  engagement_type: VenusTeamMember["engagement_type"];
  headline: string;
  bio: string;
  location: string;
  skills: string[];
  portfolio_url: string;
  profile_image_url: string;
  is_active: boolean;
}

export function saveVenusTeamMember(member: SaveVenusTeamMemberInput): Promise<unknown> {
  return adminRpc("admin_save_venus_team_member", {
    p_email: member.email.trim(),
    p_role_title: member.role_title.trim(),
    p_engagement_type: member.engagement_type,
    p_headline: member.headline.trim() || null,
    p_bio: member.bio.trim() || null,
    p_location: member.location.trim() || null,
    p_skills: member.skills.map((skill) => skill.trim()).filter(Boolean),
    p_portfolio_url: member.portfolio_url.trim() || null,
    p_profile_image_url: member.profile_image_url.trim() || null,
    p_is_active: member.is_active,
  });
}

// ---------------------------------------------------------------------------
// Workspace settings and catalogue
// ---------------------------------------------------------------------------

export interface WorkspaceSettingsRow {
  accept_service_orders: boolean;
  order_notice: string | null;
  support_email: string | null;
  support_phone: string | null;
  updated_at: string;
}

export async function getWorkspaceSettingsRow(): Promise<WorkspaceSettingsRow | null> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("workspace_settings")
    .select("accept_service_orders,order_notice,support_email,support_phone,updated_at")
    .eq("id", true)
    .maybeSingle();
  if (error) throw toUserError(error);
  return (data as WorkspaceSettingsRow | null) ?? null;
}

export async function updateWorkspaceSettings(patch: {
  accept_service_orders: boolean;
  order_notice: string | null;
  support_email: string | null;
  support_phone: string | null;
}): Promise<void> {
  const client = await getSupabase();
  const { data, error } = await client.from("workspace_settings").update(patch).eq("id", true).select("id");
  if (error) throw toUserError(error);
  if (!data || data.length === 0) throw new Error("Only Venus owners can change workspace settings.");
}

export interface CatalogueEntryInput {
  id?: string;
  service_key?: string;
  title: string;
  description: string;
  category: string;
  icon: string;
  billing_period: "one_time" | "monthly";
  packages: Array<{ name: string; price_kes: number; description: string }>;
  sort_order: number;
  is_active: boolean;
}

export function saveCatalogueEntry(entry: CatalogueEntryInput, reason: string): Promise<Record<string, unknown>> {
  return adminRpc("save_service_catalog_entry", { p_entry: entry, p_reason: reason.trim() });
}

// ---------------------------------------------------------------------------
// Service requests and customer orders (operations)
// ---------------------------------------------------------------------------

export interface AdminServiceRequest {
  id: string;
  order_id: string | null;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  service: string;
  package_name: string | null;
  package_price_kes: number | null;
  billing_period: "one_time" | "monthly" | null;
  timeline: string | null;
  budget_range: string | null;
  details: string;
  status: RequestStatus;
  created_at: string;
  updated_at: string;
  order_number: string | null;
  quotation: { id: string; status: string; total_kes: number } | null;
}

const REQUEST_COLUMNS =
  "id,order_id,name,email,phone,company,service,package_name,package_price_kes,billing_period,timeline,budget_range,details,status,created_at,updated_at," +
  "order:customer_orders(order_number),quotation:service_quotes(id,status,total_kes)";

type RawRequest = Omit<AdminServiceRequest, "order_number" | "quotation"> & {
  order?: { order_number: string } | Array<{ order_number: string }> | null;
  quotation?: AdminServiceRequest["quotation"] | Array<NonNullable<AdminServiceRequest["quotation"]>> | null;
};

function mapRequest(row: RawRequest): AdminServiceRequest {
  const { order, quotation, ...rest } = row;
  return { ...rest, order_number: one(order)?.order_number ?? null, quotation: one(quotation) };
}

export async function listServiceRequests(options: { status?: RequestStatus | "all"; search?: string; limit?: number } = {}): Promise<AdminServiceRequest[]> {
  const client = await getSupabase();
  let query = client.from("quote_requests").select(REQUEST_COLUMNS).order("created_at", { ascending: false }).limit(options.limit ?? 200);
  if (options.status && options.status !== "all") query = query.eq("status", options.status);
  const search = options.search?.trim().replace(/[%,()*\\]/g, " ").trim();
  if (search) query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%,company.ilike.%${search}%`);
  const { data, error } = await query;
  if (error) throw toUserError(error);
  return ((data ?? []) as unknown as RawRequest[]).map(mapRequest);
}

export async function listOrderItems(orderId: string): Promise<AdminServiceRequest[]> {
  const client = await getSupabase();
  const { data, error } = await client.from("quote_requests").select(REQUEST_COLUMNS).eq("order_id", orderId).order("created_at");
  if (error) throw toUserError(error);
  return ((data ?? []) as unknown as RawRequest[]).map(mapRequest);
}

export async function updateServiceRequestStatus(id: string, status: RequestStatus): Promise<void> {
  const client = await getSupabase();
  const { data, error } = await client.from("quote_requests").update({ status }).eq("id", id).select("id");
  if (error) throw toUserError(error);
  if (!data || data.length === 0) throw new Error(NOT_ALLOWED);
}

export interface AdminCustomerOrder {
  id: string;
  order_number: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  company: string | null;
  notes: string | null;
  item_count: number;
  indicative_total_kes: number;
  status: "submitted" | "cancelled";
  cancelled_at: string | null;
  created_at: string;
}

export async function listCustomerOrders(limit = 100): Promise<AdminCustomerOrder[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("customer_orders")
    .select("id,order_number,contact_name,contact_email,contact_phone,company,notes,item_count,indicative_total_kes,status,cancelled_at,created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw toUserError(error);
  return (data ?? []) as AdminCustomerOrder[];
}

// ---------------------------------------------------------------------------
// Commerce operations (finance and operations)
// ---------------------------------------------------------------------------

export function recordRefund(input: {
  reference: string;
  amountKes: number;
  reason: string;
  providerReference: string;
  refundedAt: string | null;
}): Promise<Record<string, unknown>> {
  return adminRpc("record_payment_refund", {
    p_reference: input.reference,
    p_amount_kes: input.amountKes,
    p_reason: input.reason.trim(),
    p_provider_reference: input.providerReference.trim() || null,
    p_refunded_at: input.refundedAt,
  });
}

export interface AdminMilestone {
  id: string;
  stage: "deposit" | "completion" | "handover";
  amount_kes: number;
  status: string;
  paid_at: string | null;
  token_expires_at: string | null;
  updated_at: string;
  quote: {
    id: string;
    total_kes: number;
    status: string;
    request: { name: string; email: string; company: string | null; service: string } | null;
  } | null;
}

type RawMilestone = Omit<AdminMilestone, "quote"> & {
  quote:
    | (Omit<NonNullable<AdminMilestone["quote"]>, "request"> & {
        request: NonNullable<AdminMilestone["quote"]>["request"] | Array<NonNullable<NonNullable<AdminMilestone["quote"]>["request"]>>;
      })
    | null;
};

/** Milestones that need attention: due, link issued, in progress, failed or under review. */
export async function listOpenMilestones(): Promise<AdminMilestone[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("service_quote_installments")
    .select("id,stage,amount_kes,status,paid_at,token_expires_at,updated_at,quote:service_quotes(id,total_kes,status,request:quote_requests(name,email,company,service))")
    .in("status", ["due", "link_issued", "pending", "failed", "review_required"])
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw toUserError(error);
  return ((data ?? []) as unknown as RawMilestone[]).map((row) => {
    const quote = one(row.quote as RawMilestone["quote"] | Array<NonNullable<RawMilestone["quote"]>>);
    return { ...row, quote: quote ? { ...quote, request: one(quote.request) } : null };
  });
}

export interface AdminMovieOrder {
  id: string;
  customer_email: string;
  customer_whatsapp: string | null;
  product_title: string;
  product_type: "movie" | "season";
  amount_kes: number;
  status: string;
  test_mode: boolean;
  payment_reference: string | null;
  paid_at: string | null;
  created_at: string;
  fulfillment_status: string;
  delivery_due_at: string | null;
  delivered_at: string | null;
  product: { rights_confirmed: boolean; is_test_only: boolean } | null;
}

export async function listMovieOrders(limit = 100): Promise<AdminMovieOrder[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("movie_shop_orders")
    .select(
      "id,customer_email,customer_whatsapp,product_title,product_type,amount_kes,status,test_mode,payment_reference,paid_at,created_at,fulfillment_status,delivery_due_at,delivered_at," +
        "product:movie_shop_products(rights_confirmed,is_test_only)",
    )
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw toUserError(error);
  return ((data ?? []) as unknown as Array<Omit<AdminMovieOrder, "product"> & { product: AdminMovieOrder["product"] | Array<NonNullable<AdminMovieOrder["product"]>> }>).map(
    (row) => ({ ...row, product: one(row.product) }),
  );
}

/** Owner-only on the server; it also re-checks payment, test mode and rights. */
export function setMovieOrderFulfilment(orderId: string, status: "awaiting_delivery" | "sent"): Promise<unknown> {
  return adminRpc("admin_set_movie_order_fulfilment", { p_order_id: orderId, p_status: status });
}

export interface AdminShopOrder {
  id: string; product_title: string; quantity: number; unit_price_kes: number; amount_kes: number;
  delivery_fee_kes: number; customer_name: string; customer_email: string; customer_phone: string;
  delivery_location: string | null; status: string; fulfillment_status: string; payment_reference: string;
  created_at: string; paid_at: string | null; delivered_at: string | null;
}
export async function listShopOrders(limit = 100): Promise<AdminShopOrder[]> {
  const client = await getSupabase();
  const { data, error } = await client.from("shop_orders")
    .select("id,product_title,quantity,unit_price_kes,amount_kes,delivery_fee_kes,customer_name,customer_email,customer_phone,delivery_location,status,fulfillment_status,payment_reference,created_at,paid_at,delivered_at")
    .order("created_at", { ascending: false }).limit(limit);
  if (error) throw toUserError(error);
  return (data ?? []) as AdminShopOrder[];
}
export function setShopOrderFulfilment(orderId: string, status: "awaiting_delivery" | "sent"): Promise<unknown> {
  return adminRpc("admin_set_shop_order_fulfilment", { p_order_id: orderId, p_status: status });
}

// ---------------------------------------------------------------------------
// Overview counts (each one is limited by the caller's RLS access)
// ---------------------------------------------------------------------------

type CountQuery = ReturnType<ReturnType<Awaited<ReturnType<typeof getSupabase>>["from"]>["select"]>;

async function countWhere(table: string, apply: (query: CountQuery) => PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const client = await getSupabase();
  const { count, error } = await apply(client.from(table).select("*", { count: "exact", head: true }));
  if (error) throw toUserError(error);
  return count ?? 0;
}

export const overviewCounts = {
  newRequests: () => countWhere("quote_requests", (query) => query.eq("status", "new")),
  ordersSince: (since: Date) => countWhere("customer_orders", (query) => query.gte("created_at", since.toISOString())),
  milestonesInReview: () => countWhere("service_quote_installments", (query) => query.eq("status", "review_required")),
  milestonesAwaitingPayment: () => countWhere("service_quote_installments", (query) => query.in("status", ["due", "link_issued", "pending", "failed"])),
  activeProjects: () => countWhere("projects", (query) => query.in("status", ["planning", "active"])),
  overdueTasks: (today: string) => countWhere("project_tasks", (query) => query.neq("status", "done").lt("due_date", today)),
  activeServices: () => countWhere("service_catalog", (query) => query.eq("is_active", true)),
  movieDeliveriesWaiting: () =>
    countWhere("movie_shop_orders", (query) =>
      query.eq("status", "paid").eq("test_mode", false).in("fulfillment_status", ["blocked_pending_rights", "awaiting_delivery"]),
    ),
};

// ---------------------------------------------------------------------------
// Projects, tasks, members and updates (project managers; members read)
// ---------------------------------------------------------------------------

export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "cancelled";
export type TaskStatus = "todo" | "in_progress" | "review" | "done" | "blocked";
export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type MemberRole = "lead" | "member" | "reviewer";

export interface ProjectRow {
  id: string;
  name: string;
  summary: string | null;
  status: ProjectStatus;
  customer_id: string | null;
  quote_request_id: string | null;
  start_date: string | null;
  due_date: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  request: { name: string; company: string | null; service: string; package_name: string | null } | null;
}

const PROJECT_COLUMNS =
  "id,name,summary,status,customer_id,quote_request_id,start_date,due_date,completed_at,created_at,updated_at,request:quote_requests(name,company,service,package_name)";

type RawProject = Omit<ProjectRow, "request"> & { request: ProjectRow["request"] | Array<NonNullable<ProjectRow["request"]>> };

function mapProject(row: RawProject): ProjectRow {
  return { ...row, request: one(row.request) };
}

export async function listProjects(): Promise<ProjectRow[]> {
  const client = await getSupabase();
  const { data, error } = await client.from("projects").select(PROJECT_COLUMNS).order("created_at", { ascending: false }).limit(500);
  if (error) throw toUserError(error);
  return ((data ?? []) as unknown as RawProject[]).map(mapProject);
}

export async function getProject(id: string): Promise<ProjectRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const client = await getSupabase();
  const { data, error } = await client.from("projects").select(PROJECT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw toUserError(error);
  return data ? mapProject(data as unknown as RawProject) : null;
}

export interface ProjectInput {
  name: string;
  summary: string | null;
  status: ProjectStatus;
  start_date: string | null;
  due_date: string | null;
  quote_request_id?: string | null;
}

export async function createProject(input: ProjectInput): Promise<ProjectRow> {
  const client = await getSupabase();
  const { data, error } = await client.from("projects").insert(input).select(PROJECT_COLUMNS).single();
  if (error) throw toUserError(error);
  return mapProject(data as unknown as RawProject);
}

export async function updateProject(id: string, patch: Partial<Omit<ProjectInput, "quote_request_id">>): Promise<void> {
  const client = await getSupabase();
  const { data, error } = await client.from("projects").update(patch).eq("id", id).select("id");
  if (error) throw toUserError(error);
  if (!data || data.length === 0) throw new Error(NOT_ALLOWED);
}

export interface TaskRow {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: string | null;
  due_date: string | null;
  customer_visible: boolean;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

const TASK_COLUMNS = "id,project_id,title,description,status,priority,assignee_id,due_date,customer_visible,completed_at,created_at,updated_at";

export async function listTasks(projectId?: string): Promise<TaskRow[]> {
  const client = await getSupabase();
  let query = client.from("project_tasks").select(TASK_COLUMNS).order("due_date", { ascending: true, nullsFirst: false }).limit(2000);
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw toUserError(error);
  return (data ?? []) as TaskRow[];
}

export interface TaskInput {
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: string | null;
  due_date: string | null;
  customer_visible: boolean;
}

export async function createTask(projectId: string, input: TaskInput): Promise<TaskRow> {
  const client = await getSupabase();
  const { data, error } = await client.from("project_tasks").insert({ ...input, project_id: projectId }).select(TASK_COLUMNS).single();
  if (error) throw toUserError(error);
  return data as TaskRow;
}

export async function updateTask(id: string, patch: Partial<TaskInput>): Promise<void> {
  const client = await getSupabase();
  const { data, error } = await client.from("project_tasks").update(patch).eq("id", id).select("id");
  if (error) throw toUserError(error);
  if (!data || data.length === 0) throw new Error(NOT_ALLOWED);
}

export async function deleteTask(id: string): Promise<void> {
  const client = await getSupabase();
  const { data, error } = await client.from("project_tasks").delete().eq("id", id).select("id");
  if (error) throw toUserError(error);
  if (!data || data.length === 0) throw new Error(NOT_ALLOWED);
}

export interface MemberRow {
  project_id: string;
  user_id: string;
  role: MemberRole;
  added_at: string;
}

export async function listMembers(projectId?: string): Promise<MemberRow[]> {
  const client = await getSupabase();
  let query = client.from("project_members").select("project_id,user_id,role,added_at").order("added_at");
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw toUserError(error);
  return (data ?? []) as MemberRow[];
}

export async function addMember(projectId: string, userId: string, role: MemberRole): Promise<void> {
  const client = await getSupabase();
  const { error } = await client.from("project_members").insert({ project_id: projectId, user_id: userId, role });
  if (error) {
    if ((error as { code?: string }).code === "23505") throw new Error("This person is already on the project.");
    throw toUserError(error);
  }
}

export async function updateMemberRole(projectId: string, userId: string, role: MemberRole): Promise<void> {
  const client = await getSupabase();
  const { data, error } = await client.from("project_members").update({ role }).eq("project_id", projectId).eq("user_id", userId).select("user_id");
  if (error) throw toUserError(error);
  if (!data || data.length === 0) throw new Error(NOT_ALLOWED);
}

export async function removeMember(projectId: string, userId: string): Promise<void> {
  const client = await getSupabase();
  const { data, error } = await client.from("project_members").delete().eq("project_id", projectId).eq("user_id", userId).select("user_id");
  if (error) throw toUserError(error);
  if (!data || data.length === 0) throw new Error(NOT_ALLOWED);
}

export interface UpdateRow {
  id: string;
  project_id: string;
  body: string;
  customer_visible: boolean;
  created_by: string | null;
  created_at: string;
}

export async function listUpdates(projectId: string): Promise<UpdateRow[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("project_updates")
    .select("id,project_id,body,customer_visible,created_by,created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw toUserError(error);
  return (data ?? []) as UpdateRow[];
}

export async function postUpdate(projectId: string, body: string, customerVisible: boolean): Promise<void> {
  const client = await getSupabase();
  const { error } = await client.from("project_updates").insert({ project_id: projectId, body: body.trim(), customer_visible: customerVisible });
  if (error) throw toUserError(error);
}

export async function deleteUpdate(id: string): Promise<void> {
  const client = await getSupabase();
  const { data, error } = await client.from("project_updates").delete().eq("id", id).select("id");
  if (error) throw toUserError(error);
  if (!data || data.length === 0) throw new Error(NOT_ALLOWED);
}

export interface WonRequest {
  id: string;
  name: string;
  company: string | null;
  service: string;
  package_name: string | null;
  created_at: string;
}

/** Approved (won) service requests that do not have a project yet. */
export async function listWonRequestsWithoutProject(): Promise<WonRequest[]> {
  const client = await getSupabase();
  const [requests, linked] = await Promise.all([
    client.from("quote_requests").select("id,name,company,service,package_name,created_at").eq("status", "won").order("created_at", { ascending: false }).limit(200),
    client.from("projects").select("quote_request_id").not("quote_request_id", "is", null).limit(2000),
  ]);
  if (requests.error) throw toUserError(requests.error);
  if (linked.error) throw toUserError(linked.error);
  const taken = new Set(((linked.data ?? []) as Array<{ quote_request_id: string }>).map((row) => row.quote_request_id));
  return ((requests.data ?? []) as WonRequest[]).filter((row) => !taken.has(row.id));
}

export interface AssignablePerson {
  user_id: string;
  name: string | null;
  email: string | null;
  kind: "owner" | "staff" | "freelancer";
}

export async function listAssignablePeople(): Promise<AssignablePerson[]> {
  return (await adminRpc<AssignablePerson[] | null>("list_assignable_people")) ?? [];
}

export function updateMyTaskStatus(taskId: string, status: string): Promise<unknown> {
  return adminRpc("update_my_task_status", { p_task_id: taskId, p_status: status });
}

// ---------------------------------------------------------------------------
// Virtual meetings (Host Meeting)
// ---------------------------------------------------------------------------

export type MeetingStatus = "scheduled" | "active" | "ended" | "expired";

export interface AdminMeeting {
  id: string;
  code: string;
  title: string;
  room_id: string;
  status: MeetingStatus;
  capacity: number;
  lobby: boolean;
  billing_plan: "none" | "prepaid" | "metered";
  billing_hours: number | null;
  billing_amount_minor: number;
  billing_currency: string;
  created_at: string;
  started_at: string | null;
  ends_at: string | null;
  ended_at: string | null;
  host_user_id: string;
  host_email: string | null;
  host_name: string | null;
  participants: number;
  admitted: number;
  waiting: number;
  files: number;
  payment_status: string | null;
}

export interface AdminMeetingParticipant {
  id: string;
  display_name: string;
  role: "host" | "guest";
  state: "waiting" | "admitted" | "left" | "removed";
  email: string | null;
  guest_account: boolean;
  joined_at: string;
  last_seen_at: string;
  left_at: string | null;
}

export interface AdminMeetingDetail {
  id: string;
  code: string;
  title: string;
  status: MeetingStatus;
  capacity: number;
  lobby: boolean;
  entry: "individual" | "together";
  billing_plan: AdminMeeting["billing_plan"];
  billing_amount_minor: number;
  billing_currency: string;
  created_at: string;
  started_at: string | null;
  ends_at: string | null;
  ended_at: string | null;
  host_email: string | null;
  in_person: boolean;
  audit: AdminMeetingAuditEntry[];
  chat_messages: number;
  participants: AdminMeetingParticipant[];
  files: Array<{ id: string; file_name: string; mime_type: string; size_bytes: number; uploaded_by: string | null; created_at: string }>;
  payments: Array<{
    reference: string;
    plan: "prepaid" | "metered";
    hours: number | null;
    amount_minor: number;
    currency: string;
    status: string;
    customer_email: string;
    created_at: string;
    verified_at: string | null;
  }>;
}

export interface AdminMeetingAuditEntry {
  action: string;
  actor_email: string | null;
  created_at: string;
  meta: Record<string, unknown>;
}

export async function listMeetings(options: { status?: MeetingStatus | "all"; search?: string; limit?: number } = {}): Promise<AdminMeeting[]> {
  const data = await adminRpc<AdminMeeting[] | null>("admin_host_meetings", {
    p_status: options.status && options.status !== "all" ? options.status : null,
    p_search: options.search?.trim() || null,
    p_limit: options.limit ?? 200,
  });
  return data ?? [];
}

export async function getMeetingDetail(id: string): Promise<AdminMeetingDetail> {
  const [detail, controls] = await Promise.all([
    adminObjectRpc<Omit<AdminMeetingDetail, "in_person" | "audit">>("admin_host_meeting_detail", { p_meeting_id: id }),
    adminObjectRpc<{ in_person: boolean; audit: AdminMeetingAuditEntry[] }>("admin_host_meeting_controls", { p_meeting_id: id, p_limit: 40 }),
  ]);
  return { ...detail, in_person: Boolean(controls.in_person), audit: Array.isArray(controls.audit) ? controls.audit : [] };
}

/** Moderation runs in the host-meeting Edge Function so connected attendees are told in real time. */
async function meetingAdminAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const client = await getSupabase();
  const { data, error } = await client.functions.invoke("host-meeting", { body });
  if (error) {
    let message = error.message;
    try {
      const context = (error as { context?: Response }).context;
      const parsed = context ? await context.json() : null;
      if (parsed && typeof parsed.error === "string") message = parsed.error;
    } catch {
      // Keep the SDK message.
    }
    throw toUserError(new Error(message));
  }
  return (data ?? {}) as Record<string, unknown>;
}

export function endMeetingAsAdmin(meetingId: string): Promise<Record<string, unknown>> {
  return meetingAdminAction({ action: "admin-end", meetingId });
}

export function removeMeetingParticipant(meetingId: string, participantId: string): Promise<Record<string, unknown>> {
  return meetingAdminAction({ action: "admin-remove", meetingId, participantId });
}

export type AdminMeetingControl = "admit" | "reject" | "remove" | "admitAll" | "muteAll" | "lowerHands" | "inPerson";

export function startMeetingAsAdmin(meetingId: string): Promise<Record<string, unknown>> {
  return meetingAdminAction({ action: "admin-start", meetingId });
}

export function controlMeetingAsAdmin(
  meetingId: string,
  kind: AdminMeetingControl,
  options: { participantId?: string; on?: boolean } = {},
): Promise<Record<string, unknown>> {
  return meetingAdminAction({ action: "admin-control", meetingId, kind, ...options });
}


// ---------------------------------------------------------------------------
// Founder finance wallet and receipt ledger
// ---------------------------------------------------------------------------

export interface AdminFinanceReceiptRow {
  id: string;
  source: string;
  transaction_type: "payment" | "refund" | "expense";
  description: string;
  provider: string;
  reference: string | null;
  provider_receipt: string | null;
  status: string;
  amount_kes: number;
  amount_usd?: number | null;
  fx_rate?: number | null;
  fx_date?: string | null;
  fx_status?: string | null;
  occurred_at: string;
  is_confirmed: boolean;
  customer_name: string | null;
  customer_email: string | null;
  phone_last4: string | null;
  order_reference: string | null;
  refunded_kes: number;
  refunded_usd?: number | null;
}

export interface AdminFinanceSummary {
  gross_revenue_kes: number;
  services_kes: number;
  movie_kes: number;
  shop_kes: number;
  meetings_kes: number;
  contracts_kes: number;
  refunds_kes: number;
  expenses_kes: number;
  net_kes: number;
  gross_revenue_usd?: number;
  services_usd?: number;
  movie_usd?: number;
  shop_usd?: number;
  meetings_usd?: number;
  contracts_usd?: number;
  refunds_usd?: number;
  expenses_usd?: number;
  net_usd?: number;
  unconverted_count?: number;
  paid_count: number;
  pending_count: number;
  failed_count: number;
  review_count: number;
  transaction_count: number;
}

export interface AdminFinanceReport {
  range: { from: string; to: string; bucket?: string };
  summary: AdminFinanceSummary;
  daily: Array<Record<string, number | string>>;
  transactions: AdminFinanceReceiptRow[];
  generated_at: string;
}

export function getAdminFinanceReport(from: Date, to: Date, limit = 1000): Promise<AdminFinanceReport> {
  return adminObjectRpc<AdminFinanceReport>("admin_finance_report", {
    p_from: from.toISOString(), p_to: to.toISOString(), p_limit: limit,
  });
}

export function getAdminFinanceReceipts(from: Date, to: Date, limit = 1000): Promise<AdminFinanceReceiptRow[]> {
  return adminRpc<AdminFinanceReceiptRow[] | null>("admin_finance_receipts", {
    p_from: from.toISOString(), p_to: to.toISOString(), p_limit: limit,
  }).then((rows) => rows ?? []);
}

export async function createAdminFinanceExpense(input: {
  amount_kes: number; category: string; description: string; expense_date: string; reference: string | null;
}): Promise<void> {
  const client = await getSupabase();
  const { data: authData, error: authError } = await client.auth.getUser();
  if (authError) throw toUserError(authError);
  if (!authData.user) throw new Error("Sign in again before recording an expense.");
  const { error } = await client.from("admin_finance_expenses").insert({
    ...input, created_by: authData.user.id,
  });
  if (error) throw toUserError(error);
}
