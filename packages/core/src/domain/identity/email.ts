/** Longest valid e-mail address (RFC 5321 path limit, as used by the database column). */
const MAX_EMAIL_LENGTH = 254;

/** Canonical form of an address: trimmed and lower-cased. Stored and compared in this form. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * A cheap sanity check, not a validator: exactly one `@`, a non-empty local part, a dot in
 * the domain, at most 254 characters and no whitespace. Whether the address really exists
 * is only known when mail is delivered. The input is checked as given: call
 * `normalizeEmail` first.
 */
export function isPlausibleEmail(value: string): boolean {
  if (value.length === 0 || value.length > MAX_EMAIL_LENGTH) return false;
  // Any whitespace, so that a line break can never reach a mail header.
  if (/\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@')) return false;
  return value.includes('.', at + 1);
}
