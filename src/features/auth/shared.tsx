import { forwardRef, useEffect, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { useRouter } from "@/app/router";
import { safeNextPath } from "@/app/routes";
import { Card, Container, Input } from "@/components/ui";
import { Logo } from "@/components/layout/Logo";
import { useAuth } from "@/lib/auth";
import { toUserError } from "@/lib/errors";
import { cn } from "@/lib/utils";

/**
 * Shared pieces for the React log-in and sign-up pages. Behaviour mirrors the
 * homepage dialog in assets/js/site.js: Supabase sends people back to the
 * homepage (an allow-listed redirect URL) after Google sign-in, email
 * confirmation and password-reset links, and the homepage script finishes
 * Google profile setup from the role stored below.
 */

/** Read by completeVenusGoogleProfile() in assets/js/site.js after Google sign-up. */
export const GOOGLE_ROLE_KEY = "venus_google_account_type";
/** Page to reopen after a Google redirect lands on the homepage (same tab only). */
export const POST_AUTH_NEXT_KEY = "venus_post_auth_next";

export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const PASSWORD_MIN = 8;

export function siteHomeUrl(): string {
  return `${window.location.origin}/`;
}

export function rememberNextPath(next: string): void {
  try {
    window.sessionStorage.setItem(POST_AUTH_NEXT_KEY, next);
  } catch {
    // Session storage can be unavailable; the homepage then simply stays put.
  }
}

/** The page to open after signing in: a same-site React route, never the auth pages themselves. */
export function useNextPath(): string {
  const { params } = useRouter();
  const next = safeNextPath(params.get("next"));
  const path = next.split("?")[0];
  return path === "/login" || path === "/signup" ? "/workspace" : next;
}

/** Leave the auth pages as soon as a session exists (already signed in, or just signed in). */
export function useRedirectWhenSignedIn(next: string): void {
  const { status } = useAuth();
  const { navigate } = useRouter();
  useEffect(() => {
    if (status === "signed_in" && next) navigate(next, { replace: true });
  }, [status, next, navigate]);
}

export function AuthLayout({
  title,
  description,
  children,
  footer,
  wide = false,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <Container className={cn("py-8 sm:py-12", wide && "lg:py-14")}>
      <div className={cn("mx-auto w-full", wide ? "max-w-6xl lg:grid lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1fr)] lg:items-center lg:gap-10 xl:gap-16" : "max-w-md")}>
        {wide ? (
          <aside className="venus-auth-story" aria-label="About Venus Digital Solutions">
            <Logo className="text-white" />
            <div className="mt-14 max-w-lg">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#a9caff]">VENUS DIGITAL SOLUTIONS · KENYA</p>
              <h2 className="mt-4 text-4xl font-bold leading-[1.04] tracking-tight text-white xl:text-5xl">Your next step starts here.</h2>
              <p className="mt-5 max-w-md text-base leading-relaxed text-blue-100/80">A single place to explore digital services, request quotations, follow projects and keep your Venus account organised.</p>
              <ul className="mt-8 grid gap-3 text-sm font-medium text-blue-50/90">
                <li className="flex items-center gap-3"><span className="venus-auth-check" aria-hidden="true">✓</span>Track quotations, payments and project progress</li>
                <li className="flex items-center gap-3"><span className="venus-auth-check" aria-hidden="true">✓</span>Keep orders, receipts and support together</li>
                <li className="flex items-center gap-3"><span className="venus-auth-check" aria-hidden="true">✓</span>Apply to join the Venus team</li>
              </ul>
            </div>
            <p className="mt-auto pt-12 text-xs font-semibold tracking-[0.16em] text-blue-100/55">BUILD · CONNECT · GROW</p>
          </aside>
        ) : null}
        <div className="mx-auto w-full max-w-xl min-w-0 lg:max-w-none">
          <h1 className="text-center text-2xl font-bold tracking-tight text-ink sm:text-[28px]">{title}</h1>
          {description ? <p className="mx-auto mt-2 max-w-sm text-center text-[15px] leading-relaxed text-mut">{description}</p> : null}
          <Card className="mt-6 p-5 sm:mt-8 sm:p-8">{children}</Card>
          {footer ? <div className="mt-5 text-center text-sm text-mut">{footer}</div> : null}
        </div>
      </div>
    </Container>
  );
}

export function OrDivider() {
  return (
    <div className="my-6 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-mut">
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
      or
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </div>
  );
}

/** Google's "G" mark, as used on the homepage sign-in button. */
export function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.91c-.58 2.96-2.26 5.48-4.73 7.18l7.63 5.91c4.45-4.1 7.17-10.14 7.17-17.56Z" />
      <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.75-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.97-6.19Z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.89l-7.63-5.91c-2.12 1.42-4.84 2.27-8.27 2.27-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 43.62 14.62 48 24 48Z" />
    </svg>
  );
}

function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {crossed ? <path d="M4 4l16 16" /> : null}
    </svg>
  );
}

/** Password field with a show/hide toggle (a pressed-state button, as on the homepage). */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(function PasswordInput(
  { className, ...props },
  ref,
) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input ref={ref} type={visible ? "text" : "password"} className={cn("pr-12", className)} {...props} />
      <button
        type="button"
        onClick={() => setVisible((value) => !value)}
        aria-pressed={visible}
        aria-label="Show password"
        className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-mut hover:bg-card hover:text-ink"
      >
        <EyeIcon crossed={visible} />
      </button>
    </div>
  );
});

/** Plain-English messages for Supabase Auth errors. */
export function authErrorMessage(error: unknown, fallback: string): string {
  const value = (error ?? {}) as { message?: unknown; code?: unknown };
  const code = typeof value.code === "string" ? value.code : "";
  const message = typeof value.message === "string" ? value.message : "";
  if (code === "invalid_credentials" || /invalid login credentials/i.test(message)) {
    return "The email or password is incorrect.";
  }
  if (code === "email_not_confirmed" || /email not confirmed/i.test(message)) {
    return "Verify your email address first: open the confirmation link Venus sent you, then log in.";
  }
  if (code === "user_already_exists" || /already registered/i.test(message)) {
    return "An account already exists for this email. Log in instead, or reset your password.";
  }
  if (code === "weak_password" || /password should/i.test(message)) {
    return message || "Choose a stronger password.";
  }
  if (code === "signup_disabled" || /signups not allowed/i.test(message)) {
    return "New sign-ups are paused right now. Please try again later.";
  }
  if (/for security purposes/i.test(message)) return message;
  if (/rate_limit/.test(code) || /rate limit|too many/i.test(message)) {
    return "Too many attempts. Please wait a few minutes and try again.";
  }
  if (/database error saving new user/i.test(message)) {
    return "Your account could not be created. Check your name and email, then try again.";
  }
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(message)) {
    return "Venus could not be reached. Check your connection and try again.";
  }
  if (/aal2|authenticator assurance/i.test(message)) {
    return "Enter the six-digit code from your authenticator app, then update your password.";
  }
  if (/invalid totp|mfa.*code|challenge/i.test(message)) {
    return "That authenticator code was not accepted. Enter the current six-digit code and try again.";
  }
  return toUserError(error, fallback).message || fallback;
}
