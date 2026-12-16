import { useEffect, useState, type FormEvent } from "react";
import { Link } from "@/app/router";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Textarea,
  StatusBadge,
} from "@/components/ui";
import { getMySupportMessages, getWorkspaceSettings, sendSupportMessage } from "@/lib/api";
import { displayName, useAuth } from "@/lib/auth";
import { FeatureUnavailableError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { useWorkspace } from "./context";

const NAME_MIN = 2;
const NAME_MAX = 120;
const MESSAGE_MIN = 20;
const MESSAGE_MAX = 3000;

const MESSAGE_STATUS: Record<string, string> = { new: "Sent", read: "Seen by Venus", archived: "Closed" };

export default function SupportPage() {
  const { user, profile } = useAuth();
  const { audience } = useWorkspace();
  const userId = user?.id ?? "";
  const history = useAsync(() => (userId ? getMySupportMessages(userId) : Promise.resolve([])), [userId]);
  const settings = useAsync(getWorkspaceSettings, []);

  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<{ name?: string; message?: string }>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!name && profile) {
      const full = displayName(profile, null);
      if (full !== "there") setName(full);
    }
  }, [profile, name]);

  const email = user?.email ?? "";
  const title = audience === "freelancer" ? "Messages" : "Support";

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending) return;
    setFailure(null);
    setSent(false);
    const trimmedName = name.trim();
    const trimmedMessage = message.trim();
    const nextErrors: typeof errors = {};
    if (trimmedName.length < NAME_MIN || trimmedName.length > NAME_MAX) nextErrors.name = `Enter your name (${NAME_MIN}–${NAME_MAX} characters).`;
    if (trimmedMessage.length < MESSAGE_MIN) nextErrors.message = `Please write at least ${MESSAGE_MIN} characters so Venus can help.`;
    else if (trimmedMessage.length > MESSAGE_MAX) nextErrors.message = `Keep your message under ${MESSAGE_MAX} characters.`;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    if (!email) {
      setFailure("Your account has no email address, so Venus could not reply. Please contact Venus by phone or email instead.");
      return;
    }
    setSending(true);
    try {
      await sendSupportMessage({ name: trimmedName, email, message: trimmedMessage, sourcePath: "/workspace/support" });
      setMessage("");
      setSent(true);
      history.reload();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Your message could not be sent right now.");
    } finally {
      setSending(false);
    }
  };

  const contact = settings.data;
  const remaining = MESSAGE_MAX - message.trim().length;

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Account"
        title={title}
        description="Send Venus a message about an order, quotation, payment or project. Replies come to your account email."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Send a message</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit} noValidate className="grid gap-4">
              <div aria-live="polite" className="grid gap-3 empty:hidden">
                {sent ? (
                  <Alert tone="success" title="Message sent">
                    Venus has received your message and will reply to {email}.
                  </Alert>
                ) : null}
                {failure ? <Alert tone="danger">{failure}</Alert> : null}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Your name" error={errors.name}>
                  {({ id, describedBy, invalid }) => (
                    <Input
                      id={id}
                      autoComplete="name"
                      maxLength={NAME_MAX}
                      aria-describedby={describedBy}
                      aria-invalid={invalid}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  )}
                </Field>
                <Field label="Reply to" hint="Your account email">
                  {({ id, describedBy }) => <Input id={id} value={email} readOnly aria-describedby={describedBy} />}
                </Field>
              </div>
              <Field
                label="Message"
                hint={`Include an order number or payment reference if you have one. ${remaining >= 0 ? `${remaining} characters left.` : ""}`}
                error={errors.message}
              >
                {({ id, describedBy, invalid }) => (
                  <Textarea
                    id={id}
                    rows={7}
                    maxLength={MESSAGE_MAX}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                  />
                )}
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-mut">
                  Please do not send passwords or card details.
                </p>
                <Button type="submit" loading={sending}>
                  Send message
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Other ways to reach Venus</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm text-mut">
              {settings.loading && !contact ? (
                <p>Loading contact details…</p>
              ) : contact?.support_email || contact?.support_phone ? (
                <>
                  {contact.support_email ? (
                    <p>
                      Email:{" "}
                      <a href={`mailto:${contact.support_email}`} className="font-semibold text-link hover:underline">
                        {contact.support_email}
                      </a>
                    </p>
                  ) : null}
                  {contact.support_phone ? (
                    <p>
                      Phone:{" "}
                      <a href={`tel:${contact.support_phone.replace(/[^\d+]/g, "")}`} className="font-semibold text-link hover:underline">
                        {contact.support_phone}
                      </a>
                    </p>
                  ) : null}
                </>
              ) : (
                <p>
                  See the{" "}
                  <a href="/pages/contact" className="font-semibold text-link hover:underline">
                    contact page
                  </a>{" "}
                  for current contact details.
                </p>
              )}
              <p>
                Payment questions? Check{" "}
                <Link to="/workspace/payments" className="font-semibold text-link hover:underline">
                  your payments
                </Link>{" "}
                first: only payments confirmed by Paystack are shown as paid.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Your recent messages</CardTitle>
            </CardHeader>
            <CardContent>
              {history.loading && !history.data ? (
                <LoadingBlock label="Loading your messages" rows={2} />
              ) : history.error ? (
                history.error instanceof FeatureUnavailableError ? (
                  <p className="text-sm text-mut">Your message history will appear here soon.</p>
                ) : (
                  <ErrorState error={history.error} onRetry={history.reload} />
                )
              ) : (history.data?.length ?? 0) === 0 ? (
                <p className="text-sm text-mut">You have not sent Venus a message from your account yet.</p>
              ) : (
                <ul className="grid gap-3">
                  {history.data!.map((item) => (
                    <li key={item.id} className="rounded-xl border border-line p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-mut">{formatDateTime(item.created_at)}</span>
                        <StatusBadge status={item.status === "new" ? "new" : "lost"} label={MESSAGE_STATUS[item.status] ?? item.status} />
                      </div>
                      <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm text-ink">{item.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
