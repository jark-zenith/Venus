// Read the assurance-level claim from the bearer JWT after the caller has
// authenticated that same token with Supabase Auth getUser(). This helper is
// not a signature verifier and must never be used before getUser() succeeds.
export function hasAal2(req: Request): boolean {
  const authorization = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
  if (!match) return false;

  const segments = match[1].split(".");
  if (segments.length !== 3 || !segments[1]) return false;

  try {
    const normalized = segments[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as { aal?: unknown };
    return claims.aal === "aal2";
  } catch {
    return false;
  }
}
