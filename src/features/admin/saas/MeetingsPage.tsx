import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { StatTile } from "@/components/dashboard";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  IconRefresh,
  IconSearch,
  IconVideo,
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
  useToast,
  type BadgeTone,
} from "@/components/ui";
import {
  controlMeetingAsAdmin,
  endMeetingAsAdmin,
  getMeetingDetail,
  listMeetings,
  startMeetingAsAdmin,
  type AdminMeeting,
  type AdminMeetingDetail,
  type AdminMeetingParticipant,
  type MeetingStatus,
} from "@/lib/admin-api";
import { buildCsv, downloadCsv } from "../shared/csv";
import { toUserError } from "@/lib/errors";
import { formatDateTime, formatNumber, relativeTime } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RequirePermission } from "../shared/access";

type StatusFilter = MeetingStatus | "all";

const FILTERS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "active", label: "Live" },
  { value: "scheduled", label: "Scheduled" },
  { value: "ended", label: "Ended" },
  { value: "expired", label: "Expired" },
];

const STATUS: Record<MeetingStatus, { label: string; tone: BadgeTone }> = {
  active: { label: "Live", tone: "success" },
  scheduled: { label: "Scheduled", tone: "accent" },
  ended: { label: "Ended", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
};

const PARTICIPANT_STATE: Record<AdminMeetingParticipant["state"], { label: string; tone: BadgeTone }> = {
  admitted: { label: "In room", tone: "success" },
  waiting: { label: "In lobby", tone: "warning" },
  left: { label: "Left", tone: "neutral" },
  removed: { label: "Removed", tone: "danger" },
};

const PLAN_LABEL: Record<AdminMeeting["billing_plan"], string> = { none: "Free", prepaid: "Prepaid", metered: "Pay as you go" };

const LIMIT = 200;

function money(minor: number, currency: string): string {
  return `${currency} ${(Number(minor || 0) / 100).toFixed(2)}`;
}

function durationLabel(hours: number | null): string {
  const minutes = Math.round(Number(hours ?? 0) * 60);
  return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes} min`;
}

function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const isOpen = (status: MeetingStatus) => status === "active" || status === "scheduled";

function exportMeetingRows(rows: AdminMeeting[]) {
  const records = rows.map((meeting) => ({
    code: meeting.code, title: meeting.title, status: meeting.status, host_email: meeting.host_email,
    admitted: meeting.admitted, waiting: meeting.waiting, capacity: meeting.capacity,
    billing_plan: meeting.billing_plan, amount: Number(meeting.billing_amount_minor || 0) / 100,
    currency: meeting.billing_currency, payment_status: meeting.payment_status,
    created_at: meeting.created_at, started_at: meeting.started_at, ended_at: meeting.ended_at,
  }));
  const csv = buildCsv(records, [
    { key: "code", label: "Meeting code" }, { key: "title", label: "Meeting title" },
    { key: "status", label: "Status" }, { key: "host_email", label: "Host email" },
    { key: "admitted", label: "Admitted", kind: "number" }, { key: "waiting", label: "Waiting", kind: "number" },
    { key: "capacity", label: "Capacity", kind: "number" }, { key: "billing_plan", label: "Billing plan" },
    { key: "amount", label: "Amount", kind: "number" }, { key: "currency", label: "Currency" },
    { key: "payment_status", label: "Payment status" }, { key: "created_at", label: "Created", kind: "timestamp" },
    { key: "started_at", label: "Started", kind: "timestamp" }, { key: "ended_at", label: "Ended", kind: "timestamp" },
  ]);
  downloadCsv(`venus-meetings-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

function exportAttendance(meeting: AdminMeetingDetail) {
  const records = meeting.participants.map((person) => ({
    name: person.display_name, role: person.role, email: person.email, guest_account: person.guest_account,
    state: person.state, joined_at: person.joined_at, last_seen_at: person.last_seen_at, left_at: person.left_at,
  }));
  const csv = buildCsv(records, [
    { key: "name", label: "Participant" }, { key: "role", label: "Role" }, { key: "email", label: "Email" },
    { key: "guest_account", label: "Guest account" }, { key: "state", label: "Attendance state" },
    { key: "joined_at", label: "Joined", kind: "timestamp" }, { key: "last_seen_at", label: "Last seen", kind: "timestamp" },
    { key: "left_at", label: "Left", kind: "timestamp" },
  ]);
  downloadCsv(`venus-meeting-${meeting.code}-attendance.csv`, csv);
}

export default function MeetingsPage() {
  return (
    <RequirePermission anyOf={["meetings.manage"]}>
      <Meetings />
    </RequirePermission>
  );
}

function Meetings() {
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const meetings = useAsync(() => listMeetings({ status: filter, search, limit: LIMIT }), [filter, search]);
  const rows = meetings.data ?? [];

  const totals = useMemo(
    () => ({
      live: rows.filter((m) => m.status === "active").length,
      scheduled: rows.filter((m) => m.status === "scheduled").length,
      inRoom: rows.filter((m) => isOpen(m.status)).reduce((sum, m) => sum + m.admitted, 0),
      waiting: rows.filter((m) => isOpen(m.status)).reduce((sum, m) => sum + m.waiting, 0),
    }),
    [rows],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSearch(draft.trim().slice(0, 120));
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="SaaS workspace"
        title="Virtual meetings"
        description="Every Host Meeting room on Venus: who is hosting, who is in the room or waiting in the lobby, and what was paid. Chat messages and meeting passwords are never shown here."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => exportMeetingRows(rows)} disabled={rows.length === 0}>Export CSV</Button>
            <Button variant="secondary" size="sm" onClick={meetings.reload} loading={meetings.loading && Boolean(meetings.data)}>
              <IconRefresh size={16} />
              Refresh
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Live meetings" value={formatNumber(totals.live)} />
        <StatTile label="Scheduled" value={formatNumber(totals.scheduled)} />
        <StatTile label="People in open rooms" value={formatNumber(totals.inRoom)} />
        <StatTile label="Waiting in lobbies" value={formatNumber(totals.waiting)} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <form onSubmit={submit} role="search" className="flex w-full max-w-md gap-2">
          <label htmlFor="meeting-search" className="sr-only">
            Search by meeting code, title or host email
          </label>
          <Input
            id="meeting-search"
            type="search"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Search code, title or host email"
            maxLength={120}
          />
          <Button type="submit" variant="secondary">
            <IconSearch size={16} />
            Search
          </Button>
        </form>
        <Segmented label="Filter by status" value={filter} options={FILTERS} onChange={setFilter} />
      </div>

      {meetings.error ? (
        <ErrorState error={meetings.error} onRetry={meetings.reload} />
      ) : !meetings.data && meetings.loading ? (
        <LoadingBlock label="Loading meetings" rows={5} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<IconVideo size={22} />} title={search || filter !== "all" ? "No meetings match" : "No meetings yet"}>
          {search || filter !== "all" ? "Try another status or search." : "Meetings appear here once someone hosts one."}
        </EmptyState>
      ) : (
        <>
          <p className="text-sm text-mut">
            Showing {formatNumber(rows.length)} meeting{rows.length === 1 ? "" : "s"}
            {rows.length >= LIMIT ? `. Only the ${LIMIT} newest are loaded; search to narrow the list.` : "."}
          </p>
          <Table caption="Host Meeting rooms">
            <THead>
              <TR>
                <TH>Meeting</TH>
                <TH>Host</TH>
                <TH>Status</TH>
                <TH>People</TH>
                <TH>Billing</TH>
                <TH>Created</TH>
                <TH>
                  <span className="sr-only">Actions</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((meeting) => (
                <TR key={meeting.id}>
                  <TD>
                    <p className="font-medium text-ink">{meeting.title}</p>
                    <p className="font-mono text-xs text-mut">{meeting.code}</p>
                  </TD>
                  <TD>
                    <p className="text-ink">{meeting.host_name || "Guest host"}</p>
                    <p className="break-all text-xs text-mut">{meeting.host_email ?? "No email"}</p>
                  </TD>
                  <TD>
                    <Badge tone={STATUS[meeting.status].tone}>{STATUS[meeting.status].label}</Badge>
                  </TD>
                  <TD className="whitespace-nowrap text-sm text-mut">
                    {meeting.admitted}/{meeting.capacity} in room
                    {meeting.waiting ? <span className="block text-xs text-ink">{meeting.waiting} waiting</span> : null}
                  </TD>
                  <TD className="whitespace-nowrap text-sm text-mut">
                    {PLAN_LABEL[meeting.billing_plan]}
                    {meeting.billing_plan !== "none" ? (
                      <span className="block text-xs">
                        {money(meeting.billing_amount_minor, meeting.billing_currency)}
                        {meeting.payment_status ? ` · ${meeting.payment_status.replace("_", " ")}` : ""}
                      </span>
                    ) : null}
                  </TD>
                  <TD className="whitespace-nowrap text-mut">{relativeTime(meeting.created_at)}</TD>
                  <TD>
                    <Button variant="secondary" size="sm" onClick={() => setSelected(meeting.id)}>
                      Manage
                    </Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </>
      )}

      {selected ? (
        <MeetingDialog
          meetingId={selected}
          onClose={() => setSelected(null)}
          onChanged={meetings.reload}
        />
      ) : null}
    </div>
  );
}

function MeetingDialog({ meetingId, onClose, onChanged }: { meetingId: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const detail = useAsync(() => getMeetingDetail(meetingId), [meetingId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);

  const run = async (key: string, task: () => Promise<unknown>, success: string) => {
    setBusy(key);
    setFailure(null);
    try {
      const result = await task();
      if (result && typeof result === "object" && "paymentUrl" in result && typeof (result as { paymentUrl?: unknown }).paymentUrl === "string") {
        setPaymentUrl((result as { paymentUrl: string }).paymentUrl);
      }
      toast(success, "success");
      detail.reload();
      onChanged();
    } catch (error) {
      setFailure(toUserError(error).message);
    } finally {
      setBusy(null);
      setConfirmEnd(false);
    }
  };

  const meeting: AdminMeetingDetail | undefined = detail.data;
  const open = meeting ? isOpen(meeting.status) : false;

  return (
    <Dialog
      open
      onClose={onClose}
      title={meeting ? meeting.title : "Meeting"}
      description={meeting ? `Code ${meeting.code} · hosted by ${meeting.host_email ?? "a guest account"}` : undefined}
      className="max-w-3xl"
      footer={
        meeting && open ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {meeting.status === "scheduled" ? (
              <Button size="sm" loading={busy === "start"} disabled={busy !== null}
                onClick={() => void run("start", () => startMeetingAsAdmin(meeting.id), "Meeting started.")}>
                Start meeting
              </Button>
            ) : null}
            {confirmEnd ? (
              <>
                <span className="text-sm text-mut">End this meeting for everyone now?</span>
                <Button variant="ghost" size="sm" onClick={() => setConfirmEnd(false)} disabled={busy !== null}>Cancel</Button>
                <Button variant="danger" size="sm" loading={busy === "end"}
                  onClick={() => void run("end", () => endMeetingAsAdmin(meeting.id), "Meeting ended. Everyone in the room was notified.")}>
                  Yes, end meeting
                </Button>
              </>
            ) : (
              <Button variant="danger" size="sm" onClick={() => setConfirmEnd(true)} disabled={busy !== null}>End meeting</Button>
            )}
          </div>
        ) : undefined
      }
    >
      {detail.error ? (
        <ErrorState error={detail.error} onRetry={detail.reload} />
      ) : !meeting ? (
        <LoadingBlock label="Loading meeting" rows={4} />
      ) : (
        <div className="grid gap-5">
          {failure ? (
            <Alert tone="danger" title="That did not work">
              {failure}
            </Alert>
          ) : null}

          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <Fact label="Status">
              <Badge tone={STATUS[meeting.status].tone}>{STATUS[meeting.status].label}</Badge>
            </Fact>
            <Fact label="Created">{formatDateTime(meeting.created_at)}</Fact>
            <Fact label="Started">{meeting.started_at ? formatDateTime(meeting.started_at) : "Not yet"}</Fact>
            <Fact label={meeting.ended_at ? "Ended" : "Scheduled end"}>
              {meeting.ended_at ? formatDateTime(meeting.ended_at) : meeting.ends_at ? formatDateTime(meeting.ends_at) : "None"}
            </Fact>
            <Fact label="Capacity">{meeting.capacity} seats</Fact>
            <Fact label="Lobby">{meeting.lobby ? "On" : "Off"}</Fact>
            <Fact label="Billing">
              {PLAN_LABEL[meeting.billing_plan]}
              {meeting.billing_plan !== "none" ? ` · ${money(meeting.billing_amount_minor, meeting.billing_currency)}` : ""}
            </Fact>
            <Fact label="Chat messages">{formatNumber(meeting.chat_messages)}</Fact>
          </dl>

          {paymentUrl ? (
            <Alert tone="success" title="Metered meeting checkout">
              The meeting has ended. <a className="font-semibold underline underline-offset-4" href={paymentUrl} target="_blank" rel="noreferrer">Open Paystack checkout</a> to review the final charge.
            </Alert>
          ) : null}

          {meeting.status === "active" ? (
            <section className="rounded-2xl border border-line bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Live room controls</h3>
                  <p className="mt-0.5 text-xs text-mut">These controls notify connected participants immediately.</p>
                </div>
                <Badge tone="success">Live</Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {meeting.participants.some((person) => person.state === "waiting") ? (
                  <Button size="sm" variant="secondary" disabled={busy !== null} loading={busy === "admitAll"}
                    onClick={() => void run("admitAll", () => controlMeetingAsAdmin(meeting.id, "admitAll"), "All waiting participants were admitted.")}>
                    Admit everyone waiting
                  </Button>
                ) : null}
                <Button size="sm" variant="secondary" disabled={busy !== null} loading={busy === "muteAll"}
                  onClick={() => void run("muteAll", () => controlMeetingAsAdmin(meeting.id, "muteAll"), "Mute command sent to everyone.")}>Mute everyone</Button>
                <Button size="sm" variant="secondary" disabled={busy !== null} loading={busy === "lowerHands"}
                  onClick={() => void run("lowerHands", () => controlMeetingAsAdmin(meeting.id, "lowerHands"), "All raised hands were lowered.")}>Lower all hands</Button>
                <Button size="sm" variant="secondary" disabled={busy !== null} loading={busy === "inPerson"}
                  onClick={() => void run("inPerson", () => controlMeetingAsAdmin(meeting.id, "inPerson", { on: !meeting.in_person }), meeting.in_person ? "In-person mode disabled." : "In-person mode enabled.")}>
                  {meeting.in_person ? "Turn off in-person mode" : "Turn on in-person mode"}
                </Button>
              </div>
              <p className="mt-2 text-xs text-mut">In-person mode: {meeting.in_person ? "On — device speakers are disabled." : "Off."}</p>
            </section>
          ) : null}

          <section>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">People ({meeting.participants.length})</h3>
              <Button size="sm" variant="secondary" onClick={() => exportAttendance(meeting)} disabled={meeting.participants.length === 0}>Export attendance CSV</Button>
            </div>
            {meeting.participants.length === 0 ? (
              <p className="text-sm text-mut">Nobody has joined yet.</p>
            ) : (
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {meeting.participants.map((person) => (
                  <li key={person.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink">
                        {person.display_name} {person.role === "host" ? <Badge tone="accent">Host</Badge> : null}
                      </p>
                      <p className="break-all text-xs text-mut">
                        {person.guest_account ? "Guest (no Venus account)" : person.email ?? "No email"} · joined {relativeTime(person.joined_at)}
                      </p>
                    </div>
                    <Badge tone={PARTICIPANT_STATE[person.state].tone}>{PARTICIPANT_STATE[person.state].label}</Badge>
                    {person.role === "guest" && person.state === "waiting" ? (
                      <div className="flex gap-1">
                        <Button size="sm" loading={busy === `admit:${person.id}`} disabled={busy !== null && busy !== `admit:${person.id}`}
                          onClick={() => void run(`admit:${person.id}`, () => controlMeetingAsAdmin(meeting.id, "admit", { participantId: person.id }), `${person.display_name} was admitted.`)}>Admit</Button>
                        <Button size="sm" variant="ghost" loading={busy === `reject:${person.id}`} disabled={busy !== null && busy !== `reject:${person.id}`}
                          onClick={() => void run(`reject:${person.id}`, () => controlMeetingAsAdmin(meeting.id, "reject", { participantId: person.id }), `${person.display_name}'s request was rejected.`)}>Reject</Button>
                      </div>
                    ) : person.role === "guest" && person.state === "admitted" ? (
                      <Button variant="ghost" size="sm" loading={busy === `remove:${person.id}`} disabled={busy !== null && busy !== `remove:${person.id}`}
                        onClick={() => void run(`remove:${person.id}`, () => controlMeetingAsAdmin(meeting.id, "remove", { participantId: person.id }), `${person.display_name} was removed from the meeting.`)}>Remove</Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {meeting.payments.length ? (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-ink">Payments</h3>
              <ul className="divide-y divide-line rounded-2xl border border-line text-sm">
                {meeting.payments.map((payment) => (
                  <li key={payment.reference} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-ink">
                        {money(payment.amount_minor, payment.currency)} · {payment.plan === "prepaid" ? `Prepaid ${durationLabel(payment.hours)}` : "Pay as you go"}
                      </p>
                      <p className="break-all text-xs text-mut">
                        {payment.customer_email} · ref {payment.reference} · {formatDateTime(payment.created_at)}
                      </p>
                    </div>
                    <Badge tone={payment.status === "paid" || payment.status === "consumed" ? "success" : payment.status === "pending" ? "warning" : "danger"}>
                      {payment.status.replace("_", " ")}
                    </Badge>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {meeting.audit.length ? (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-ink">Administrative action history</h3>
              <ul className="divide-y divide-line rounded-2xl border border-line text-sm">
                {meeting.audit.map((entry, index) => (
                  <li key={`${entry.created_at}:${entry.action}:${index}`} className="flex flex-wrap items-start gap-2 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink">{entry.action.replace(/^ADMIN_/, "").replace(/_/g, " ").toLowerCase()}</p>
                      <p className="text-xs text-mut">{entry.actor_email ?? "Venus administrator"} · {formatDateTime(entry.created_at)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {meeting.files.length ? (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-ink">Shared files</h3>
              <ul className="divide-y divide-line rounded-2xl border border-line text-sm">
                {meeting.files.map((file) => (
                  <li key={file.id} className="px-4 py-3">
                    <p className="break-all text-ink">{file.file_name}</p>
                    <p className="text-xs text-mut">
                      {fileSize(file.size_bytes)} · shared by {file.uploaded_by ?? "a participant"} · {formatDateTime(file.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-mut">{label}</dt>
      <dd className="mt-0.5 text-ink">{children}</dd>
    </div>
  );
}
