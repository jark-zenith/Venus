import { useMemo, useState, type FormEvent } from "react";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  IconDownload,
  IconSearch,
  IconUsers,
  Input,
  LoadingBlock,
  PageHeader,
  Segmented,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { getUserDirectory, type DirectoryUser } from "@/lib/admin-api";
import { formatDate, formatNumber, relativeTime } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RequirePermission } from "../shared/access";
import { accountTypeLabels } from "../shared/labels";
import { buildCsv, downloadCsv } from "../shared/csv";

type TypeFilter = "all" | "client" | "freelancer" | "none" | "team";

const FILTERS: ReadonlyArray<{ value: TypeFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "client", label: "Clients" },
  { value: "freelancer", label: "Freelancers" },
  { value: "none", label: "Not chosen" },
  { value: "team", label: "Owners and staff" },
];

const LIMIT = 200;

function matches(user: DirectoryUser, filter: TypeFilter): boolean {
  switch (filter) {
    case "client":
      return user.account_type === "client";
    case "freelancer":
      return user.account_type === "freelancer";
    case "none":
      return !user.account_type;
    case "team":
      return user.is_owner || user.is_staff;
    default:
      return true;
  }
}

function fullName(user: DirectoryUser): string {
  return [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
}

export default function UsersPage() {
  return (
    <RequirePermission anyOf={["users.view"]}>
      <Users />
    </RequirePermission>
  );
}

function Users() {
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<TypeFilter>("all");
  const directory = useAsync(() => getUserDirectory(search, LIMIT), [search]);
  const rows = useMemo(() => (directory.data ?? []).filter((user) => matches(user, filter)), [directory.data, filter]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSearch(draft.trim().slice(0, 120));
  };

  const exportCsv = () => {
    downloadCsv(
      `venus-users${search ? `-${search}` : ""}.csv`,
      buildCsv(
        rows.map((user) => ({ ...user, name: fullName(user), role: user.is_owner ? "owner" : user.is_staff ? "staff" : "" })),
        [
          { key: "name", label: "Name" },
          { key: "email", label: "Email" },
          { key: "account_type", label: "Account type" },
          { key: "role", label: "Venus role" },
          { key: "verification_status", label: "Verification" },
          { key: "is_suspended", label: "Suspended" },
          { key: "company_name", label: "Company" },
          { key: "headline", label: "Freelancer headline" },
          { key: "created_at", label: "Joined", kind: "timestamp" },
          { key: "last_sign_in_at", label: "Last sign-in", kind: "timestamp" },
        ],
      ),
    );
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Business analytics"
        title="Users"
        description="Venus accounts with the operational details needed for support and verification. Payment details and documents are never shown here."
        actions={
          <Button variant="secondary" size="sm" onClick={exportCsv} disabled={rows.length === 0}>
            <IconDownload size={16} />
            Export CSV
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <form onSubmit={submit} role="search" className="flex w-full max-w-md gap-2">
          <label htmlFor="user-search" className="sr-only">
            Search by name, email or company
          </label>
          <Input
            id="user-search"
            type="search"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Search name, email or company"
            maxLength={120}
          />
          <Button type="submit" variant="secondary" loading={directory.loading && Boolean(directory.data)}>
            <IconSearch size={16} />
            Search
          </Button>
        </form>
        <Segmented label="Filter by account type" value={filter} options={FILTERS} onChange={setFilter} />
      </div>

      {directory.error ? (
        <ErrorState error={directory.error} onRetry={directory.reload} />
      ) : !directory.data && directory.loading ? (
        <LoadingBlock label="Loading accounts" rows={5} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<IconUsers size={22} />} title={search ? "No accounts match this search" : "No accounts to show"}>
          {search ? "Try a different name, email address or company." : "Accounts appear here once people sign up."}
        </EmptyState>
      ) : (
        <>
          <p className="text-sm text-mut">
            Showing {formatNumber(rows.length)} account{rows.length === 1 ? "" : "s"}
            {(directory.data?.length ?? 0) >= LIMIT ? `. Only the ${LIMIT} newest matches are loaded; search to narrow the list.` : "."}
          </p>
          <Table caption="Venus accounts">
            <THead>
              <TR>
                <TH>Account</TH>
                <TH>Type</TH>
                <TH>Status</TH>
                <TH>Details</TH>
                <TH>Joined</TH>
                <TH>Last sign-in</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((user) => (
                <TR key={user.user_id}>
                  <TD>
                    <p className="font-medium text-ink">{fullName(user) || "Name not set"}</p>
                    <p className="break-all text-xs text-mut">{user.email ?? "—"}</p>
                  </TD>
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      {user.account_type ? <Badge>{accountTypeLabels[user.account_type] ?? user.account_type}</Badge> : <Badge tone="neutral">Not chosen</Badge>}
                      {user.is_owner ? <Badge tone="accent">Owner</Badge> : user.is_staff ? <Badge tone="accent">Staff</Badge> : null}
                    </div>
                  </TD>
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      {user.is_suspended ? <Badge tone="danger">Suspended</Badge> : <Badge tone="success">Active</Badge>}
                      {user.account_type === "freelancer" && user.verification_status ? (
                        <Badge tone={user.verification_status === "verified" ? "success" : user.verification_status === "rejected" ? "danger" : "warning"}>
                          {user.verification_status === "verified" ? "Verified" : user.verification_status === "rejected" ? "Not verified" : "Verification pending"}
                        </Badge>
                      ) : null}
                    </div>
                  </TD>
                  <TD className="max-w-[16rem] text-sm text-mut">{user.company_name || user.headline || "—"}</TD>
                  <TD className="whitespace-nowrap text-mut">{formatDate(user.created_at)}</TD>
                  <TD className="whitespace-nowrap text-mut">{user.last_sign_in_at ? relativeTime(user.last_sign_in_at) : "Never"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </>
      )}
    </div>
  );
}
