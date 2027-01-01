import { FeatureUnavailableError, toUserError } from "./errors";
import { getSupabase } from "./supabase";

/**
 * Typed access to Venus data for the storefront and workspace. Every call
 * runs as the signed-in user; ownership is enforced by RLS policies and
 * security-definer RPCs in the database, never by these helpers.
 */

export async function callRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const client = await getSupabase();
  const { data, error } = await client.rpc(name, args);
  if (error) throw toUserError(error);
  return data as T;
}

/** The signed-in user's id. Row filters below narrow staff-wide RLS to the caller's own rows. */
export async function currentUserId(): Promise<string> {
  const client = await getSupabase();
  const { data } = await client.auth.getSession();
  const id = data.session?.user?.id;
  if (!id) throw new Error("Your session has ended. Please sign in again.");
  return id;
}

// ---------------------------------------------------------------------------
// Types returned by the workspace RPCs
// ---------------------------------------------------------------------------

export type Stage = "deposit" | "completion" | "handover";

export interface Installment {
  id: string;
  stage: Stage;
  percentage: number;
  amount_kes: number;
  status: string;
  paid_at: string | null;
  link_expires_at: string | null;
  refunded_kes: number;
}

export interface Quotation {
  id: string;
  total_kes: number;
  currency: string;
  status: string;
  created_at: string;
  installments: Installment[];
}

export interface ServiceRequest {
  id: string;
  order_id: string | null;
  order_number: string | null;
  service: string;
  service_title: string;
  package_name: string | null;
  package_price_kes: number | null;
  billing_period: "one_time" | "monthly";
  timeline: string | null;
  budget_range: string | null;
  details: string;
  status: string;
  created_at: string;
  updated_at: string;
  quotation: Quotation | null;
  project: { id: string; name: string; status: string; due_date: string | null } | null;
}

export interface PaymentRecord {
  source: "service_quote" | "movie_shop" | "electronics_shop" | "meeting" | "contract_payment";
  reference: string;
  description: string;
  amount_kes: number;
  currency: string;
  status: string;
  channel: string | null;
  receipt_number: string | null;
  paid_at: string | null;
  created_at: string;
  order_number: string | null;
  request_id: string | null;
  test_mode: boolean;
  fulfillment_status?: string;
  refunded_kes: number;
}

export interface CustomerProject {
  id: string;
  name: string;
  summary: string | null;
  status: string;
  start_date: string | null;
  due_date: string | null;
  completed_at: string | null;
  service_title: string | null;
  task_total: number;
  task_done: number;
  milestones: Array<{ title: string; status: string; due_date: string | null; completed_at: string | null }>;
  updates: Array<{ body: string; created_at: string }>;
}

