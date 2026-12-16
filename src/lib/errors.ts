/**
 * Turn Supabase / PostgREST / Edge Function errors into messages that are
 * safe and useful to show customers. Database RPCs raise plain-English
 * messages, which are passed through; infrastructure codes are translated.
 */

export class FeatureUnavailableError extends Error {
  constructor(message = "This part of Venus is waiting for a scheduled database update. Please check back soon.") {
    super(message);
    this.name = "FeatureUnavailableError";
  }
}

interface ErrorLike {
  message?: unknown;
  code?: unknown;
  status?: unknown;
  details?: unknown;
}

const MISSING_OBJECT_CODES = new Set(["PGRST202", "PGRST205", "42P01", "42883"]);

export function toUserError(error: unknown, fallback = "Something went wrong. Please try again."): Error {
  if (error instanceof FeatureUnavailableError) return error;
  if (error instanceof Error && !(error as ErrorLike).code) {
    return new Error(cleanMessage(error.message) || fallback);
  }
  const candidate = (error ?? {}) as ErrorLike;
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const message = typeof candidate.message === "string" ? candidate.message : "";

  if (MISSING_OBJECT_CODES.has(code) || /Could not find the (function|table)/i.test(message)) {
    return new FeatureUnavailableError();
  }
  if (code === "42501" || /permission denied|row-level security/i.test(message)) {
    return new Error(
      /permission denied|row-level security/i.test(message)
        ? "You do not have access to this information."
        : cleanMessage(message) || "You do not have access to this information.",
    );
  }
  if (/JWT|session/i.test(message) && /expired|invalid|missing/i.test(message)) {
    return new Error("Your session has ended. Please sign in again.");
  }
  if (/Failed to fetch|NetworkError|network/i.test(message)) {
    return new Error("Venus could not be reached. Check your connection and try again.");
  }
  return new Error(cleanMessage(message) || fallback);
}

function cleanMessage(message: string): string {
  return message.replace(/^(ERROR:\s*)/i, "").trim();
}
