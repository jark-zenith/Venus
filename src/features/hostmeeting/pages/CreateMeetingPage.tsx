import { useEffect, useState, type FormEvent } from "react";
import { Page, Breadcrumb } from "../components/Frame";
import { navigate } from "../lib/router";
import { roomById, ROOMS, floorLabel } from "../data/rooms";
import { generatePassword } from "../lib/password";
import { api, type MeetingPublic, type OpenMeetingPayment, type PaymentIntent, type PaymentsConfig } from "../lib/api";
import { PaymentPrompt, PlanPicker, type PlanChoice } from "../billing/PaymentPanel";
import { formatDurationMinutes, formatUsd, prepaidMinutesAmount, USD_PER_HOUR, MAX_PREPAID_MINUTES } from "../billing/pricing";
import { addHistory, saveHostKey, saveHostPassword } from "../lib/prefs";
import { InvitationCard, CopyButton } from "../components/Invitation";
import { PRESETS, type Atmosphere } from "../three/atmosphere";
import { MAX_MEETING_CAPACITY, MEETING_ROOM_ID } from "../lib/config";

function readSessionJson(key: string): any {
  try { return JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { return null; }
}

type MeetingDraft = {
  title: string;
  email: string;
  roomId: string;
  capacity: number;
  atmosphere: string;
  appearance: string;
  branding: string;
  lobby: boolean;
  entry: "individual" | "together";
  inPerson: boolean;
};
type PendingPayment = { reference: string; minutes: number; intentId: string };

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--hq-line)] p-3.5 hover:border-[var(--hq-mist)]/50">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full bg-[var(--hq-line)] p-0.5 transition peer-checked:bg-[var(--hq-brand)] peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--hq-brand)] [&>span]:transition peer-checked:[&>span]:translate-x-4"><span className="h-4 w-4 rounded-full bg-[var(--hq-paper)]" /></span>
      <span><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-[var(--hq-mist)]">{hint}</span></span>
    </label>
  );
}

/** The one meeting room in the Venus Tower. */
const meetingRoom = () => roomById(MEETING_ROOM_ID) ?? ROOMS[0];

