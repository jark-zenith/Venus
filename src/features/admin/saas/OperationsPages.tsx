import { useEffect, useMemo, useState } from "react";
import { PageHeader, Card, CardContent, Input, Button, Badge } from "@/components/ui";
import { useRouter } from "@/app/router";
import { getSupabase } from "@/lib/supabase";
import { getUserDirectory, type DirectoryUser } from "@/lib/admin-api";
import { RequireOwner, RequirePermission } from "../shared/access";

type Row = Record<string, unknown>;
type ModuleKey = "contracts" | "jobs" | "freelancers" | "clients" | "movie-shop" | "messages" | "verifications" | "careers" | "notifications" | "profile";

const MODULES: Record<ModuleKey, { title: string; description: string; table?: string; orderBy?: string; fields: string[] }> = {
  contracts: { title: "Marketplace contracts", description: "Review client and freelancer agreements, amounts and current contract states.", table: "contracts", orderBy: "created_at", fields: ["id", "job_id", "client_id", "freelancer_id", "amount_kes", "status", "created_at"] },
  jobs: { title: "Marketplace jobs", description: "Review job listings, budgets and publication status.", table: "jobs", orderBy: "created_at", fields: ["title", "category", "budget_kes", "status", "client_id", "created_at"] },
  freelancers: { title: "Freelancers", description: "Search freelancer accounts and review their professional profiles and verification state.", fields: ["first_name", "last_name", "email", "account_type", "verification_status", "headline", "skills", "location", "created_at"] },
  clients: { title: "Clients", description: "Search client accounts and inspect their account records.", fields: ["first_name", "last_name", "email", "account_type", "company", "created_at"] },
  "movie-shop": { title: "Movie Shop catalogue", description: "Review Movie Shop titles, posters and distribution rights. Sales must remain disabled until rights are confirmed.", table: "movie_shop_products", orderBy: "created_at", fields: ["title", "product_type", "category", "rights_confirmed", "is_test_only", "is_published", "created_at"] },
  messages: { title: "Visitor and customer messages", description: "Review incoming support messages and customer enquiries.", table: "visitor_messages", orderBy: "created_at", fields: ["name", "email", "subject", "message", "status", "created_at"] },
  verifications: { title: "Freelancer identity checks", description: "Review submitted freelancer verification records. Private identity-document storage paths are not displayed.", table: "freelancer_applications", orderBy: "submitted_at", fields: ["user_id", "phone", "county", "experience_summary", "portfolio_url", "submitted_at", "updated_at"] },
  careers: { title: "Career applications", description: "Review Venus career applications and interview requests.", table: "career_applications", orderBy: "created_at", fields: ["id", "role", "position", "full_name", "name", "email", "status", "created_at", "meeting_requested_at", "meeting_scheduled_at"] },
  notifications: { title: "Admin notifications", description: "Review alerts addressed to your signed-in admin account.", table: "admin_notifications", orderBy: "created_at", fields: ["title", "type", "body", "message", "entity_type", "created_at", "read_at"] },
  profile: { title: "Admin profile", description: "Review the profile associated with your current Venus admin sign-in.", table: "profiles", fields: ["first_name", "last_name", "account_type", "created_at", "updated_at"] },
};

const PATHS: Record<string, ModuleKey> = {
  "/admin/saas/contracts": "contracts",
  "/admin/saas/jobs": "jobs",
  "/admin/saas/freelancers": "freelancers",
  "/admin/saas/clients": "clients",
  "/admin/saas/movie-shop": "movie-shop",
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

function visibleFields(row: Row, configured: string[]): string[] {
  const available = configured.filter((field) => field in row);
  return available.length ? available : Object.keys(row).filter((field) => !/(token|secret|password|document_path|resume_path|storage_path|raw_payload|metadata|host_key)/i.test(field)).slice(0, 8);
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
                          <p className="mt-1 break-words text-sm text-ink">{displayValue(row[field], field)}</p>
                        </div>
                      ))}
                    </div>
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

  if (moduleKey === "movie-shop" || moduleKey === "profile") return <RequireOwner>{content}</RequireOwner>;
  const permission = moduleKey === "freelancers" || moduleKey === "clients" ? ["users.view", "operations.manage"] as const : ["operations.manage"] as const;
  return <RequirePermission anyOf={[...permission]}>{content}</RequirePermission>;
}
