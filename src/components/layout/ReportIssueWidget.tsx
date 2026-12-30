import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "@/app/router";
import { Alert, Button, Dialog, Field, IconAlert, Input, Select, Textarea } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { buildIssueReportPayload, ISSUE_CATEGORIES, type IssueCategory } from "./reportIssue";

/**
 * Public issue reporting for every Venus surface. Reports reuse the existing
 * visitor_messages inbox, its RLS insert policy, throttling trigger and admin
 * notification trigger; no new public database write path is introduced.
 */
export function ReportIssueWidget({ position = "right" }: { position?: "left" | "right" }) {
  const { pathname } = useRouter();
  const isHostMeetingPage = pathname === "/host-meeting" || pathname.startsWith("/host-meeting/");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState<IssueCategory>("Bug or broken feature");
  const [details, setDetails] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void getSupabase()
      .then((client) => client.auth.getUser())
      .then(({ data }) => {
        if (!active || !data.user) return;
        const metadata = data.user.user_metadata ?? {};
        const fullName =
          (typeof metadata.full_name === "string" && metadata.full_name) ||
          (typeof metadata.name === "string" && metadata.name) ||
          "";
        setName((current) => current || fullName || data.user?.email?.split("@")[0] || "");
        setEmail((current) => current || data.user?.email || "");
      })
      .catch(() => {
        // Public visitors can still submit a report without signing in.
      });
    return () => {
      active = false;
    };
  }, [open]);

  const close = () => {
    if (sending) return;
    setOpen(false);
    setFailure(null);
    setSent(false);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending) return;
    setFailure(null);

    if (website.trim()) {
      setSent(true);
      return;
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanDetails = details.trim();
    if (cleanName.length < 2 || cleanName.length > 120) {
      setFailure("Enter your name using 2–120 characters.");
      return;
    }
    if (cleanEmail.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      setFailure("Enter a valid email address so Venus can follow up.");
      return;
    }
    if (cleanDetails.length < 20 || cleanDetails.length > 2500) {
      setFailure("Describe the issue in 20–2,500 characters.");
      return;
    }

    setSending(true);
    try {
      const client = await getSupabase();
      const payload = buildIssueReportPayload(category, cleanDetails, window.location.pathname);
      const { error } = await client.from("visitor_messages").insert({
        name: cleanName,
        email: cleanEmail,
        message: payload.message,
        source_path: payload.sourcePath,
      });
      if (error) {
        if (/too many/i.test(error.message)) {
          throw new Error("Please wait a little before sending another report.");
        }
        throw new Error("Your report could not be sent right now. Please try again shortly.");
      }
      setSent(true);
      setDetails("");
      setWebsite("");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Your report could not be sent right now.");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Button
        size="md"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`venus-report-issue-button fixed z-20 max-w-[calc(100vw-40px)] shadow-xl ${isHostMeetingPage ? "left-4 right-auto top-[calc(68px+16px+env(safe-area-inset-top))] bottom-auto" : `bottom-[calc(20px+env(safe-area-inset-bottom))] ${position === "left" ? "left-5" : "right-5"}`}`}
      >
        <IconAlert size={17} />
        Report an issue
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="Report an issue"
        description="Tell the Venus team what went wrong. Your report is sent directly to our support inbox."
        className="max-w-lg"
        footer={
          sent ? (
            <Button onClick={close}>Close</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={close} disabled={sending}>Cancel</Button>
              <Button type="submit" form="venus-issue-report-form" loading={sending}>Send report</Button>
            </>
          )
        }
      >
        {sent ? (
          <Alert tone="success" title="Report received">
            Thank you. Venus has received your report and can follow up using the email address you provided.
          </Alert>
        ) : (
          <form id="venus-issue-report-form" onSubmit={submit} className="grid gap-4">
            {failure ? <Alert tone="danger" title="Report not sent">{failure}</Alert> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Your name">
                {({ id }) => <Input id={id} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" minLength={2} maxLength={120} required />}
              </Field>
              <Field label="Email address" hint="For a follow-up from Venus">
                {({ id }) => <Input id={id} type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" maxLength={254} required />}
              </Field>
            </div>
            <Field label="What is this about?">
              {({ id }) => (
                <Select id={id} value={category} onChange={(event) => setCategory(event.target.value as IssueCategory)}>
                  {ISSUE_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
                </Select>
              )}
            </Field>
            <Field label="What happened?" hint="Include the steps you took and what you expected to happen. Do not include passwords, card numbers or private payment credentials.">
              {({ id }) => <Textarea id={id} value={details} onChange={(event) => setDetails(event.target.value)} rows={6} minLength={20} maxLength={2500} required placeholder="Describe the problem…" />}
            </Field>
            <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
              <label htmlFor="venus-issue-website">Leave this field empty</label>
              <input id="venus-issue-website" tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
            </div>
            <p className="text-xs text-mut">Page reference is attached automatically to help us reproduce the issue.</p>
          </form>
        )}
      </Dialog>
    </>
  );
}