export interface CustomerOrder {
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

export interface MovieOrder {
  id: string;
  product_title: string;
  product_type: string;
  amount_kes: number;
  status: string;
  test_mode: boolean;
  payment_reference: string | null;
  created_at: string;
  paid_at: string | null;
  fulfillment_status: string;
  delivery_due_at: string | null;
  delivered_at: string | null;
}

export interface UserNotification {
  id: string;
  category: string;
  title: string;
  body: string;
  link_path: string | null;
  created_at: string;
  read_at: string | null;
}

export interface WorkspaceSettings {
  accept_service_orders: boolean;
  order_notice: string | null;
  support_email: string | null;
  support_phone: string | null;
}

export interface SubmittedOrder {
  order_id: string;
  order_number: string;
  item_count: number;
  indicative_total_kes: number;
  items: Array<{
    request_id: string;
    service_key: string;
    service_title: string;
    package: string | null;
    package_price_kes: number | null;
    billing_period: "one_time" | "monthly";
  }>;
}

// ---------------------------------------------------------------------------
// Orders and requests
// ---------------------------------------------------------------------------

export interface OrderContact {
  name: string;
  email: string;
  phone?: string;
  company?: string;
}

export function submitServiceOrder(
  items: Array<{ service_key: string; package: string | null; requirements: string; timeline: string | null }>,
  contact: OrderContact,
  notes: string,
): Promise<SubmittedOrder> {
  return callRpc<SubmittedOrder>("submit_service_order", { p_items: items, p_contact: contact, p_notes: notes || null });
}

export function cancelMyOrder(orderId: string): Promise<{ order_id: string; status: string }> {
  return callRpc("cancel_my_order", { p_order_id: orderId });
}

// Staff with operations or finance access can read every order through RLS, so
// "my" lists always filter on the caller's own user id as well.
export async function getMyOrders(): Promise<CustomerOrder[]> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("customer_orders")
    .select("id,order_number,contact_name,contact_email,contact_phone,company,notes,item_count,indicative_total_kes,status,cancelled_at,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw toUserError(error);
  return (data ?? []) as CustomerOrder[];
}

export async function getMyOrderByNumber(orderNumber: string): Promise<CustomerOrder | null> {
  if (!/^VW-\d{6}-[0-9A-F]{6}$/.test(orderNumber)) return null;
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("customer_orders")
    .select("id,order_number,contact_name,contact_email,contact_phone,company,notes,item_count,indicative_total_kes,status,cancelled_at,created_at")
    .eq("order_number", orderNumber)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw toUserError(error);
  return (data as CustomerOrder | null) ?? null;
}

export async function getMyServiceRequests(): Promise<ServiceRequest[]> {
  return (await callRpc<ServiceRequest[] | null>("get_my_service_requests")) ?? [];
}

/**
 * Service requests for the workspace. Before the workspace migration is
 * applied, requests sent through the public quote form are still listed from
 * quote_requests (own rows only, internal notes excluded) without quotations.
 */
export async function loadMyServiceRequests(): Promise<{ requests: ServiceRequest[]; limited: boolean }> {
  try {
    return { requests: await getMyServiceRequests(), limited: false };
  } catch (failure) {
    if (!(failure instanceof FeatureUnavailableError)) throw failure;
  }
  const client = await getSupabase();
  const userId = await currentUserId();
  const [requests, catalogue] = await Promise.all([
    client
      .from("quote_requests")
      .select("id,service,timeline,budget_range,details,status,created_at,updated_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    client.from("service_catalog").select("service_key,title,billing_period"),
  ]);
  if (requests.error) throw toUserError(requests.error);
  const titles = new Map<string, { title: string; billing: string }>();
  for (const row of (catalogue.data ?? []) as Array<{ service_key: string; title: string; billing_period: string | null }>) {
    titles.set(row.service_key, { title: row.title, billing: row.billing_period ?? "one_time" });
  }
  const rows = (requests.data ?? []) as Array<{
    id: string;
    service: string;
    timeline: string | null;
    budget_range: string | null;
    details: string;
    status: string;
    created_at: string;
    updated_at: string;
  }>;
  return {
    limited: true,
    requests: rows.map((row) => ({
      ...row,
      order_id: null,
      order_number: null,
      service_title: titles.get(row.service)?.title ?? serviceKeyLabel(row.service),
      package_name: null,
      package_price_kes: null,
      billing_period: titles.get(row.service)?.billing === "monthly" ? "monthly" : "one_time",
      quotation: null,
      project: null,
    })),
  };
}

function serviceKeyLabel(key: string): string {
  if (key === "other") return "Custom request";
  return key.replace(/[-_]+/g, " ").replace(/^./, (letter) => letter.toUpperCase());
}

export async function getMyPayments(): Promise<PaymentRecord[]> {
  return (await callRpc<PaymentRecord[] | null>("get_my_payments")) ?? [];
}

export async function getMyProjects(): Promise<CustomerProject[]> {
  return (await callRpc<CustomerProject[] | null>("get_my_projects")) ?? [];
}

export async function getMyMovieOrders(): Promise<MovieOrder[]> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("movie_shop_orders")
    .select("id,product_title,product_type,amount_kes,status,test_mode,payment_reference,created_at,paid_at,fulfillment_status,delivery_due_at,delivered_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw toUserError(error);
  return (data ?? []) as MovieOrder[];
}

export async function getWorkspaceSettings(): Promise<WorkspaceSettings | null> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("workspace_settings")
    .select("accept_service_orders,order_notice,support_email,support_phone")
    .maybeSingle();
  if (error) {
    // Before the commerce migration is applied the table does not exist yet.
    const mapped = toUserError(error);
    if (mapped instanceof FeatureUnavailableError) return null;
    throw mapped;
  }
  return (data as WorkspaceSettings | null) ?? null;
}

// ---------------------------------------------------------------------------
// Payments: customers open checkout for their own payable milestone. The
// service-quote-customer-link Edge Function checks the session, ownership and
// milestone state, then either returns the customer's in-progress M-Pesa STK request or issues
// a fresh tokenised link to /pages/quote-payment. New payment requests are
// initiated by service-quote-checkout and confirmed by the Safaricom callback.
// ---------------------------------------------------------------------------

export interface CheckoutLinkResult {
  checkout_url?: string;
  expires_at?: string;
  status?: string;
  message?: string;
}

export type CheckoutOutcome =
  | { kind: "redirect"; url: string }
  | { kind: "paid"; message: string }
  | { kind: "notice"; message: string };

const CHECKOUT_PAGE_ORIGINS = ["https://venuswork.co.ke", "https://venus-work.onrender.com"];

/** Only follow redirects to the Venus secure M-Pesa payment page. */
export function safeCheckoutUrl(value: unknown, currentOrigin: string): string | null {
  if (typeof value !== "string" || !value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.origin === currentOrigin)) return null;
  const venusOrigin = url.origin === currentOrigin || CHECKOUT_PAGE_ORIGINS.includes(url.origin);
  if (venusOrigin && url.pathname === "/pages/quote-payment" && url.searchParams.has("token")) return url.href;
  return null;
}

