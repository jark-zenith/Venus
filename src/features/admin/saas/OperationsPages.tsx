import { useEffect, useMemo, useState, type ReactNode } from "react";
import { PageHeader, Card, CardContent, Input, Button, Badge } from "@/components/ui";
import { useRouter } from "@/app/router";
import { getSupabase } from "@/lib/supabase";
import { getUserDirectory, type DirectoryUser } from "@/lib/admin-api";
import { RequireOwner, RequirePermission } from "../shared/access";

type Row = Record<string, unknown>;
type ModuleKey = "contracts" | "jobs" | "freelancers" | "clients" | "movie-shop" | "movie-requests" | "messages" | "verifications" | "careers" | "notifications" | "profile";

const MODULES: Record<ModuleKey, { title: string; description: string; table?: string; orderBy?: string; fields: string[] }> = {
  contracts: { title: "Marketplace contracts", description: "Review client and freelancer agreements, amounts and current contract states.", table: "contracts", orderBy: "created_at", fields: ["id", "job_id", "client_id", "freelancer_id", "amount_kes", "status", "created_at"] },
  jobs: { title: "Marketplace jobs", description: "Review job listings, budgets and publication status.", table: "jobs", orderBy: "created_at", fields: ["title", "category", "description", "required_skills", "budget_kes", "deadline", "work_arrangement", "experience_level", "estimated_duration", "attachments", "status", "client_id", "created_at"] },
  freelancers: { title: "Freelancers", description: "Search freelancer accounts and review their professional profiles and verification state.", fields: ["user_id", "first_name", "last_name", "email", "account_type", "verification_status", "is_suspended", "headline", "skills", "location", "created_at"] },
  clients: { title: "Clients", description: "Search client accounts and inspect their account records.", fields: ["user_id", "first_name", "last_name", "email", "account_type", "is_suspended", "company_name", "created_at"] },
  "movie-shop": { title: "Movie Shop catalogue", description: "Review all published titles, release details, posters, KES prices and the confirmed-rights status. Customer enquiries are available; online checkout remains closed until live payment and secure delivery are configured.", table: "movie_shop_products", orderBy: "created_at", fields: ["title", "product_type", "release_year", "price_kes", "synopsis", "genres", "poster_path", "trailer_url", "rights_confirmed", "is_test_only", "is_published", "created_at"] },
  "movie-requests": { title: "Movie requests", description: "Customer movie requests submitted from signed-in Venus accounts. Review the requested title and details, then follow up with the customer.", table: "movie_shop_enquiries", orderBy: "created_at", fields: ["product_title", "customer_name", "customer_email", "customer_phone", "message", "status", "admin_notes", "created_at"] },
  messages: { title: "Visitor and customer messages", description: "Review incoming support messages and customer enquiries.", table: "visitor_messages", orderBy: "created_at", fields: ["name", "email", "subject", "message", "status", "created_at"] },
  verifications: { title: "Freelancer identity checks", description: "Review submitted freelancer verification records. Private identity-document storage paths are not displayed.", table: "freelancer_applications", orderBy: "submitted_at", fields: ["user_id", "phone", "county", "experience_summary", "portfolio_url", "submitted_at", "updated_at"] },
  careers: { title: "Career applications", description: "Review Venus career applications and interview requests.", table: "career_applications", orderBy: "submitted_at", fields: ["id", "role_title", "role_slug", "application_type", "applicant_email", "application_status", "meeting_status", "preferred_meeting_at", "confirmed_meeting_at", "meeting_link", "founder_note", "submitted_at"] },
  notifications: { title: "Admin notifications", description: "Review alerts addressed to your signed-in admin account.", table: "admin_notifications", orderBy: "created_at", fields: ["id", "title", "event_type", "message", "entity_type", "created_at", "read_at"] },
  profile: { title: "Admin profile", description: "Review the profile associated with your current Venus admin sign-in.", table: "profiles", fields: ["first_name", "last_name", "account_type", "created_at", "updated_at"] },
};

