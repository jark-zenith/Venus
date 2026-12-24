import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Field, IconShield, Input } from "@/components/ui";
import { Logo } from "@/components/layout/Logo";
import { getSupabase } from "@/lib/supabase";

type MfaSetup = {
  factorId: string;
  mode: "setup" | "verify";
  challengeId: string | null;
  qrCode?: string;
  secret?: string;
};

export default function AdminMfaChallenge({ userId, onVerified }: {
  userId: string;
  onVerified: (userId: string) => Promise<void>;
}) {
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const prepare = async () => {
      setBusy(true);
      setError(null);
      try {
        const client = await getSupabase();
        const { data: authData, error: authError } = await client.auth.getUser();
        if (authError || authData.user?.id !== userId) throw new Error("Your staff session changed. Sign in again to continue.");
        const { data: factorData, error: factorError } = await client.auth.mfa.listFactors();
        if (factorError) throw factorError;

        const verifiedFactor = factorData.totp.find((factor) => factor.status === "verified");
        if (verifiedFactor) {
          const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({ factorId: verifiedFactor.id });
          if (challengeError || !challenge) throw challengeError ?? new Error("A verification challenge could not be started.");
          if (active) setSetup({ factorId: verifiedFactor.id, mode: "verify", challengeId: challenge.id });
          return;
        }

        const pendingFactor = factorData.totp.find((factor) => factor.status !== "verified");
        if (pendingFactor) {
          const { error: removeError } = await client.auth.mfa.unenroll({ factorId: pendingFactor.id });
          if (removeError) throw removeError;
        }
        const { data: enrollment, error: enrollmentError } = await client.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: "Venus admin",
        });
        if (enrollmentError || !enrollment) throw enrollmentError ?? new Error("Authenticator setup could not be started.");
        if (active) setSetup({
          factorId: enrollment.id,
          mode: "setup",
          challengeId: null,
          qrCode: enrollment.totp.qr_code,
          secret: enrollment.totp.secret,
        });
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : "Multi-factor authentication could not be prepared.");
      } finally {
        if (active) setBusy(false);
      }
    };
    void prepare();
    return () => { active = false; };
  }, [userId]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!setup || busy) return;
    const otp = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(otp)) {
      setError("Enter the six-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const client = await getSupabase();
      let challengeId = setup.challengeId;
      if (!challengeId) {
        const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({ factorId: setup.factorId });
        if (challengeError || !challenge) throw challengeError ?? new Error("A verification challenge could not be started.");
        challengeId = challenge.id;
      }
      const { data: verified, error: verifyError } = await client.auth.mfa.verify({
        factorId: setup.factorId,
        challengeId,
        code: otp,
      });
      if (verifyError) throw verifyError;
      if (verified.access_token && verified.refresh_token) {
        const { error: sessionError } = await client.auth.setSession({
          access_token: verified.access_token,
          refresh_token: verified.refresh_token,
        });
        if (sessionError) throw sessionError;
      }
      const { data: assurance, error: assuranceError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError || assurance.currentLevel !== "aal2") {
        throw assuranceError ?? new Error("Venus could not confirm multi-factor authentication. Try again.");
      }
      const { data: current, error: currentError } = await client.auth.getUser();
      if (currentError || current.user?.id !== userId) throw new Error("Your staff identity changed during verification. Sign in again.");
      setCode("");
      await onVerified(userId);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The authenticator code could not be verified.");
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (!setup || setup.mode !== "verify" || busy) return;
    setBusy(true);
    setError(null);
    try {
      const client = await getSupabase();
      const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({ factorId: setup.factorId });
      if (challengeError || !challenge) throw challengeError ?? new Error("A new verification challenge could not be started.");
      setSetup({ ...setup, challengeId: challenge.id });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "A new verification challenge could not be started.");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    try {
      const client = await getSupabase();
      await client.auth.signOut({ scope: "local" });
    } finally {
      window.location.assign("/");
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-bg px-4 py-10">
      <Card className="w-full max-w-lg p-6 sm:p-8">
        <Logo />
        <div className="mt-6 grid size-12 place-items-center rounded-full bg-card text-mut"><IconShield size={22} /></div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink">
          {setup?.mode === "setup" ? "Secure your Venus admin account" : "Verify your authenticator"}
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-mut">
          {setup?.mode === "setup"
            ? "Admin access requires multi-factor authentication. Add Venus to an authenticator app, then enter its six-digit code."
            : "Enter the current six-digit code from your authenticator app to continue to the Venus admin area."}
        </p>
        {error ? <Alert tone="danger" className="mt-4">{error}</Alert> : null}
        {!setup && !error ? <p className="mt-5 text-sm text-mut">Preparing secure verification…</p> : null}
        {setup?.mode === "setup" ? (
          <div className="mt-5 grid gap-3 rounded-2xl border border-line bg-surface p-4">
            {setup.qrCode ? <img src={setup.qrCode} alt="QR code for Venus admin authenticator setup" className="mx-auto h-48 w-48 rounded-lg bg-white p-2" /> : null}
            <p className="text-sm font-semibold text-ink">Manual setup key</p>
            <code className="select-all break-all rounded-lg bg-card p-3 text-sm text-ink">{setup.secret}</code>
            <p className="text-xs leading-relaxed text-mut">Keep this setup key private. Do not send it to anyone. It is shown only while you configure your authenticator.</p>
          </div>
        ) : null}
        <form onSubmit={submit} className="mt-6 grid gap-4" noValidate>
          <Field label="Six-digit authenticator code">
            {({ id, describedBy }) => (
              <Input id={id} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                aria-describedby={describedBy} required />
            )}
          </Field>
          <Button type="submit" size="lg" loading={busy} disabled={!setup || code.length !== 6}>Verify and open admin</Button>
          {setup?.mode === "verify" ? <Button type="button" variant="link" disabled={busy} onClick={() => void resend()}>Send a new code</Button> : null}
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void signOut()}>Sign out</Button>
        </form>
      </Card>
    </div>
  );
}