export async function openInstallmentCheckout(installmentId: string): Promise<CheckoutLinkResult> {
  const client = await getSupabase();
  const { data, error } = await client.functions.invoke("service-quote-customer-link", {
    body: { installment_id: installmentId },
  });
  if (!error) return (data ?? {}) as CheckoutLinkResult;
  const context = (error as { context?: unknown }).context;
  if (context instanceof Response) {
    let body: { error?: string; message?: string } | null = null;
    try {
      body = (await context.clone().json()) as { error?: string; message?: string };
    } catch {
      body = null;
    }
    const code = typeof body?.error === "string" ? body.error : undefined;
    if (code && KNOWN_CHECKOUT_ERRORS.has(code)) throw new Error(checkoutErrorMessage(code));
    if (context.status === 404) {
      // The Edge Function has not been deployed yet.
      throw new FeatureUnavailableError(
        "Paying from the workspace is being enabled. Use the secure payment link Venus emailed you, or contact support.",
      );
    }
    if (body?.message) throw new Error(body.message);
    throw new Error(checkoutErrorMessage(code));
  }
  throw toUserError(error, "Checkout could not be opened. Please try again.");
}

/** Ask the server for checkout and decide what the page should do next. */
export async function startInstallmentPayment(installmentId: string, currentOrigin: string): Promise<CheckoutOutcome> {
  const result = await openInstallmentCheckout(installmentId);
  if (result.status === "paid") {
    return { kind: "paid", message: result.message || "This milestone has already been paid." };
  }
  const target = safeCheckoutUrl(result.checkout_url, currentOrigin);
  if (target) return { kind: "redirect", url: target };
  if (result.status === "review_required") {
    return { kind: "notice", message: result.message || "This payment needs a manual check by Venus. Contact support before paying again." };
  }
  if (result.status === "awaiting_confirmation") {
    return { kind: "notice", message: result.message || "We've received your M-Pesa payment and are confirming it. No need to pay again." };
  }
  if (result.status === "pending") {
    return { kind: "notice", message: result.message || "Your last payment is still being confirmed. Check again in a few minutes." };
  }
  throw new Error("Checkout could not be opened. Please try again or contact Venus support.");
}

const KNOWN_CHECKOUT_ERRORS = new Set([
  "unauthorized",
  "account_suspended",
  "invalid_request",
  "invalid_installment",
  "installment_not_found",
  "milestone_not_due",
  "milestone_cancelled",
  "quote_not_payable",
  "quote_not_accepted",
  "payment_review_required",
  "payment_reference_missing",
  "checkout_initializing",
  "checkout_already_started",
  "checkout_recently_started",
  "rate_limited",
  "payment_verification_unavailable",
]);