const PATHS: Record<string, ModuleKey> = {
  "/admin/saas/contracts": "contracts",
  "/admin/saas/jobs": "jobs",
  "/admin/saas/freelancers": "freelancers",
  "/admin/saas/clients": "clients",
  "/admin/saas/movie-shop": "movie-shop",
  "/admin/saas/movie-requests": "movie-requests",
  "/admin/saas/messages": "messages",
  "/admin/saas/verifications": "verifications",
  "/admin/saas/careers": "careers",
  "/admin/saas/notifications": "notifications",
  "/admin/saas/profile": "profile",
};

function displayValue(value: unknown, key: string): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(String).join(", ");
  if (typeof value === "object") return "Details available";
  if (/(^|_)(created_at|updated_at|submitted_at|read_at)$/.test(key)) {
    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
  }
  if (key === "amount_kes" || key === "budget_kes") return `KES ${Number(value).toLocaleString()}`;
  return String(value);
}

function JobAttachmentLinks({ value }: { value: unknown }) {
  const [links, setLinks] = useState<Array<{ name: string; url: string }> | null>(null);
  useEffect(() => {
    let active = true;
    const attachments = Array.isArray(value) ? value.filter((item): item is { name?: string; path?: string } => Boolean(item && typeof item === "object" && typeof (item as { path?: unknown }).path === "string")) : [];
    if (!attachments.length) { setLinks([]); return () => { active = false; }; }
    void (async () => {
      const client = await getSupabase();
      const results = await Promise.all(attachments.map(async (item) => {
        const { data, error } = await client.storage.from("job-attachments").createSignedUrl(item.path!, 3600);
        return !error && data?.signedUrl ? { name: item.name || "Project attachment", url: data.signedUrl } : null;
      }));
      if (active) setLinks(results.filter((item): item is { name: string; url: string } => item !== null));
    })();
    return () => { active = false; };
  }, [value]);
  if (links === null) return <span className="text-mut">Preparing secure links…</span>;
  if (!links.length) return <span className="text-mut">No attachments</span>;
  return <ul className="mt-1 grid gap-1">{links.map((item) => <li key={item.url}><a href={item.url} target="_blank" rel="noreferrer" className="font-medium text-link underline">{item.name}</a></li>)}</ul>;
}

function visibleFields(row: Row, configured: string[]): string[] {
  const available = configured.filter((field) => field in row);
  return available.length ? available : Object.keys(row).filter((field) => !/(token|secret|password|document_path|resume_path|storage_path|raw_payload|metadata|host_key)/i.test(field)).slice(0, 8);
}


