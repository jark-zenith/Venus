import { useRef, useState, type FormEvent } from "react";
import { Link, useRouter } from "@/app/router";
import { Alert, Button, Field, Input, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import {
  AuthLayout,
  authErrorMessage,
  EMAIL_PATTERN,
  GOOGLE_ROLE_KEY,
  GoogleMark,
  OrDivider,
  PASSWORD_MIN,
  PasswordInput,
  rememberNextPath,
  siteHomeUrl,
  useNextPath,
  useRedirectWhenSignedIn,
} from "./shared";

type Mode = "signin" | "reset" | "update";
type Busy = "password" | "google" | "reset" | "update" | null;

export default function LoginPage() {
  const { params } = useRouter();
  const { status, refresh } = useAuth();
  const next = useNextPath();
  const [mode, setMode] = useState<Mode>(() => {
    const requested = params.get("mode");
    return requested === "reset" || requested === "update" ? requested : "signin";
  });
  useRedirectWhenSignedIn(mode === "update" ? "" : next);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string; confirm?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(() =>
    params.get("reason") === "idle" ? "For your security you were signed out after 30 minutes without activity. Enter your password to continue." : null,
  );
  const [busy, setBusy] = useState<Busy>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const signupHref = next === "/workspace" ? "/signup" : `/signup?next=${encodeURIComponent(next)}`;

  const switchMode = (value: Mode) => {
    setMode(value);
    setError(null);
    setNotice(null);
    setFieldErrors({});
    window.requestAnimationFrame(() => emailRef.current?.focus());
  };

  const checkEmail = (): string | null => {
    const address = email.trim();
    if (!EMAIL_PATTERN.test(address)) {
      setFieldErrors({ email: "Enter the email address for your Venus account." });
      emailRef.current?.focus();
      return null;
    }
    return address;
  };

  const onSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    const address = checkEmail();
    if (!address) return;
    if (!password) {
      setFieldErrors({ password: "Enter your password." });
      passwordRef.current?.focus();
      return;
    }
    setFieldErrors({});
    setBusy("password");
    try {
      const client = await getSupabase();
      const { error: signInError } = await client.auth.signInWithPassword({ email: address, password });
      if (signInError) throw signInError;
      setNotice("Signed in. Opening your workspace…");
      // Load the profile and access now so protected pages see the session straight away.
      await refresh();
    } catch (failure) {
      setError(authErrorMessage(failure, "We could not log you in. Please try again."));
      setBusy(null);
    }
  };

  const onGoogle = async () => {
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy("google");
    try {
      // Signing in (not signing up): clear any half-finished Google sign-up role, as the homepage does.
      try {
        window.sessionStorage.removeItem(GOOGLE_ROLE_KEY);
      } catch {
        // Ignore unavailable storage.
      }
      rememberNextPath(next);
      const client = await getSupabase();
      const { error: oauthError } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: siteHomeUrl(), queryParams: { prompt: "select_account" } },
      });
      if (oauthError) throw oauthError;
      setNotice("Connecting to Google…");
    } catch (failure) {
      setError(authErrorMessage(failure, "Google sign-in could not be started."));
      setBusy(null);
    }
  };

  const onUpdatePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    if (password.length < PASSWORD_MIN) {
      setFieldErrors({ password: `Use at least ${PASSWORD_MIN} characters.` });
      passwordRef.current?.focus();
      return;
    }
    if (confirm !== password) {
      setFieldErrors({ confirm: "The passwords do not match." });
      return;
    }
    setFieldErrors({});
    setBusy("update");
    try {
      const client = await getSupabase();
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) throw updateError;
      await client.auth.signOut();
      setPassword("");
      setConfirm("");
      setMode("signin");
      setNotice("Password updated. Log in with your new password.");
    } catch (failure) {
      setError(authErrorMessage(failure, "Your password could not be updated. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const onReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    const address = checkEmail();
    if (!address) return;
    setFieldErrors({});
    setBusy("reset");
    try {
      const client = await getSupabase();
      const { error: resetError } = await client.auth.resetPasswordForEmail(address, { redirectTo: siteHomeUrl() });
      if (resetError) throw resetError;
      setNotice(
        "If an account exists for that email, a password reset link has been sent. The link opens the Venus homepage, where you can choose a new password.",
      );
    } catch (failure) {
      setError(authErrorMessage(failure, "The reset link could not be sent. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  if (status !== "signed_out" && mode !== "update") {
    return (
      <AuthLayout title="Log in to Venus">
        <div className="grid place-items-center py-6">
          <Spinner label={status === "signed_in" ? "Opening your workspace" : "Checking your session"} />
        </div>
      </AuthLayout>
    );
  }

  const emailField = (
    <Field label="Email address" error={fieldErrors.email}>
      {({ id, describedBy, invalid }) => (
        <Input
          ref={emailRef}
          id={id}
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          className="text-base sm:text-[15px]"
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
      )}
    </Field>
  );

  return (
    <AuthLayout
      title={mode === "reset" ? "Reset your password" : mode === "update" ? "Choose a new password" : "Log in to Venus"}
      description={
        mode === "reset"
          ? "Enter your account email and Venus will send you a link to choose a new password."
          : mode === "update"
            ? "Enter a new password for your Venus account."
            : "Follow your orders, quotations, payments and projects. Venus keeps your session on this device so you can return without signing in each time."
      }
      footer={
        <>
          New to Venus?{" "}
          <Link to={signupHref} className="font-semibold text-link hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <div aria-live="polite">
        {error ? (
          <Alert tone="danger" className="mb-5">
            {error}
          </Alert>
        ) : null}
        {notice ? (
          <Alert tone="success" className="mb-5">
            {notice}
          </Alert>
        ) : null}
      </div>

      {mode === "signin" ? (
        <>
          <form onSubmit={onSignIn} noValidate className="grid gap-4">
            {emailField}
            <Field label="Password" error={fieldErrors.password}>
              {({ id, describedBy, invalid }) => (
                <PasswordInput
                  ref={passwordRef}
                  id={id}
                  autoComplete="current-password"
                  enterKeyHint="go"
                  className="text-base sm:text-[15px]"
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              )}
            </Field>
            <div className="-mt-1 flex justify-end">
              <Button variant="link" className="text-sm" onClick={() => switchMode("reset")}>
                Forgot password?
              </Button>
            </div>
            <Button type="submit" size="lg" loading={busy === "password"} disabled={busy !== null}>
              Log in
            </Button>
          </form>
          <OrDivider />
          <Button variant="secondary" size="lg" className="w-full" onClick={onGoogle} loading={busy === "google"} disabled={busy !== null}>
            {busy === "google" ? null : <GoogleMark />}
            Continue with Google
          </Button>
          <p className="mt-3 text-center text-xs leading-relaxed text-mut">Google sign-in returns you to the Venus homepage.</p>
        </>
      ) : mode === "update" ? (
        <form onSubmit={onUpdatePassword} noValidate className="grid gap-4">
          <Field label="New password" hint={`At least ${PASSWORD_MIN} characters.`} error={fieldErrors.password}>
            {({ id, describedBy, invalid }) => (
              <PasswordInput
                ref={passwordRef}
                id={id}
                autoComplete="new-password"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            )}
          </Field>
          <Field label="Confirm new password" error={fieldErrors.confirm}>
            {({ id, describedBy, invalid }) => (
              <PasswordInput
                id={id}
                autoComplete="new-password"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                required
              />
            )}
          </Field>
          <Button type="submit" size="lg" loading={busy === "update"} disabled={busy !== null}>
            Update password
          </Button>
        </form>
      ) : (
        <form onSubmit={onReset} noValidate className="grid gap-4">
          {emailField}
          <Button type="submit" size="lg" loading={busy === "reset"} disabled={busy !== null}>
            Send reset link
          </Button>
          <Button variant="link" className="justify-self-center text-sm" onClick={() => switchMode("signin")}>
            Back to log in
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
