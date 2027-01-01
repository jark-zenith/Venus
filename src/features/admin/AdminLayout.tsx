import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AppShell, type ShellNavSection } from "@/components/layout/AppShell";
import { Logo } from "@/components/layout/Logo";
import { Alert, Button, ButtonLink, Card, Field, IconLogout, IconShield, Input } from "@/components/ui";
import { Link, useRouter } from "@/app/router";
import { displayName, useAuth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { DASHBOARDS, dashboardForPath, dashboardHome, visibleItems, type AccessContext } from "./nav";
import { GoogleMark, OrDivider } from "@/features/auth/shared";
import GemmaPage from "./GemmaPage";

function passkeyFailureMessage(failure: unknown, action: "sign-in" | "register"): string {
  const details = failure && typeof failure === "object"
    ? failure as { code?: unknown; name?: unknown; message?: unknown }
    : {};
  const code = String(details.code ?? "");
  if (code === "passkey_disabled") return "Passkey authentication is not enabled for Venus yet. Use your admin email and password or Google for now.";
  if (code === "webauthn_credential_not_found") return "No passkey was found for the Venus owner account. Sign in with Google or your password, then add a passkey from the admin dashboard.";
  if (code === "webauthn_credential_exists") return "This passkey is already registered to the Venus account.";
  if (details.name === "NotAllowedError" || code === "ERROR_CEREMONY_ABORTED") return "The passkey prompt was cancelled or timed out. Try again, or use your password or Google.";
  if (failure instanceof Error && failure.message.includes("not linked to the Venus owner")) return failure.message;
  if (failure instanceof Error && failure.message.includes("Passkeys require")) return failure.message;
  return action === "register"
    ? "Venus could not register this passkey. Check that your browser supports passkeys and try again."
    : "Venus could not verify that passkey. Try again or use your password or Google.";
}

function AdminPasswordGate({ onVerified }: { onVerified: (userId: string) => Promise<void> }) {
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const googleCheckStartedFor = useRef<string | null>(null);
  const passkeySignInInProgress = useRef(false);
  const [resetting, setResetting] = useState(false);
  const [staffMfa, setStaffMfa] = useState<{ userId: string; factorId: string; challengeId: string; owner: boolean } | null>(null);
  const [staffMfaCode, setStaffMfaCode] = useState("");
  const [ownerMfaQr, setOwnerMfaQr] = useState<string | null>(null);

  const beginMfaChallenge = async (userId: string, isOwner: boolean) => {
    const client = await getSupabase();
    const { data: factorsData, error: factorsError } = await client.auth.mfa.listFactors();
    if (factorsError) throw factorsError;
    const factor = (factorsData.totp ?? []).find((item) => item.status === "verified");
    if (!factor) {
      if (!isOwner) {
        await client.auth.signOut({ scope: "local" });
        throw new Error("This staff account needs a verified authenticator factor before it can open Venus Admin. Ask the Venus owner to arrange staff MFA enrollment.");
      }
      const { data: enrollData, error: enrollError } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "Venus owner" });
      if (enrollError || !enrollData?.id || !enrollData.totp?.qr_code) {
        throw enrollError ?? new Error("Venus could not start owner authenticator enrollment. Enroll TOTP in Supabase Auth, then sign in again.");
      }
      const { data: challengeData, error: challengeError } = await client.auth.mfa.challenge({ factorId: enrollData.id });
      if (challengeError || !challengeData?.id) throw challengeError ?? new Error("An owner verification challenge could not be started.");
      setStaffMfa({ userId, factorId: enrollData.id, challengeId: challengeData.id, owner: true });
      setOwnerMfaQr(enrollData.totp.qr_code);
      setNotice("Scan the QR code with an authenticator app, then enter the six-digit code. Venus owner admin access now requires MFA.");
      return;
    }
    const { data: challengeData, error: challengeError } = await client.auth.mfa.challenge({ factorId: factor.id });
    if (challengeError || !challengeData?.id) throw challengeError ?? new Error("A verification challenge could not be started.");
    setStaffMfa({ userId, factorId: factor.id, challengeId: challengeData.id, owner: isOwner });
    setOwnerMfaQr(null);
    setNotice(isOwner
      ? "Enter the six-digit authenticator code to finish owner sign-in."
      : "Enter the six-digit authenticator code to finish staff sign-in.");
  };

  // Google OAuth is accepted only for the existing owner identity. The
  // database owner mapping is authoritative; Google sign-in alone grants
  // no admin permissions. The normal staff authorization check remains active.
  useEffect(() => {
    if (!user || passkeySignInInProgress.current || googleCheckStartedFor.current === user.id) return;
    const hasGoogleIdentity =
      user.app_metadata?.provider === "google" ||
      user.identities?.some((identity) => identity.provider === "google") === true;
    if (!hasGoogleIdentity) return;

    // Keep the in-flight guard in a ref. Updating state here caused the effect
    // to clean up its own async work; Strict Mode could then leave the button
    // permanently busy after the OAuth callback.
    googleCheckStartedFor.current = user.id;
    const verifyGoogleOwner = async () => {
      setGoogleBusy(true);
      setError(null);
      try {
        const client = await getSupabase();
        const { data, error: accessError } = await client.rpc("my_staff_access");
        if (accessError) throw accessError;
        const access = data as { is_owner?: unknown; requires_mfa?: unknown } | null;
        if (access?.is_owner !== true) {
          await client.auth.signOut({ scope: "local" });
          throw new Error("This Google account is not linked to the Venus owner account. Sign in with the registered owner Google account or use your staff credentials.");
        }
        if (access.requires_mfa === true) {
          await beginMfaChallenge(user.id, true);
          return;
        }
        await onVerified(user.id);
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Google owner verification failed. Use your admin email and password instead.");
      } finally {
        setGoogleBusy(false);
      }
    };
    void verifyGoogleOwner();
  }, [user, onVerified]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || resetting || googleBusy || passkeyBusy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const client = await getSupabase();
      const { data, error: authError } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (authError || !data.user || !data.session) throw new Error("The account email or password could not be verified.");
      const { data: accessData, error: accessError } = await client.rpc("my_staff_access");
      if (accessError) throw accessError;
      const access = accessData as { is_owner?: unknown; permissions?: unknown; requires_mfa?: unknown } | null;
      setPassword("");
      if (access?.requires_mfa === true) {
        await beginMfaChallenge(data.user.id, access.is_owner === true);
        return;
      }
      if (access?.is_owner === true) { await onVerified(data.user.id); return; }
      if (Array.isArray(access?.permissions) && access.permissions.length > 0) { await onVerified(data.user.id); return; }
      await client.auth.signOut({ scope: "local" });
      throw new Error("This account is not linked to the Venus owner or an active staff permission. Ask a Venus owner to grant access.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "We could not verify those credentials. Check the account email and password, then try again.");
      setPassword("");
    } finally { setBusy(false); }
  };

  const verifyStaffMfa = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!staffMfa || busy || staffMfaCode.trim().length !== 6) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const client = await getSupabase();
      const { error: verifyError } = await client.auth.mfa.verify({ factorId: staffMfa.factorId, challengeId: staffMfa.challengeId, code: staffMfaCode.trim() });
      if (verifyError) throw verifyError;
      const { data: accessData, error: accessError } = await client.rpc("my_staff_access");
      if (accessError) throw accessError;
      const access = accessData as { is_owner?: unknown; permissions?: unknown; requires_mfa?: unknown } | null;
      if (access?.requires_mfa === true) {
        throw new Error("The authenticator code was accepted, but this session is still waiting for multi-factor authentication.");
      }
      if (access?.is_owner !== true && (!Array.isArray(access?.permissions) || access.permissions.length === 0)) {
        await client.auth.signOut({ scope: "local" });
        throw new Error("The verification code was accepted, but this account has no active Venus staff permissions.");
      }
      setStaffMfa(null); setStaffMfaCode(""); setOwnerMfaQr(null); await onVerified(staffMfa.userId);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The authenticator code could not be verified. Try again.");
      setStaffMfaCode("");
    } finally { setBusy(false); }
  };

  const cancelStaffMfa = async () => {
    const client = await getSupabase();
    await client.auth.signOut({ scope: "local" });
    setStaffMfa(null); setStaffMfaCode(""); setOwnerMfaQr(null); setNotice(null); setError(null);
  };

  const continueWithGoogle = async () => {
    if (busy || resetting || googleBusy || passkeyBusy) return;
    setGoogleBusy(true);
    setError(null);
    setNotice(null);
    try {
      const client = await getSupabase();
      const redirectTo = window.location.origin + window.location.pathname + window.location.search;
      const { error: oauthError } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, queryParams: { prompt: "select_account" } },
      });
      if (oauthError) throw oauthError;
    } catch {
      setError("Google sign-in could not be started. Check your connection and try again, or use your email and password.");
      setGoogleBusy(false);
    }
  };

  const continueWithPasskey = async () => {
    if (busy || resetting || googleBusy || passkeyBusy) return;
    setPasskeyBusy(true);
    passkeySignInInProgress.current = true;
    setError(null);
    setNotice(null);
    try {
      if (!window.isSecureContext || typeof window.PublicKeyCredential === "undefined") {
        throw new Error("Passkeys require a supported browser on a secure HTTPS page.");
      }
      const client = await getSupabase();
      const { data, error: passkeyError } = await client.auth.signInWithPasskey();
      if (passkeyError || !data.user || !data.session) {
        throw passkeyError ?? new Error("The passkey did not return a valid Venus session.");
      }
      const { data: accessData, error: accessError } = await client.rpc("my_staff_access");
      if (accessError) {
        await client.auth.signOut({ scope: "local" });
        throw accessError;
      }
      const access = accessData as { is_owner?: unknown; requires_mfa?: unknown } | null;
      if (access?.is_owner !== true) {
        await client.auth.signOut({ scope: "local" });
        throw new Error("This passkey is not linked to the Venus owner account. Use the registered owner account.");
      }
      // The owner RPC check above is authoritative; do not also run the
      // Google OAuth callback verifier for this passkey-created session.
      googleCheckStartedFor.current = data.user.id;
      if (access.requires_mfa === true) {
        await beginMfaChallenge(data.user.id, true);
        return;
      }
      await onVerified(data.user.id);
    } catch (failure) {
      setError(passkeyFailureMessage(failure, "sign-in"));
    } finally {
      passkeySignInInProgress.current = false;
      setPasskeyBusy(false);
    }
  };

  const sendPasswordReset = async () => {
    if (busy || resetting || googleBusy || passkeyBusy) return;
    if (!email.trim()) {
      setError("Enter the email address for your Venus account first.");
      return;
    }
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      const client = await getSupabase();
      const { error: resetError } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin + "/",
      });
      if (resetError) throw resetError;
      setNotice("If that email belongs to a Venus account, a password reset link has been sent. Open it to choose a new password, then return here.");
    } catch {
      setError("The password reset could not be started. Check the email address and try again.");
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-bg px-4 py-10">
      <Card className="w-full max-w-lg p-6 sm:p-8">
        <Logo />
        <div className="mt-6 grid size-12 place-items-center rounded-full bg-card text-mut">
          <IconShield size={22} />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink">Sign in to Venus Admin</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-mut">
          Sign in with your registered Venus owner email and password, the linked Google account, or your owner passkey. Owner and staff accounts then need a verified authenticator code.
        </p>
        {error ? <Alert tone="danger" className="mt-4">{error}</Alert> : null}
        {notice ? <Alert tone={staffMfa ? "info" : "success"} className="mt-4">{notice}</Alert> : null}
        {staffMfa ? (
          <form onSubmit={verifyStaffMfa} className="mt-6 grid gap-4" noValidate>
            <p className="text-sm text-mut">{staffMfa.owner ? "Owner dashboard access needs a second factor. Enter the current code from your authenticator app." : "Staff dashboard access needs a second factor. Enter the current code from your verified authenticator app."}</p>
            {ownerMfaQr ? <img src={ownerMfaQr} alt="QR code for Venus owner authenticator enrollment" className="mx-auto h-44 w-44 rounded-xl border border-line bg-white p-2" /> : null}
            <Field label="Six-digit authenticator code">
              {({ id, describedBy }) => <Input id={id} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={staffMfaCode} onChange={(event) => setStaffMfaCode(event.target.value.replace(/\D/g, "").slice(0, 6))} aria-describedby={describedBy} required />}
            </Field>
            <Button type="submit" size="lg" loading={busy} disabled={staffMfaCode.trim().length !== 6}>{staffMfa.owner ? "Verify owner access" : "Verify staff access"}</Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void cancelStaffMfa()}>Cancel and sign out</Button>
          </form>
        ) : (
          <>
            <form onSubmit={submit} className="mt-6 grid gap-4" noValidate>
              <Field label="Venus account email">
                {({ id, describedBy }) => <Input id={id} type="email" autoComplete="username" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={(event) => { setEmail(event.target.value); setNotice(null); }} aria-describedby={describedBy} required />}
              </Field>
              <p className="-mt-2 text-xs text-mut">Use the email and password registered to your Venus account. Owner and staff accounts must complete the authenticator step.</p>
              <Field label="Password">
                {({ id, describedBy }) => <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-describedby={describedBy} required />}
              </Field>
              <Button type="submit" size="lg" loading={busy} disabled={!email.trim() || !password || resetting || googleBusy || passkeyBusy}>Verify and open admin</Button>
              <Button type="button" variant="ghost" size="sm" loading={resetting} disabled={!email.trim() || busy || googleBusy || passkeyBusy} onClick={() => void sendPasswordReset()}>Forgot password? Send a reset link</Button>
            </form>
            <Button type="button" variant="secondary" size="lg" className="mt-5 w-full" loading={passkeyBusy} disabled={busy || resetting || googleBusy} onClick={() => void continueWithPasskey()}>Continue with a passkey</Button>
            <p className="mt-2 text-center text-xs leading-relaxed text-mut">Use your fingerprint, face recognition, device PIN, or security key.</p>
            <OrDivider />
            <Button type="button" variant="secondary" size="lg" className="w-full" loading={googleBusy} disabled={busy || resetting || passkeyBusy} onClick={() => void continueWithGoogle()}>{!googleBusy ? <GoogleMark /> : null}Continue with Google</Button>
            <p className="mt-3 text-center text-xs leading-relaxed text-mut">Use the Google account already linked to the Venus owner email.</p>
          </>
        )}
        <ButtonLink to="/" variant="ghost" className="mt-4 w-full justify-center">
          Back to Venus
        </ButtonLink>
      </Card>
    </div>
  );
}