function OwnerActions({ moduleKey, row, onChanged }: { moduleKey: ModuleKey; row: Row; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const run = async (task: () => Promise<void>, success: string) => {
    if (busy) return;
    setBusy(true); setNotice(null);
    try { await task(); setNotice(success); onChanged(); }
    catch (cause) { setNotice(cause instanceof Error ? cause.message : "The action could not be completed."); }
    finally { setBusy(false); }
  };
  const id = String(row.id ?? "");
  const userId = String(row.user_id ?? "");
  const statusUpdate = async (table: string, recordId: string, status: string, extra: Row = {}) => {
    const client = await getSupabase();
    const { data, error } = await client.from(table).update({ status, ...extra }).eq("id", recordId).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("No record was changed. Refresh and check your access.");
  };
  const button = (label: string, task: () => Promise<void>, success: string, danger = false) =>
    <Button key={label} type="button" size="sm" variant={danger ? "danger" : "secondary"} disabled={busy} onClick={() => void run(task, success)}>{busy ? "Saving…" : label}</Button>;
  let actions: ReactNode = null;
  if (moduleKey === "jobs" && id) {
    const status = String(row.status ?? "");
    actions = <>{status !== "open" ? button("Publish job", () => statusUpdate("jobs", id, "open"), "Job published.") : null}{status !== "closed" ? button("Close job", () => statusUpdate("jobs", id, "closed"), "Job closed.") : null}{status !== "draft" ? button("Return to draft", () => statusUpdate("jobs", id, "draft"), "Job returned to draft.") : null}</>;
  } else if (moduleKey === "contracts" && id) {
    const status = String(row.status ?? "");
    actions = <>{status === "pending" ? button("Activate", () => statusUpdate("contracts", id, "active"), "Contract activated.") : null}{status === "active" ? button("Mark completed", () => statusUpdate("contracts", id, "completed"), "Contract marked completed.") : null}{["pending", "active"].includes(status) ? button("Flag dispute", () => statusUpdate("contracts", id, "disputed"), "Contract flagged as disputed.", true) : null}{["pending", "active"].includes(status) ? button("Cancel", () => statusUpdate("contracts", id, "cancelled"), "Contract cancelled.", true) : null}</>;
  } else if (moduleKey === "messages" && id) {
    const status = String(row.status ?? "new");
    actions = <>{status === "new" ? button("Mark read", () => statusUpdate("visitor_messages", id, "read"), "Message marked read.") : null}{status !== "archived" ? button("Archive", () => statusUpdate("visitor_messages", id, "archived"), "Message archived.") : null}{status === "archived" ? button("Restore", () => statusUpdate("visitor_messages", id, "read"), "Message restored.") : null}</>;
  } else if (moduleKey === "careers" && id) {
    const status = String(row.application_status ?? "pending");
    actions = <>{(["under_review", "shortlisted", "accepted", "rejected"] as const).filter(next => next !== status).map(next => button(next.replace("_", " "), async () => {
      const client = await getSupabase();
      const { data: authData, error: authError } = await client.auth.getUser();
      if (authError || !authData.user) throw authError ?? new Error("Your admin session has expired.");
      const { data, error } = await client.from("career_applications").update({ application_status: next, reviewed_by: authData.user.id }).eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("The application was not updated.");
    }, `Application marked ${next.replace("_", " ")}.`, next === "rejected"))}</>;
  } else if (moduleKey === "notifications" && id && !row.read_at) {
    actions = button("Mark read", async () => {
      const client = await getSupabase();
      const { data: authData, error: authError } = await client.auth.getUser();
      if (authError || !authData.user) throw authError ?? new Error("Your admin session has expired.");
      const { data, error } = await client.from("admin_notifications").update({ read_at: new Date().toISOString() }).eq("id", id).eq("admin_user_id", authData.user.id).is("read_at", null).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Notification was already read or is not assigned to your account.");
    }, "Notification marked read.");
  } else if ((moduleKey === "freelancers" || moduleKey === "verifications") && userId) {
    const current = String(row.verification_status ?? "pending");
    actions = <>{current !== "verified" ? button("Verify", async () => {
      const client = await getSupabase();
      const { data, error } = await client.from("account_status").update({ verification_status: "verified", review_note: null }).eq("user_id", userId).select("user_id");
      if (error) throw error;
      if (!data?.length) throw new Error("Verification status was not changed.");
    }, "Freelancer verified.") : null}{current !== "rejected" ? button("Reject verification", async () => {
      const note = window.prompt("Optional rejection reason (maximum 500 characters):") ?? "";
      if (note.length > 500) throw new Error("The note must be 500 characters or fewer.");
      const client = await getSupabase();
      const { data, error } = await client.from("account_status").update({ verification_status: "rejected", review_note: note.trim() || null }).eq("user_id", userId).select("user_id");
      if (error) throw error;
      if (!data?.length) throw new Error("Verification status was not changed.");
    }, "Verification rejected.", true) : null}</>;
  } else if (moduleKey === "clients" && userId) {
    actions = button(row.is_suspended ? "Reactivate account" : "Suspend account", async () => {
      const next = !Boolean(row.is_suspended);
      if (next && !window.confirm("Suspend this client account? The client may lose access to Venus services.")) return;
      const client = await getSupabase();
      const { data, error } = await client.from("account_status").update({ is_suspended: next }).eq("user_id", userId).select("user_id");
      if (error) throw error;
      if (!data?.length) throw new Error("Account status was not changed.");
    }, row.is_suspended ? "Client account reactivated." : "Client account suspended.", !row.is_suspended);
  }
  if (!actions) return null;
  return <RequireOwner><div className="mt-4 border-t border-line pt-3"><div className="flex flex-wrap gap-2">{actions}</div>{notice ? <p role="status" className="mt-2 text-xs text-mut">{notice}</p> : null}<p className="mt-2 text-[11px] text-mut">Owner-only controls; Supabase row-level security remains authoritative.</p></div></RequireOwner>;
}

export default function OperationsPage() {
  const { pathname } = useRouter();
  const moduleKey = PATHS[pathname] ?? "contracts";
  const config = MODULES[moduleKey];
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        let result: Row[] = [];
        if (moduleKey === "freelancers" || moduleKey === "clients") {
          const users = await getUserDirectory("", 300);
          const wanted = moduleKey === "freelancers" ? "freelancer" : "client";
          result = (users as DirectoryUser[]).filter((user) => String((user as unknown as Row).account_type ?? "") === wanted) as unknown as Row[];
        } else {
          const client = await getSupabase();
          let query = client.from(config.table ?? "profiles").select("*");
          if (config.orderBy) query = query.order(config.orderBy, { ascending: false });
          query = query.limit(200);
          if (moduleKey === "profile") {
            const { data: authData, error: authError } = await client.auth.getUser();
            if (authError) throw authError;
            if (!authData.user) throw new Error("Your admin session could not be verified.");
            query = query.eq("id", authData.user.id);
          }
          const { data, error: queryError } = await query;
          if (queryError) throw queryError;
          result = (data ?? []) as unknown as Row[];
          if (moduleKey === "verifications" && result.length) {
            const userIds = result.map((row) => String(row.user_id ?? "")).filter(Boolean);
            const { data: statuses, error: statusError } = await client.from("account_status").select("user_id,verification_status,is_suspended,review_note").in("user_id", userIds);
            if (statusError) throw statusError;
            const byUser = new Map((statuses ?? []).map((status) => [status.user_id, status]));
            result = result.map((row) => ({ ...row, ...(byUser.get(String(row.user_id ?? "")) ?? {}) }));
          }
        }
        if (current) setRows(result);
      } catch (cause) {
        if (current) setError(cause instanceof Error ? cause.message : "The records could not be loaded.");
      } finally {
        if (current) setLoading(false);
      }
    }
    void load();
    return () => { current = false; };
  }, [moduleKey, config, reload]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) => JSON.stringify(row).toLowerCase().includes(term));
  }, [rows, search]);

  const content = (
    <section className="grid gap-5">
      <PageHeader eyebrow="SaaS workspace · Operations" title={config.title} description={config.description} />
      <Card>
        <CardContent className="grid gap-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${config.title.toLowerCase()}…`} aria-label={`Search ${config.title}`} />
            </div>
            <Button type="button" variant="secondary" onClick={() => setReload((value) => value + 1)} disabled={loading}>Refresh</Button>
            <Badge>{filtered.length} records</Badge>
          </div>
          {loading ? <p className="py-8 text-center text-sm text-mut">Loading operational records…</p> : null}
          {error ? <div role="alert" className="rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm text-danger">{error}</div> : null}
          {!loading && !error && filtered.length === 0 ? <div className="py-10 text-center text-sm text-mut">{search ? "No records match your search." : "No records are available yet."}</div> : null}
          {!loading && !error && filtered.length > 0 ? (
            <div className="grid gap-3">
              {filtered.map((row, index) => {
                const fields = visibleFields(row, config.fields);
                const identity = String(row.id ?? row.user_id ?? row.email ?? row.title ?? index);
                return (
                  <article key={identity} className="rounded-xl border border-line bg-card p-4">
                    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                      {fields.map((field) => (
                        <div key={field} className="min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-mut">{field.replaceAll("_", " ")}</p>
                          <p className="mt-1 break-words text-sm text-ink">{field === "attachments" ? <JobAttachmentLinks value={row[field]} /> : displayValue(row[field], field)}</p>
                        </div>
                      ))}
                    </div>
                    <OwnerActions moduleKey={moduleKey} row={row} onChanged={() => setReload((value) => value + 1)} />
                  </article>
                );
              })}
            </div>
          ) : null}
          <p className="text-xs text-mut">Records are loaded through the existing authenticated Supabase access policies. Sensitive document paths and credential fields are not displayed.</p>
        </CardContent>
      </Card>
    </section>
  );

  if (moduleKey === "movie-shop" || moduleKey === "movie-requests" || moduleKey === "profile") return <RequireOwner>{content}</RequireOwner>;
  const permission = moduleKey === "freelancers" || moduleKey === "clients" ? ["users.view", "operations.manage"] as const : ["operations.manage"] as const;
  return <RequirePermission anyOf={[...permission]}>{content}</RequirePermission>;
}
