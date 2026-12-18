const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
/** Cryptographically random, easy-to-read meeting password, e.g. "Kx7p-R2mQ-9aZt". */
export function generatePassword(): string {
  const bytes = crypto.getRandomValues(new Uint32Array(12));
  const chars = Array.from(bytes, (b) => ALPHA[b % ALPHA.length]);
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8)].map((c) => c.join("")).join("-");
}