function checkoutErrorMessage(code: string | undefined): string {
  switch (code) {
    case "unauthorized":
      return "Your session has ended. Please sign in again.";
    case "account_suspended":
      return "Your account is suspended. Contact Venus support about this payment.";
    case "invalid_request":
    case "invalid_installment":
    case "installment_not_found":
      return "This payment milestone could not be found on your account.";
    case "milestone_not_due":
      return "This milestone is not due yet. Venus will let you know when it is ready for payment.";
    case "milestone_cancelled":
    case "quote_not_payable":
    case "quote_not_accepted":
      return "This quotation cannot be paid right now. Contact Venus support.";
    case "payment_review_required":
      return "This payment is being checked by Venus. Contact support before paying again.";
    case "payment_reference_missing":
    case "checkout_initializing":
    case "checkout_already_started":
      return "A checkout is already being prepared for this milestone. Please try again in a minute.";
    case "checkout_recently_started":
      return "A secure payment link was created a moment ago. Please wait a few seconds and try again.";
    case "rate_limited":
      return "Too many payment attempts in the last hour. Please try again later or contact Venus support.";
    case "payment_verification_unavailable":
      return "We could not check the last M-Pesa payment confirmation yet. Please try again shortly.";
    default:
      return "Checkout could not be opened. Please try again.";
  }
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export async function getNotifications(limit = 100): Promise<UserNotification[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("user_notifications")
    .select("id,category,title,body,link_path,created_at,read_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw toUserError(error);
  return (data ?? []) as UserNotification[];
}

export async function countUnreadNotifications(): Promise<number> {
  const client = await getSupabase();
  const { count, error } = await client
    .from("user_notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  if (error) return 0;
  return count ?? 0;
}

export async function markNotificationsRead(ids?: string[]): Promise<void> {
  const client = await getSupabase();
  const userId = await currentUserId();
  let query = client
    .from("user_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("read_at", null);
  if (ids && ids.length > 0) query = query.in("id", ids);
  const { error } = await query;
  if (error) throw toUserError(error);
}

// ---------------------------------------------------------------------------
// Support messages (existing visitor_messages table)
// ---------------------------------------------------------------------------

export interface SupportMessage {
  id: string;
  message: string;
  status: string;
  source_path: string;
  created_at: string;
}

export async function sendSupportMessage(input: { name: string; email: string; message: string; sourcePath: string }): Promise<void> {
  const client = await getSupabase();
  const { error } = await client.from("visitor_messages").insert({
    name: input.name,
    email: input.email,
    message: input.message,
    source_path: input.sourcePath,
  });
  if (error) {
    if (/Too many/i.test(error.message)) throw new Error("Please wait a little before sending another message.");
    throw toUserError(error, "Your message could not be sent right now.");
  }
}

export async function getMySupportMessages(userId: string): Promise<SupportMessage[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("visitor_messages")
    .select("id,message,status,source_path,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw toUserError(error);
  return (data ?? []) as SupportMessage[];
}

// ---------------------------------------------------------------------------
// Account details (existing tables; RLS limits every query to the caller)
// ---------------------------------------------------------------------------

export interface AccountStatus {
  verification_status: "pending" | "verified" | "rejected";
  is_suspended: boolean;
  review_note: string | null;
}

export async function getMyAccountStatus(): Promise<AccountStatus | null> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("account_status")
    .select("verification_status,is_suspended,review_note")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw toUserError(error);
  return (data as AccountStatus | null) ?? null;
}

export interface TeamApplication {
  status: "pending" | "approved" | "rejected";
  review_note: string | null;
  submitted_at: string;
  reviewed_at: string | null;
}

export async function getMyTeamApplication(): Promise<TeamApplication | null> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("venus_team_applications")
    .select("status,review_note,submitted_at,reviewed_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw toUserError(error, "We could not check your Venus team application.");
  return (data as TeamApplication | null) ?? null;
}

export interface FreelancerVerification {
  status: AccountStatus | null;
  applicationSubmittedAt: string | null;
  applicationUpdatedAt: string | null;
  agreementAccepted: boolean;
}

export async function getMyFreelancerVerification(): Promise<FreelancerVerification> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const [status, application, consent] = await Promise.all([
    getMyAccountStatus(),
    client.from("freelancer_applications").select("submitted_at,updated_at").eq("user_id", userId).maybeSingle(),
    client.from("consents").select("id").eq("user_id", userId).eq("doc", "freelancer_agreement").eq("version", "2026-12-06").limit(1),
  ]);
  if (application.error) throw toUserError(application.error);
  if (consent.error) throw toUserError(consent.error);
  const app = application.data as { submitted_at: string; updated_at: string } | null;
  return {
    status,
    applicationSubmittedAt: app?.submitted_at ?? null,
    applicationUpdatedAt: app?.updated_at ?? null,
    agreementAccepted: (consent.data ?? []).length > 0,
  };
}

export async function updateMyName(firstName: string, lastName: string): Promise<void> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { error } = await client.from("profiles").update({ first_name: firstName, last_name: lastName }).eq("id", userId);
  if (error) throw toUserError(error, "Your name could not be saved.");
}

export interface ClientProfile {
  company_name: string | null;
  company_website: string | null;
  industry: string | null;
  company_size: string | null;
  location: string | null;
  about: string | null;
}

export const COMPANY_SIZES = ["solo", "2-10", "11-50", "51-200", "201-500", "500+"] as const;

export async function getMyClientProfile(): Promise<ClientProfile | null> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("client_profiles")
    .select("company_name,company_website,industry,company_size,location,about")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw toUserError(error);
  return (data as ClientProfile | null) ?? null;
}

export async function saveMyClientProfile(profile: ClientProfile): Promise<void> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { error } = await client.from("client_profiles").upsert({ user_id: userId, ...profile }, { onConflict: "user_id" });
  if (error) throw toUserError(error, "Your company details could not be saved.");
}

