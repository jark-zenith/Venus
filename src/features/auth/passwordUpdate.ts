import type { SupabaseClient } from "@supabase/supabase-js";

/** Shown when a reset link cannot open a recovery session. */
export const EXPIRED_RECOVERY_MESSAGE =
  "This password reset link is invalid or has expired. Request a new link and open the latest email from Venus.";

type Factor = { id: string; status: string };

/**
 * Password recovery and the admin reset email both finish on the React login
 * page. A verified authenticator leaves that recovery session at AAL1, and
 * Supabase then refuses updateUser until the session is raised to AAL2.
 */
export async function recoveryPasswordNeedsAuthenticator(client: SupabaseClient): Promise<boolean> {
  const { data: factors, error: factorsError } = await client.auth.mfa.listFactors();
  if (factorsError) throw factorsError;
  const verified = ((factors?.totp ?? []) as Factor[]).some((factor) => factor.status === "verified");
  if (!verified) return false;

  const { data: assurance, error: assuranceError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError) throw assuranceError;
  return assurance?.currentLevel !== "aal2";
}

export async function updateRecoveryPassword(
  client: SupabaseClient,
  password: string,
  authenticatorCode?: string,
): Promise<void> {
  if (await recoveryPasswordNeedsAuthenticator(client)) {
    const code = (authenticatorCode ?? "").trim();
    if (!/^\d{6}$/.test(code)) {
      throw new Error("Enter the six-digit code from your authenticator app.");
    }
    const { data: factors, error: factorsError } = await client.auth.mfa.listFactors();
    if (factorsError) throw factorsError;
    const factor = ((factors?.totp ?? []) as Factor[]).find((item) => item.status === "verified");
    if (!factor) throw new Error("Your authenticator could not be checked. Request a new reset link and try again.");
    const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({ factorId: factor.id });
    if (challengeError || !challenge?.id) {
      throw challengeError ?? new Error("The authenticator check could not be started. Please try again.");
    }
    const { error: verifyError } = await client.auth.mfa.verify({
      factorId: factor.id,
      challengeId: challenge.id,
      code,
    });
    if (verifyError) throw verifyError;
  }

  const { error: updateError } = await client.auth.updateUser({ password });
  if (updateError) throw updateError;
}

/** Supabase puts an expired or reused email link in the URL hash or query. */
export function isExpiredRecoveryRedirect(hash: string, search: string): boolean {
  const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const code = hashParams.get("error_code") || query.get("error_code") || "";
  const error = hashParams.get("error") || query.get("error") || "";
  const description = `${hashParams.get("error_description") || ""} ${query.get("error_description") || ""}`;
  return code === "otp_expired" || /expired|invalid/i.test(description) || (error === "access_denied" && Boolean(code || description.trim()));
}
