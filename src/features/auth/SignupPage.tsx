import { useRef, useState, type FormEvent } from "react";
import { Link } from "@/app/router";
import { Alert, Button, Checkbox, Field, Input, Spinner } from "@/components/ui";
import { markConsentPending, useAuth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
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

/**
 * Account types offered at sign-up, matching the homepage dialog in
 * assets/js/site.js. Freelancer accounts are not offered here. The database
 * sign-up trigger turns "team_applicant" into a Venus team application.
 */
type SignupRole = "client" | "team_applicant";

const ROLES: ReadonlyArray<{ value: SignupRole; title: string; description: string }> = [
  { value: "client", title: "I’m a client", description: "Order services, approve quotations, pay milestones and follow your projects." },
  { value: "team_applicant", title: "Join the Venus team", description: "Apply to work with Venus. The team reviews every application by hand." },
];

const NAME_MAX = 80;

type FieldKey = "firstName" | "lastName" | "email" | "password" | "confirm" | "terms";
type Busy = "password" | "google" | null;

export default function SignupPage() {
  const { status, refresh } = useAuth();
  const next = useNextPath();
  useRedirectWhenSignedIn(next);

  const [role, setRole] = useState<SignupRole>("client");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [terms, setTerms] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const lastRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLDivElement>(null);

  const loginHref = next === "/workspace" ? "/login" : `/login?next=${encodeURIComponent(next)}`;

  const focusField = (key: FieldKey) => {
    if (key === "terms") termsRef.current?.querySelector("input")?.focus();
    else ({ firstName: firstRef, lastName: lastRef, email: emailRef, password: passwordRef, confirm: confirmRef })[key].current?.focus();
  };

  const validate = (): boolean => {
    const errors: Partial<Record<FieldKey, string>> = {};
    const first = firstName.trim();
    const last = lastName.trim();
    if (!first) errors.firstName = "Enter your first name.";
    else if (first.length > NAME_MAX) errors.firstName = `Use at most ${NAME_MAX} characters.`;
    if (!last) errors.lastName = "Enter your last name.";
    else if (last.length > NAME_MAX) errors.lastName = `Use at most ${NAME_MAX} characters.`;
    if (!EMAIL_PATTERN.test(email.trim())) errors.email = "Enter a valid email address.";
    if (password.length < PASSWORD_MIN) errors.password = `Use at least ${PASSWORD_MIN} characters.`;
    else if (confirm !== password) errors.confirm = "The passwords do not match.";
    if (!terms) errors.terms = "Please agree to the Terms & Conditions and Privacy Policy.";
    setFieldErrors(errors);
    const firstError = (Object.keys(errors) as FieldKey[])[0];
    if (firstError) {
      focusField(firstError);
      return false;
    }
    return true;
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    if (!validate()) return;
    setBusy("password");
    const address = email.trim();
    try {
      // Consent rows are written once a session exists (recordPendingConsent in lib/auth.tsx), as on the homepage.
      markConsentPending();
      const client = await getSupabase();
      const { data, error: signUpError } = await client.auth.signUp({
        email: address,
        password,
        options: {
          data: { first_name: firstName.trim(), last_name: lastName.trim(), account_type: role },
          emailRedirectTo: siteHomeUrl(),
        },
      });
      if (signUpError) throw signUpError;
      if (data.session) {
        setNotice("Your account is ready. Opening your workspace…");
        await refresh();
        return;
      }
      setCreated(address);
      setPassword("");
      setConfirm("");
      setBusy(null);
    } catch (failure) {
      setError(authErrorMessage(failure, "Your account could not be created. Please try again."));
      setBusy(null);
    }
  };

  const onGoogle = async () => {
    if (busy) return;
    setError(null);
    setNotice(null);
    if (!terms) {
      setFieldErrors({ terms: "Please agree to the Terms & Conditions and Privacy Policy before continuing." });
      focusField("terms");
      return;
    }
    setFieldErrors({});
    setBusy("google");
    try {
      // The homepage (completeVenusGoogleProfile in site.js) reads this role after Google returns.
      try {
        window.sessionStorage.setItem(GOOGLE_ROLE_KEY, role);
      } catch {
        throw new Error("Your browser blocked storage that Google sign-up needs. Please sign up with email instead.");
      }
      markConsentPending();
      rememberNextPath(next);
      const client = await getSupabase();
      const { error: oauthError } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: siteHomeUrl(), queryParams: { prompt: "select_account" } },
      });
      if (oauthError) throw oauthError;
      setNotice("Connecting to Google…");
    } catch (failure) {
      try {
        window.sessionStorage.removeItem(GOOGLE_ROLE_KEY);
      } catch {
        // Ignore unavailable storage.
      }
      setError(authErrorMessage(failure, "Google sign-up could not be started."));
      setBusy(null);
    }
  };

  if (status !== "signed_out") {
    return (
      <AuthLayout title="Create your Venus account">
        <div className="grid place-items-center py-6">
          <Spinner label={status === "signed_in" ? "Opening your workspace" : "Checking your session"} />
        </div>
      </AuthLayout>
    );
  }

  if (created) {
    return (
      <AuthLayout
        title="Check your email"
        footer={
          <>
            Already confirmed?{" "}
            <Link to={loginHref} className="font-semibold text-link hover:underline">
              Log in
            </Link>
          </>
        }
      >
        <Alert tone="success" title="Your account has been created">
          Venus sent a confirmation link to <strong className="break-all text-ink">{created}</strong>. Open it to verify your address, then log
          in. The link opens the Venus homepage. After you sign in, verify your phone in Settings to claim 20,000 Venus City coins.
        </Alert>
        <p className="mt-4 text-sm leading-relaxed text-mut">
          No email after a few minutes? Check your spam folder. If the address was wrong, you can{" "}
          <Button variant="link" className="text-sm" onClick={() => setCreated(null)}>
            sign up again
          </Button>
          .
        </p>
      </AuthLayout>
    );
  }

  const disabled = busy !== null;

  return (
    <AuthLayout
      wide
      title="Create your Venus account"
      description="Order digital services and follow quotations, payments and projects, or apply to join the Venus team. Verify your phone after sign-up to claim 20,000 Venus City coins."
      footer={
        <>
          Already have an account?{" "}
          <Link to={loginHref} className="font-semibold text-link hover:underline">
            Log in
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

      <fieldset className="grid gap-2.5">
        <legend className="mb-2 text-sm font-semibold text-ink">Account type</legend>
        {ROLES.map((option) => (
          <label
            key={option.value}
            className={cn(
              "flex cursor-pointer gap-3 rounded-xl border p-3.5 transition-colors",
              role === option.value ? "border-acc bg-acc-soft" : "border-line hover:bg-card",
            )}
          >
            <input
              type="radio"
              name="account_type"
              value={option.value}
              checked={role === option.value}
              onChange={() => setRole(option.value)}
              disabled={disabled}
              className="mt-1 size-4 shrink-0 accent-[#2f63d9]"
            />
            <span>
              <span className="block text-sm font-semibold text-ink">{option.title}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-mut">{option.description}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <form onSubmit={onSubmit} noValidate className="mt-6 grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" error={fieldErrors.firstName}>
            {({ id, describedBy, invalid }) => (
              <Input
                ref={firstRef}
                id={id}
                autoComplete="given-name"
                maxLength={NAME_MAX}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                required
              />
            )}
          </Field>
          <Field label="Last name" error={fieldErrors.lastName}>
            {({ id, describedBy, invalid }) => (
              <Input
                ref={lastRef}
                id={id}
                autoComplete="family-name"
                maxLength={NAME_MAX}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                required
              />
            )}
          </Field>
        </div>
        <Field label="Email address" error={fieldErrors.email}>
          {({ id, describedBy, invalid }) => (
            <Input
              ref={emailRef}
              id={id}
              type="email"
              autoComplete="email"
              inputMode="email"
              maxLength={254}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          )}
        </Field>
        <Field label="Password" hint={`At least ${PASSWORD_MIN} characters.`} error={fieldErrors.password}>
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
        <Field label="Confirm password" error={fieldErrors.confirm}>
          {({ id, describedBy, invalid }) => (
            <PasswordInput
              ref={confirmRef}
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
        <div ref={termsRef} className="grid gap-1">
          <Checkbox
            checked={terms}
            onChange={(event) => setTerms(event.target.checked)}
            aria-invalid={Boolean(fieldErrors.terms)}
            label={
              <>
                I agree to the Venus{" "}
                <a href="/terms" target="_blank" rel="noopener" className="font-semibold text-link hover:underline">
                  Terms &amp; Conditions
                </a>{" "}
                and{" "}
                <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-link hover:underline">
                  Privacy Policy
                </a>
                .
              </>
            }
          />
          {fieldErrors.terms ? <p className="pl-7.5 text-xs font-medium text-er">{fieldErrors.terms}</p> : null}
        </div>
        <Button type="submit" size="lg" loading={busy === "password"} disabled={disabled}>
          {role === "team_applicant" ? "Create account and apply" : "Create account"}
        </Button>
      </form>

      <OrDivider />
      <Button variant="secondary" size="lg" className="w-full" onClick={onGoogle} loading={busy === "google"} disabled={disabled}>
        {busy === "google" ? null : <GoogleMark />}
        Sign up with Google
      </Button>
      <p className="mt-3 text-center text-xs leading-relaxed text-mut">
        Google sign-up returns you to the Venus homepage, which finishes setting up your account.
      </p>
    </AuthLayout>
  );
}
