import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DetailRow,
  Dialog,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  useToast,
} from "@/components/ui";
import { changeMyPassword, confirmPhoneVerification, getMyConsents, sendPasswordResetEmail, signOutEverywhere, startPhoneVerification, type ConsentRecord } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { phoneConfirmed } from "@/lib/phone";
import { formatDateTime } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { PasswordInput, PASSWORD_MIN } from "../auth/shared";
import { useWorkspace } from "./context";

const DOC_LABELS: Record<ConsentRecord["doc"], { label: string; href: string }> = {
  terms: { label: "Terms & Conditions", href: "/terms" },
  privacy: { label: "Privacy Policy", href: "/privacy" },
  cookies: { label: "Cookie Policy", href: "/legal/cookies" },
  freelancer_agreement: { label: "Freelancer Agreement", href: "/legal/freelancer-agreement" },
};

const AUDIENCE_LABEL = { client: "Client", freelancer: "Freelancer", team: "Venus team applicant", setup: "Not chosen yet" } as const;

export default function SettingsPage() {
  const { user } = useAuth();
  const { audience, accountStatus, teamApplication } = useWorkspace();
  const provider = typeof user?.app_metadata?.provider === "string" ? user.app_metadata.provider : "email";

  return (
    <div className="grid gap-6">
      <PageHeader eyebrow="Account" title="Settings" description="Sign-in security, sessions and the agreements on your account." />

      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-0 divide-y divide-line">
          <DetailRow label="Email">{<span className="break-all">{user?.email ?? "—"}</span>}</DetailRow>
          <DetailRow label="Account type">{AUDIENCE_LABEL[audience]}</DetailRow>
          {teamApplication ? (
            <DetailRow label="Team application">
              <Badge tone={teamApplication.status === "approved" ? "success" : teamApplication.status === "rejected" ? "danger" : "warning"}>
                {teamApplication.status === "approved" ? "Approved" : teamApplication.status === "rejected" ? "Not approved" : "Under review"}
              </Badge>
            </DetailRow>
          ) : null}
          {accountStatus ? (
            <DetailRow label="Account status">
              {accountStatus.is_suspended ? <Badge tone="danger">Suspended</Badge> : <Badge tone="success">Active</Badge>}
            </DetailRow>
          ) : null}
          <DetailRow label="Signs in with">{provider === "google" ? "Google" : "Email and password"}</DetailRow>
          <DetailRow label="Member since">{formatDateTime(user?.created_at ?? null)}</DetailRow>
        </CardContent>
      </Card>

      <PhoneCard />
      <PasswordCard usesGoogle={provider === "google"} />
      <SessionsCard />
      <ConsentsCard />
    </div>
  );
}

