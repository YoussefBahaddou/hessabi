export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordRejection = 'too_short' | 'too_long' | 'contains_context';

export type PasswordCheck = { ok: true } | { ok: false; reason: PasswordRejection };

export type PasswordContext = { email: string; name: string };

/** Shorter personal words are too common to forbid (they would reject many good passwords). */
const MIN_CONTEXT_WORD_LENGTH = 4;

/** Length in Unicode code points: an emoji counts as one character, not two. */
function codePointLength(text: string): number {
  return [...text].length;
}

/**
 * Hessabi's password rules (01-CONTEXT §12.1): 12 to 128 code points, no composition rules.
 * The only content rule is that the password must not be built from the member's own data:
 * the e-mail's local part, the name (each if at least 4 characters) or the product name.
 * Whether the password was leaked is a separate check (`BreachChecker`).
 */
export function checkPassword(password: string, context: PasswordContext): PasswordCheck {
  // A code point takes at most 2 UTF-16 units, so more than 2 × max units is certainly too
  // long. This avoids spreading a huge string into an array.
  const length = password.length > PASSWORD_MAX_LENGTH * 2 ? Infinity : codePointLength(password);
  if (length < PASSWORD_MIN_LENGTH) return { ok: false, reason: 'too_short' };
  if (length > PASSWORD_MAX_LENGTH) return { ok: false, reason: 'too_long' };

  const lowered = password.toLowerCase();
  const email = context.email.trim().toLowerCase();
  const at = email.indexOf('@');
  const localPart = at === -1 ? email : email.slice(0, at);
  const containsContext = [localPart, context.name.trim().toLowerCase(), 'hessabi'].some(
    (word) => codePointLength(word) >= MIN_CONTEXT_WORD_LENGTH && lowered.includes(word),
  );
  return containsContext ? { ok: false, reason: 'contains_context' } : { ok: true };
}