export interface FreelancerProfile {
  headline: string | null;
  bio: string | null;
  location: string | null;
  hourly_rate_kes: number | null;
  skills: string[];
  portfolio_url: string | null;
  availability: "available" | "limited" | "unavailable";
  years_experience: number | null;
}

export async function getMyFreelancerProfile(): Promise<FreelancerProfile | null> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("freelancer_profiles")
    .select("headline,bio,location,hourly_rate_kes,skills,portfolio_url,availability,years_experience")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw toUserError(error);
  return (data as FreelancerProfile | null) ?? null;
}

export async function saveMyFreelancerProfile(profile: FreelancerProfile): Promise<void> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { error } = await client.from("freelancer_profiles").upsert({ user_id: userId, ...profile }, { onConflict: "user_id" });
  if (error) throw toUserError(error, "Your freelancer profile could not be saved.");
}

// ---------------------------------------------------------------------------
// Freelancer work (existing marketplace tables, read-only from the workspace)
// ---------------------------------------------------------------------------

export interface OpenJob {
  id: string;
  title: string;
  description: string;
  category: string;
  budget_kes: number;
  created_at: string;
}

export async function getOpenJobs(): Promise<OpenJob[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("jobs")
    .select("id,title,description,category,budget_kes,created_at")
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw toUserError(error);
  return (data ?? []) as OpenJob[];
}

export interface MyProposal {
  id: string;
  bid_kes: number;
  status: "pending" | "shortlisted" | "accepted" | "rejected" | "withdrawn";
  created_at: string;
  updated_at: string;
  job: { title: string; status: string } | null;
}

export async function getMyProposals(): Promise<MyProposal[]> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("proposals")
    .select("id,bid_kes,status,created_at,updated_at,job:jobs(title,status)")
    .eq("freelancer_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw toUserError(error);
  return (data ?? []) as unknown as MyProposal[];
}

export interface MyContract {
  id: string;
  amount_kes: number;
  status: "pending" | "active" | "completed" | "disputed" | "cancelled";
  created_at: string;
  updated_at: string;
  job: { title: string } | null;
}

export async function getMyContracts(): Promise<MyContract[]> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("contracts")
    .select("id,amount_kes,status,created_at,updated_at,job:jobs(title)")
    .eq("freelancer_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw toUserError(error);
  return (data ?? []) as unknown as MyContract[];
}

// ---------------------------------------------------------------------------
// Projects the caller works on as a member (staff or verified freelancers)
// ---------------------------------------------------------------------------

export interface MemberProject {
  id: string;
  name: string;
  summary: string | null;
  status: string;
  start_date: string | null;
  due_date: string | null;
  completed_at: string | null;
}

export interface ProjectMembership {
  role: "lead" | "member" | "reviewer";
  added_at: string;
  project: MemberProject | null;
}

export async function getMyProjectMemberships(): Promise<ProjectMembership[]> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("project_members")
    .select("role,added_at,project:projects(id,name,summary,status,start_date,due_date,completed_at)")
    .eq("user_id", userId)
    .order("added_at", { ascending: false });
  if (error) throw toUserError(error);
  return ((data ?? []) as unknown as ProjectMembership[]).filter((row) => row.project);
}

export interface WorkTask {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  status: "todo" | "in_progress" | "review" | "done" | "blocked";
  priority: "low" | "medium" | "high" | "urgent";
  assignee_id: string | null;
  due_date: string | null;
  completed_at: string | null;
  updated_at: string;
  project?: { name: string; status: string } | null;
}

const TASK_COLUMNS = "id,project_id,title,description,status,priority,assignee_id,due_date,completed_at,updated_at";

export async function getMyAssignedTasks(): Promise<WorkTask[]> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("project_tasks")
    .select(`${TASK_COLUMNS},project:projects(name,status)`)
    .eq("assignee_id", userId)
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(300);
  if (error) throw toUserError(error);
  return (data ?? []) as unknown as WorkTask[];
}