function OwnerPasskeyManager() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const registerPasskey = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      if (!window.isSecureContext || typeof window.PublicKeyCredential === "undefined") {
        throw new Error("Passkeys require a supported browser on a secure HTTPS page.");
      }
      const client = await getSupabase();
      const { error: registrationError } = await client.auth.registerPasskey();
      if (registrationError) throw registrationError;
      setMessage("Passkey added. You can use it the next time you sign in to Venus Admin.");
    } catch (failure) {
      setError(passkeyFailureMessage(failure, "register"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-2">
      <Button variant="secondary" size="sm" className="w-full" loading={busy} onClick={() => void registerPasskey()}>
        Add a passkey
      </Button>
      <p className="px-2 text-xs leading-relaxed text-mut">Register this device or a synced password manager for faster admin sign-in.</p>
      {message ? <p role="status" aria-live="polite" className="px-2 text-xs text-ok">{message}</p> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}

function NoStaffAccess() {
  const { user, profile, error, refresh, signOut } = useAuth();
  return (
    <div className="grid min-h-screen place-items-center bg-bg px-4 py-10">
      <Card className="w-full max-w-lg p-6 sm:p-8">
        <Logo />
        <div className="mt-6 grid size-12 place-items-center rounded-full bg-card text-mut">
          <IconShield size={22} />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink">Staff access required</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-mut">
          The Venus dashboards are for Venus owners and staff who have been granted access. You are signed in as{" "}
          <span className="font-semibold text-ink">{user?.email ?? displayName(profile, user)}</span>. If your role needs access, ask a Venus
          owner to grant it.
        </p>
        {error ? (
          <Alert tone="warning" className="mt-4" title="We could not confirm your access">
            {error}
          </Alert>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <ButtonLink to="/workspace">Go to my workspace</ButtonLink>
          {error ? (
            <Button variant="secondary" onClick={() => void refresh()}>
              Try again
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </Card>
    </div>
  );
}

function DashboardSwitcher({ access }: { access: AccessContext }) {
  const { pathname } = useRouter();
  const current = dashboardForPath(pathname);
  const options = DASHBOARDS.map((dashboard) => ({ dashboard, home: dashboardHome(dashboard, access) })).filter((option) => option.home);
  return (
    <nav aria-label="Dashboards">
      <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-mut">Dashboards</p>
      <ul className="grid min-w-0 grid-cols-1 gap-1 rounded-2xl border border-line bg-card p-1">
        {options.map(({ dashboard, home }) => {
          const active = dashboard.key === current;
          return (
            <li key={dashboard.key} className="min-w-0">
              <Link
                to={home as string}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "flex min-w-0 items-start gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors",
                  active ? "bg-surface text-ink shadow-[0_1px_2px_rgba(20,20,20,0.08)]" : "text-mut hover:bg-surface hover:text-ink",
                )}
              >
                <span className={cn("mt-0.5 shrink-0", active ? "text-link" : "")}>{dashboard.icon}</span>
                <span className="min-w-0">
                  <span className="block font-semibold">{dashboard.label}</span>
                  <span className="block text-xs leading-snug text-mut">{dashboard.description}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Shell for the admin dashboards. A fresh password or linked-owner Google
 * sign-in is required every time this layout is entered. Database RLS/RPC
 * permissions remain authoritative.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const { access, can, isStaff, user, profile, signOut, refresh } = useAuth();
  const { pathname } = useRouter();
  const [verifiedUserId, setVerifiedUserId] = useState<string | null>(null);
  const [gemmaOpen, setGemmaOpen] = useState(false);

  useEffect(() => {
    if (pathname === "/admin/saas/gemma") setGemmaOpen(true);
  }, [pathname]);

  const verifyAccount = async (userId: string) => {
    const client = await getSupabase();
    const { data: current, error: currentError } = await client.auth.getUser();
    if (currentError || current.user?.id !== userId) throw new Error("Your admin identity changed. Sign in again.");
    await refresh();
    setVerifiedUserId(userId);
  };

  if (!user || verifiedUserId !== user.id) {
    return <AdminPasswordGate key={user?.id ?? "signed-out"} onVerified={verifyAccount} />;
  }

  if (!isStaff) return <NoStaffAccess />;

  const context: AccessContext = { isOwner: access.isOwner, can };
  const current = DASHBOARDS.find((dashboard) => dashboard.key === dashboardForPath(pathname)) ?? DASHBOARDS[0];
  const items = visibleItems(current, context);
  const sections: ShellNavSection[] = items.length
    ? [
        {
          title: current.label,
          items: items.map((item) => ({ to: item.to, label: item.label, icon: item.icon, matchPrefix: item.matchPrefix })),
        },
      ]
    : [];

  const name = displayName(profile, user);

  return (
    <>
    <AppShell
      label={`${current.label} navigation`}
      className="venus-dashboard-background"
      sections={sections}
      sidebarTop={<DashboardSwitcher access={context} />}
      sidebarBottom={
        <div className="grid gap-2">
          {access.isOwner ? <OwnerPasskeyManager /> : null}
          <div className="min-w-0 px-2">
            <p className="truncate text-sm font-semibold text-ink">{name}</p>
            <p className="truncate text-xs text-mut">{access.isOwner ? "Owner" : `Staff · ${access.permissions.length} permission${access.permissions.length === 1 ? "" : "s"}`}</p>
          </div>
          <div className="flex flex-wrap gap-1">
            <ButtonLink to="/workspace" variant="ghost" size="sm">
              My workspace
            </ButtonLink>
            <Button variant="ghost" size="sm" onClick={() => void signOut()}>
              <IconLogout size={16} />
              Sign out
            </Button>
          </div>
        </div>
      }
      topbar={
        <>
          <p className="mr-auto hidden min-w-0 truncate text-sm font-semibold text-ink lg:block">{current.label}</p>
        </>
      }
    >
      {pathname === "/admin/saas/gemma" ? null : children}
    </AppShell>
    {access.isOwner ? (
      <>
        <GemmaPage embedded open={gemmaOpen} onClose={() => setGemmaOpen(false)} />
        <button
          type="button"
          onClick={() => setGemmaOpen((open) => !open)}
          aria-label={gemmaOpen ? "Close Gemma assistant" : "Open Gemma assistant"}
          aria-expanded={gemmaOpen}
          className="venus-gemma-launcher fixed bottom-5 right-5 z-[110] flex items-center gap-2 rounded-full border border-[#a8bfdc] bg-[#173b68] px-4 py-3 text-sm font-semibold text-white shadow-[0_12px_36px_rgba(8,20,40,0.42)] transition hover:bg-[#24558e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e6edf7]"
        >
          <span className="grid size-8 place-items-center rounded-full border border-[#d0dbea] bg-[#a62e43] text-base font-bold">G</span>
          <span>Gemma</span>
          <span aria-hidden="true" className="text-lg leading-none">{gemmaOpen ? "×" : "+"}</span>
        </button>
      </>
    ) : null}
    </>
  );
}