function PhoneCard() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const verified = phoneConfirmed(user);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailure(null);
    setBusy(true);
    try {
      setSentTo(await startPhoneVerification(phone));
      toast("We sent a code to that phone.", "success");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "The verification code could not be sent.");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sentTo) return;
    setFailure(null);
    setBusy(true);
    try {
      await confirmPhoneVerification(sentTo, code);
      setCode("");
      await refresh();
      toast("Your phone number is verified.", "success");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "That code was not accepted.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Phone number</CardTitle>
        <CardDescription>
          Verify a Kenyan mobile number to claim 20,000 Venus City coins. Each number can claim the gift once, even if the account is later deleted.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {verified ? (
          <Alert tone="success" title="Phone verified">
            This account has a verified phone number. Venus City uses that confirmation before granting welcome coins.
          </Alert>
        ) : (
          <>
            {failure ? <Alert tone="danger">{failure}</Alert> : null}
            {!sentTo ? (
              <form onSubmit={send} className="grid gap-4">
                <Field label="Kenyan mobile number" hint="Safaricom, Airtel or Telkom numbers such as 0712 345 678.">
                  {({ id, describedBy }) => (
                    <Input id={id} aria-describedby={describedBy} type="tel" autoComplete="tel" inputMode="tel" placeholder="0712 345 678" value={phone} onChange={(event) => setPhone(event.target.value)} required maxLength={24} />
                  )}
                </Field>
                <Button type="submit" loading={busy}>
                  Send verification code
                </Button>
              </form>
            ) : (
              <form onSubmit={confirm} className="grid gap-4">
                <p className="text-sm text-mut">Enter the 6-digit code sent to {sentTo}.</p>
                <Field label="Verification code">
                  {({ id, describedBy }) => (
                    <Input id={id} aria-describedby={describedBy} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} required />
                  )}
                </Field>
                <div className="flex flex-wrap gap-3">
                  <Button type="submit" loading={busy}>
                    Verify phone
                  </Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => { setSentTo(null); setCode(""); }}>
                    Use a different number
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function PasswordCard({ usesGoogle }: { usesGoogle: boolean }) {
  const { user } = useAuth();
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [saving, setSaving] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailure(null);
    const nextErrors: typeof errors = {};
    if (password.length < PASSWORD_MIN) nextErrors.password = `Use at least ${PASSWORD_MIN} characters.`;
    else if (password !== confirm) nextErrors.confirm = "The passwords do not match.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await changeMyPassword(password);
      setPassword("");
      setConfirm("");
      toast("Your password has been changed.", "success");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Your password could not be changed.");
    } finally {
      setSaving(false);
    }
  };

  const sendReset = async () => {
    if (!user?.email) return;
    setFailure(null);
    setSendingReset(true);
    try {
      await sendPasswordResetEmail(user.email);
      setResetSent(true);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "The reset email could not be sent.");
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Password</CardTitle>
        <CardDescription>
          {usesGoogle
            ? "You sign in with Google. You can also set a password to sign in with your email address."
            : "Choose a password you do not use anywhere else."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <div aria-live="polite" className="grid gap-3 empty:hidden">
            {failure ? <Alert tone="danger">{failure}</Alert> : null}
            {resetSent ? (
              <Alert tone="success">A password reset link has been sent to {user?.email}. It opens the Venus homepage.</Alert>
            ) : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="New password" hint={`At least ${PASSWORD_MIN} characters.`} error={errors.password}>
              {({ id, describedBy, invalid }) => (
                <PasswordInput id={id} autoComplete="new-password" aria-describedby={describedBy} aria-invalid={invalid} value={password} onChange={(event) => setPassword(event.target.value)} />
              )}
            </Field>
            <Field label="Confirm new password" error={errors.confirm}>
              {({ id, describedBy, invalid }) => (
                <PasswordInput id={id} autoComplete="new-password" aria-describedby={describedBy} aria-invalid={invalid} value={confirm} onChange={(event) => setConfirm(event.target.value)} />
              )}
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button variant="link" className="text-sm" onClick={sendReset} loading={sendingReset} disabled={!user?.email}>
              Email me a reset link instead
            </Button>
            <Button type="submit" loading={saving}>
              Change password
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function SessionsCard() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const signOutAll = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await signOutEverywhere();
      window.location.assign("/login");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Sign-out could not be completed.");
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sessions</CardTitle>
        <CardDescription>Signed in on a shared or lost device? Sign out of Venus on every device, including this one.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {failure ? <Alert tone="danger">{failure}</Alert> : null}
        <div>
          <Button variant="secondary" onClick={() => setConfirming(true)}>
            Sign out everywhere
          </Button>
        </div>
      </CardContent>
      <Dialog
        open={confirming}
        onClose={() => (busy ? undefined : setConfirming(false))}
        title="Sign out on every device?"
        description="You will need to log in again on each device, including this one."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={signOutAll} loading={busy}>
              Sign out everywhere
            </Button>
          </>
        }
      />
    </Card>
  );
}

function ConsentsCard() {
  const { data, error, loading, reload } = useAsync(getMyConsents, []);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Agreements</CardTitle>
        <CardDescription>The Venus policies you have accepted, and when.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading && !data ? (
          <LoadingBlock label="Loading agreements" rows={1} />
        ) : error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : (data?.length ?? 0) === 0 ? (
          <p className="text-sm text-mut">
            No agreements are recorded yet. They are recorded the first time you sign in after accepting them. You can read the{" "}
            <a href="/terms" className="font-semibold text-link hover:underline">
              Terms
            </a>{" "}
            and{" "}
            <a href="/privacy" className="font-semibold text-link hover:underline">
              Privacy Policy
            </a>{" "}
            at any time.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {data!.map((consent) => {
              const doc = DOC_LABELS[consent.doc] ?? { label: consent.doc, href: "/terms" };
              return (
                <li key={`${consent.doc}-${consent.version}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <a href={doc.href} className="font-semibold text-link hover:underline">
                    {doc.label}
                  </a>
                  <span className="text-mut">
                    Version {consent.version} · accepted {formatDateTime(consent.accepted_at)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