export async function getProjectTasks(projectId: string): Promise<WorkTask[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("project_tasks")
    .select(TASK_COLUMNS)
    .eq("project_id", projectId)
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(300);
  if (error) throw toUserError(error);
  return (data ?? []) as WorkTask[];
}

export interface TeamUpdate {
  id: string;
  body: string;
  customer_visible: boolean;
  created_by: string | null;
  created_at: string;
}

export async function getProjectUpdates(projectId: string): Promise<TeamUpdate[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("project_updates")
    .select("id,body,customer_visible,created_by,created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw toUserError(error);
  return (data ?? []) as TeamUpdate[];
}

/** Members post internal notes; project managers decide what customers see. */
export async function postProjectTeamUpdate(projectId: string, body: string): Promise<void> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { error } = await client
    .from("project_updates")
    .insert({ project_id: projectId, body, customer_visible: false, created_by: userId });
  if (error) throw toUserError(error, "Your update could not be posted.");
}

export function updateMyTaskStatus(taskId: string, status: WorkTask["status"]): Promise<{ id: string; status: string }> {
  return callRpc("update_my_task_status", { p_task_id: taskId, p_status: status });
}

// ---------------------------------------------------------------------------
// Sign-in security (Supabase Auth)
// ---------------------------------------------------------------------------

/** Sends a Supabase Auth SMS code so this signed-in account can confirm a Kenyan mobile number. */
export async function startPhoneVerification(phone: string): Promise<string> {
  const { normalizeKenyanPhone } = await import("./phone");
  const e164 = normalizeKenyanPhone(phone);
  if (!e164) throw new Error("Use a Kenyan mobile number, such as 0712 345 678.");
  const client = await getSupabase();
  const { error } = await client.auth.updateUser({ phone: e164 });
  if (error) {
    if (/sms|provider|unsupported|phone.*not.*enabled/i.test(error.message)) {
      throw new Error("Phone verification is not available yet. Please try again later.");
    }
    if (/already|registered|exists/i.test(error.message)) {
      throw new Error("That phone number is already used on another Venus account.");
    }
    throw toUserError(error, "The verification code could not be sent. Please try again.");
  }
  return e164;
}

/** Confirms the SMS code. The one-time code is never stored. */
export async function confirmPhoneVerification(phone: string, token: string): Promise<void> {
  const { normalizeKenyanPhone } = await import("./phone");
  const e164 = normalizeKenyanPhone(phone);
  if (!e164) throw new Error("Use a Kenyan mobile number, such as 0712 345 678.");
  const code = token.replace(/\s/g, "");
  if (!/^[0-9]{6}$/.test(code)) throw new Error("Enter the 6-digit code from the SMS.");
  const client = await getSupabase();
  const { error } = await client.auth.verifyOtp({ phone: e164, token: code, type: "phone_change" });
  if (error) throw toUserError(error, "That code was not accepted. Please try again.");
}

export async function changeMyPassword(password: string): Promise<void> {
  const client = await getSupabase();
  const { error } = await client.auth.updateUser({ password });
  if (error) {
    if (/reauthenticat|nonce/i.test(error.message)) {
      throw new Error("For your security, use the emailed reset link to change your password.");
    }
    if (/different from the old|same password/i.test(error.message)) {
      throw new Error("Choose a password you have not used for this account before.");
    }
    if (/weak|at least|characters/i.test(error.message)) {
      throw new Error("Choose a stronger password: at least 8 characters, mixing letters, numbers or symbols.");
    }
    throw toUserError(error, "Your password could not be changed.");
  }
}

/** Reset emails return to the homepage, which already handles password recovery. */
export async function sendPasswordResetEmail(email: string): Promise<void> {
  const client = await getSupabase();
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + "/" });
  if (error) throw toUserError(error, "The reset email could not be sent. Please try again later.");
}

export async function signOutEverywhere(): Promise<void> {
  const client = await getSupabase();
  const { error } = await client.auth.signOut({ scope: "global" });
  if (error) throw toUserError(error, "Sign-out could not be completed. Please try again.");
}

export interface ConsentRecord {
  doc: "terms" | "privacy" | "cookies" | "freelancer_agreement";
  version: string;
  accepted_at: string;
}

export async function getMyConsents(): Promise<ConsentRecord[]> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("consents")
    .select("doc,version,accepted_at")
    .eq("user_id", userId)
    .order("accepted_at", { ascending: false });
  if (error) throw toUserError(error);
  return (data ?? []) as ConsentRecord[];
}