export default function CreateMeetingPage() {
  const room = meetingRoom();
  const roomId = room.id;
  const [title, setTitle] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(() => generatePassword());
  const [showPw, setShowPw] = useState(true);
  const maxCapacity = Math.min(room.capacity, MAX_MEETING_CAPACITY);
  const [capacity, setCapacity] = useState(maxCapacity);
  const [atmosphere, setAtmosphere] = useState<Atmosphere>("golden");
  const [branding, setBranding] = useState("");
  const [lobby, setLobby] = useState(true);
  const [together, setTogether] = useState(false);
  const [inPerson, setInPerson] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [created, setCreated] = useState<{ meeting: MeetingPublic; hostKey: string; password: string } | null>(null);
  const [plan, setPlan] = useState<PlanChoice>({ plan: "prepaid", minutes: 60 });
  const [paymentsConfig, setPaymentsConfig] = useState<PaymentsConfig | null>(null);
  const [paying, setPaying] = useState(false);
  const [paidDraft, setPaidDraft] = useState<{ draft: MeetingDraft; pending: PendingPayment } | null>(null);
  const [resumePayment, setResumePayment] = useState<OpenMeetingPayment | null>(null);
  const [unpaidInvoice, setUnpaidInvoice] = useState<{ reference: string; amountUsd: number } | null>(null);

  const currentDraft = (): MeetingDraft => ({
    title, email, roomId, capacity, atmosphere, appearance: room.style,
    branding, lobby, entry: together ? "together" : "individual", inPerson,
  });

  const applyOpenPayment = (payment: OpenMeetingPayment) => {
    setResumePayment(payment);
    if (payment.plan === "prepaid" && payment.minutes) setPlan({ plan: "prepaid", minutes: payment.minutes });
    if (payment.plan === "metered") setPlan({ plan: "metered", minutes: 60 });
    if (payment.status === "paid" && payment.plan === "prepaid" && payment.minutes) {
      setPaidDraft({
        draft: currentDraft(),
        pending: { reference: payment.reference, minutes: payment.minutes, intentId: payment.intentId },
      });
    }
  };

  useEffect(() => {
    let live = true;
    api.config().then((c) => {
      if (!live) return;
      setPaymentsConfig(c.payments ?? null);
      if (c.payments?.providers?.mpesa !== true) setPlan((current) => current.plan === "metered" ? { plan: "prepaid", minutes: current.minutes || 60 } : current);
    }).catch(() => { if (live) setPaymentsConfig(null); });
    const rawDraft = readSessionJson("venus-hm-draft");
    if (rawDraft && typeof rawDraft === "object" && !Array.isArray(rawDraft)) {
      if (typeof rawDraft.title === "string") setTitle(rawDraft.title);
      if (typeof rawDraft.email === "string") setEmail(rawDraft.email);
      if (Number.isInteger(Number(rawDraft.capacity))) setCapacity(Math.max(2, Math.min(maxCapacity, Number(rawDraft.capacity))));
    }
    api.openPayments().then((open) => {
      if (!live) return;
      if (open.unpaidInvoice) setUnpaidInvoice({ reference: open.unpaidInvoice.reference, amountUsd: open.unpaidInvoice.amountUsd });
      const reusable = (open.payments ?? []).find((payment) => payment.status === "paid" || payment.status === "pending" || payment.status === "awaiting_confirmation");
      if (reusable) applyOpenPayment(reusable);
    }).catch(() => { /* signed-out visitors still see the form */ });
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("payment_reference");
    if (reference) {
      const rawDraft = readSessionJson("venus-hm-draft");
      const pending = readSessionJson("venus-hm-pending-payment");
      // Remove any legacy password field from drafts created by an older client.
      const draftRecord = rawDraft && typeof rawDraft === "object" && !Array.isArray(rawDraft)
        ? rawDraft as Record<string, unknown>
        : null;
      const safeDraft = draftRecord
        ? Object.fromEntries(Object.entries(draftRecord).filter(([key]) => key !== "password"))
        : null;
      if (draftRecord && safeDraft && Object.prototype.hasOwnProperty.call(draftRecord, "password")) {
        try { sessionStorage.setItem("venus-hm-draft", JSON.stringify(safeDraft)); } catch { /* storage unavailable */ }
      }
      if (!safeDraft || !pending || pending.reference !== reference || pending.plan !== "prepaid" || typeof pending.intentId !== "string") {
        setErr("The payment return could not be matched to your meeting setup. Please contact Venus support before paying again.");
      } else {
        setBusy(true);
        void api.verifyPayment(reference).then((verified) => {
          if (!live) return;
          if (verified.status !== "paid") {
            setErr(verified.status === "awaiting_confirmation"
              ? "We've received your M-Pesa payment and are confirming it. No need to pay again."
              : verified.status === "pending"
              ? "Payment has not been confirmed yet. Check your payment provider and then refresh this page."
              : "The payment could not be verified. Please contact Venus support before trying again.");
            return;
          }
          const minutes = Number.isInteger(Number(pending.minutes))
            ? Number(pending.minutes)
            : Math.round(Number(pending.hours) * 60);
          if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_PREPAID_MINUTES) {
            setErr("The prepaid meeting duration is invalid. Please contact Venus support before paying again.");
            return;
          }
          const draft: MeetingDraft = {
            title: typeof safeDraft.title === "string" ? safeDraft.title : "",
            email: typeof safeDraft.email === "string" ? safeDraft.email : "",
            roomId: typeof safeDraft.roomId === "string" ? safeDraft.roomId : roomId,
            capacity: Math.max(2, Math.min(maxCapacity, Number(safeDraft.capacity) || maxCapacity)),
            atmosphere: typeof safeDraft.atmosphere === "string" ? safeDraft.atmosphere : "golden",
            appearance: typeof safeDraft.appearance === "string" ? safeDraft.appearance : room.style,
            branding: typeof safeDraft.branding === "string" ? safeDraft.branding : "",
            lobby: safeDraft.lobby !== false,
            entry: safeDraft.entry === "together" ? "together" : "individual",
            inPerson: Boolean(safeDraft.inPerson),
          };

          setTitle(draft.title);
          setEmail(draft.email);
          setCapacity(draft.capacity);
          setAtmosphere(draft.atmosphere as Atmosphere);
          setBranding(draft.branding);
          setLobby(draft.lobby);
          setTogether(draft.entry === "together");
          setInPerson(draft.inPerson);
          setPlan({ plan: "prepaid", minutes });
          setPassword("");
          setPaidDraft({ draft, pending: { reference, minutes, intentId: pending.intentId } });
          setErr(null);
        }).catch((error) => { if (live) setErr((error as Error).message); })
          .finally(() => { if (live) setBusy(false); });
      }
    }
    return () => { live = false; };
  }, []);

  /** The form opens payment first; a redirect return requires password re-entry. */
  const createPaidDraft = async () => {
    if (!paidDraft || password.length < 6) return;
    setBusy(true);
    setErr(null);
    try {
      const draft = currentDraft();
      const out = await api.create({
        ...draft,
        password,
        billing: { plan: "prepaid", minutes: paidDraft.pending.minutes, intentId: paidDraft.pending.intentId },
      });
      saveHostKey(out.meeting.code, out.hostKey);
      saveHostPassword(out.meeting.code, password);
      addHistory({ code: out.meeting.code, title: out.meeting.title, roomId: draft.roomId, role: "host", at: Date.now() });
      sessionStorage.removeItem("venus-hm-draft");
      sessionStorage.removeItem("venus-hm-pending-payment");
      window.history.replaceState(null, "", window.location.pathname);
      setPaidDraft(null);
      setCreated({ meeting: out.meeting, hostKey: out.hostKey, password });
      window.scrollTo(0, 0);
    } catch (error) {
      setErr((error as Error).message);
      setPaidDraft(paidDraft);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (paidDraft) {
      void createPaidDraft();
      return;
    }
    if (paymentsConfig?.freeHostAccess === true) {
      void createFreeMeeting();
      return;
    }
    if (!Number.isInteger(capacity) || capacity < 2 || capacity > maxCapacity) {
      setErr(`Choose a participant capacity between 2 and ${maxCapacity}.`);
      return;
    }
    if (plan.plan === "metered" && unpaidInvoice) {
      setErr("Pay the unpaid metered meeting invoice before hosting another metered meeting.");
      return;
    }
    if (plan.plan === "metered" && paymentsConfig?.providers?.mpesa !== true) {
      setErr("Metered meetings need M-Pesa. Choose a prepaid duration after M-Pesa is available, or wait until Venus enables it.");
      return;
    }
    sessionStorage.setItem("venus-hm-draft", JSON.stringify(currentDraft()));
    if (resumePayment?.status === "paid" && resumePayment.plan === "prepaid" && resumePayment.minutes) {
      setPaidDraft({ draft: currentDraft(), pending: { reference: resumePayment.reference, minutes: resumePayment.minutes, intentId: resumePayment.intentId } });
      return;
    }
    setPaying(true);
  };

  const createFreeMeeting = async () => {
    setBusy(true); setErr(null);
    try {
      const out = await api.create({
        title, roomId, password, capacity, atmosphere, appearance: room.style, branding,
        lobby, entry: together ? "together" : "individual", inPerson,
        billing: { plan: "none" },
      });
      saveHostKey(out.meeting.code, out.hostKey);
      saveHostPassword(out.meeting.code, password);
      addHistory({ code: out.meeting.code, title: out.meeting.title, roomId, role: "host", at: Date.now() });
      setCreated({ meeting: out.meeting, hostKey: out.hostKey, password });
      window.scrollTo(0, 0);
    } catch (error) { setErr((error as Error).message); }
    finally { setBusy(false); }
  };

  const createAfterPayment = async (intent: PaymentIntent) => {
    setPaying(false); setBusy(true); setErr(null);
    try {
      const out = await api.create({
        title, roomId, password, capacity, atmosphere, appearance: room.style, branding, lobby, entry: together ? "together" : "individual", inPerson,
        billing: plan.plan === "prepaid" ? { plan: "prepaid", minutes: plan.minutes, intentId: intent.intentId } : { plan: "metered", intentId: intent.intentId },
      });
      saveHostKey(out.meeting.code, out.hostKey);
      saveHostPassword(out.meeting.code, password);
      addHistory({ code: out.meeting.code, title: out.meeting.title, roomId, role: "host", at: Date.now() });
      setCreated({ meeting: out.meeting, hostKey: out.hostKey, password });
      window.scrollTo(0, 0);
    } catch (e) {
      setErr((e as Error).message);
      setResumePayment({
        intentId: intent.intentId, plan: intent.plan, hours: intent.hours, minutes: intent.minutes,
        amountUsd: intent.amountUsd, status: intent.plan === "prepaid" ? "paid" : "pending", reference: intent.reference ?? "",
      });
      if (intent.plan === "prepaid") {
        setPaidDraft({
          draft: currentDraft(),
          pending: { reference: intent.reference ?? "", minutes: plan.minutes, intentId: intent.intentId },
        });
      }
    } finally { setBusy(false); }
  };

  if (created) {
    const m = created.meeting;
    return (
      <Page>
        <Breadcrumb items={[{ label: "Venus Tower", to: "/host-meeting" }, { label: "Host a meeting" }, { label: "Invitation" }]} />
        <p className="eyebrow">Meeting created</p>
        <h1 className="display mt-2 text-3xl">{m.title}</h1>
        <p className="mt-1 text-[var(--hq-mist)]">{room.name} · {floorLabel(room.floor)} · up to {m.capacity} people</p>
        <section className="panel mt-6 p-5"><h2 className="mb-4 font-medium">Invite people</h2><InvitationCard title={m.title} code={m.code} password={created.password} /></section>
        <section className="mt-4 rounded-2xl border border-[var(--hq-brand)]/40 bg-[var(--hq-brand)]/5 p-5">
          <h2 className="font-medium">Your host key</h2>
          <p className="mt-1 text-sm text-[var(--hq-mist)]">This key gives host controls. It stays in this browser session only; copy it to a password manager if you need it after a refresh or on another device. It is <strong>not</strong> part of the invitation.</p>
          <div className="mt-3 flex items-center gap-2"><code className="flex-1 truncate rounded-lg border border-[var(--hq-line)] bg-[var(--hq-ink)] px-3 py-2 text-sm">{created.hostKey}</code><CopyButton text={created.hostKey} label="Copy key" /></div>
        </section>
        <div className="mt-6 flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => navigate(`/host-meeting/meeting?code=${encodeURIComponent(m.code)}`)}>Enter the meeting as host</button>
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <Breadcrumb items={[{ label: "Venus Tower", to: "/host-meeting" }, { label: "Host a meeting" }]} />
      <p className="eyebrow">VenusHQ meetings</p>
      <h1 className="display mt-2 text-3xl">Set up a meeting</h1>
      <p className="mt-2 text-[var(--hq-mist)]">{room.name} in the Venus Tower. Set a password, then share the invitation.</p>
      {paidDraft && <p role="status" className="mt-3 rounded-xl border border-[var(--hq-brand)]/40 bg-[var(--hq-brand)]/5 px-3 py-2 text-sm">Payment verified. Re-enter your meeting password to complete setup. Venus keeps this unused payment so you do not have to pay again if setup is interrupted.</p>}
      {resumePayment?.status === "awaiting_confirmation" && !paying && <p role="status" className="mt-3 rounded-xl border border-[var(--hq-line)] px-3 py-2 text-sm">We've received your M-Pesa payment and are confirming it. No need to pay again.</p>}
      {resumePayment?.status === "pending" && !paying && <p role="status" className="mt-3 rounded-xl border border-[var(--hq-line)] px-3 py-2 text-sm">An M-Pesa payment is already pending. Continue to check that payment instead of starting another.</p>}
      {unpaidInvoice && <p role="status" className="mt-3 rounded-xl border border-[var(--hq-danger)]/40 bg-[var(--hq-danger)]/10 px-3 py-2 text-sm">You have an unpaid metered meeting invoice ({formatUsd(unpaidInvoice.amountUsd)}). Pay it from the ended meeting before hosting another pay-as-you-go room.</p>}
      {paying && (
        <PaymentPrompt choice={plan} email={email} onEmailChange={setEmail} paymentsConfig={paymentsConfig}
        resumePayment={resumePayment}
        onPaid={createAfterPayment} onCancel={() => { setPaying(false); }} />
      )}
      <form onSubmit={submit} className="mt-8 space-y-6">
        <div>
          <label className="label" htmlFor="title">Meeting title</label>
          <input id="title" className="field" required minLength={2} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Q3 strategy review" autoFocus />
        </div>
        {!paymentsConfig?.freeHostAccess && <div>
          <label className="label" htmlFor="meeting-email">Billing email</label>
          <input id="meeting-email" className="field" type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
          <p className="mt-1.5 text-xs text-[var(--hq-mist)]">Used for your payment receipt and any metered meeting invoice.</p>
        </div>}
        <div>
          <p className="label">Meeting room</p>
          <p className="rounded-lg border border-[var(--hq-line)] px-3 py-2 text-sm">{room.name} · {floorLabel(room.floor)} — up to {maxCapacity}</p>
          <p className="mt-1.5 text-xs text-[var(--hq-mist)]">{room.tagline}</p>
        </div>
        <div>
          <label className="label" htmlFor="pw">Meeting password</label>
          <div className="flex gap-2">
            <input id="pw" className="field font-mono tracking-wider" type={showPw ? "text" : "password"} required minLength={6} maxLength={64} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            <button type="button" className="btn-ghost shrink-0" onClick={() => setShowPw(!showPw)}>{showPw ? "Hide" : "Show"}</button>
            <button type="button" className="btn-ghost shrink-0" onClick={() => setPassword(generatePassword())}>Generate</button>
          </div>
          <p className="mt-1.5 text-xs text-[var(--hq-mist)]">Attendees enter this after opening the link. At least 6 characters.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="cap">Participant capacity: {capacity}</label>
            <input id="cap" type="range" min={2} max={maxCapacity} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} className="w-full accent-[var(--vhq-blue)]" />
            <p className="text-xs text-[var(--hq-mist)]">This room seats up to {maxCapacity}.</p>
          </div>
          <div>
            <span className="label">Time of day</span>
            <div className="flex gap-1.5">{(Object.keys(PRESETS) as Atmosphere[]).map((a) => <button type="button" key={a} onClick={() => setAtmosphere(a)} aria-pressed={atmosphere === a} className={`chip capitalize ${atmosphere === a ? "border-[var(--hq-brand)]/70 text-[var(--hq-paper)]" : ""}`}>{a === "golden" ? "Golden hour" : a === "night" ? "City night" : "Morning"}</button>)}</div>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="brand">Room screen title (optional)</label>
          <input id="brand" className="field" maxLength={60} value={branding} onChange={(e) => setBranding(e.target.value)} placeholder="Shown on the room's screen — defaults to the meeting title" />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Toggle checked={lobby} onChange={setLobby} label="Waiting lobby" hint="You admit each guest before they enter." />
          <Toggle checked={together} onChange={setTogether} label="Everyone walks in together" hint="Guests wait until you start the meeting. Off: people take a seat as they arrive." />
          <Toggle checked={inPerson} onChange={setInPerson} label="We are all in one room" hint="In-person mode: speakers start off on every device to prevent echo. You can change it during the meeting." />
        </div>
        {paidDraft ? <p className="rounded-xl border border-[var(--hq-line)] px-3 py-3 text-sm">Payment confirmed · {formatUsd(prepaidMinutesAmount(paidDraft.pending.minutes))} prepaid for {formatDurationMinutes(paidDraft.pending.minutes)}.</p> : paymentsConfig?.freeHostAccess ? <p className="rounded-xl border border-[var(--hq-brand)]/40 bg-[var(--hq-brand)]/5 px-3 py-3 text-sm">Administrator testing access · Hosting is free for this account. No payment or billing duration is required.</p> : <PlanPicker value={plan} onChange={setPlan} mpesaReady={paymentsConfig?.providers?.mpesa === true} meteredBlocked={Boolean(unpaidInvoice)} />}
        {err && <p role="alert" className="rounded-lg border border-[var(--hq-danger)]/50 bg-[var(--hq-danger)]/10 px-3 py-2 text-sm text-[var(--hq-danger)]">{err}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary w-full sm:w-auto" disabled={busy}>
            {busy ? "Creating…" : paidDraft ? "Create paid meeting" : paymentsConfig?.freeHostAccess ? "Create free meeting" : plan.plan === "prepaid" ? `Continue to payment · ${formatUsd(prepaidMinutesAmount(plan.minutes))}` : `Continue · ${formatUsd(USD_PER_HOUR)}/hour as you go`}
          </button>
          {paymentsConfig?.mode === "mock" && <span className="text-xs text-[var(--hq-mist)]">Test mode: no money is charged.</span>}
        </div>
      </form>
    </Page>
  );
}
