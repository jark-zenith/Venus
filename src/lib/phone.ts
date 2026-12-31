/** Kenyan mobile numbers, stored and compared as +2547XXXXXXXX or +2541XXXXXXXX. */
export function normalizeKenyanPhone(input: string): string | null {
  const digits = input.replace(/[^0-9]/g, "");
  if (/^254[17][0-9]{8}$/.test(digits)) return `+${digits}`;
  if (/^0[17][0-9]{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  if (/^[17][0-9]{8}$/.test(digits)) return `+254${digits}`;
  return null;
}

export function phoneConfirmed(user: { phone?: string | null; phone_confirmed_at?: string | null } | null | undefined): boolean {
  return Boolean(user?.phone && user.phone_confirmed_at);
}
