import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Access check for the e-mail proof-of-concept route (ADR-0007, context section 6, rule 9).
 *
 * Pure: it receives the three raw inputs and decides. Disabled by default: only the exact
 * string `true` switches the route on. Fails closed: with no secret configured, nobody gets in.
 */
export type PocAuthDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly status: 404 | 401 };

export interface PocAuthInput {
  /** `EMAIL_POC_ENABLED`. */
  readonly enabled: string | undefined;
  /** `EMAIL_POC_SECRET`. */
  readonly secret: string | undefined;
  /** The `Authorization` request header, or `null` when absent. */
  readonly authorizationHeader: string | null;
}

const BEARER = /^Bearer[ \t]+(\S+)$/i;

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Compares the SHA-256 digests of both values with `timingSafeEqual`. Digests always have the
 * same length, so neither the length nor the content of the secret leaks through timing, and
 * `timingSafeEqual` never throws on a length mismatch.
 */
function secretsMatch(provided: string, expected: string): boolean {
  return timingSafeEqual(sha256(provided), sha256(expected));
}

export function authorizePocRequest(input: PocAuthInput): PocAuthDecision {
  if (input.enabled !== 'true') return { allowed: false, status: 404 };

  const expected = input.secret;
  if (expected === undefined || expected === '') return { allowed: false, status: 401 };

  const provided = BEARER.exec(input.authorizationHeader ?? '')?.[1];
  if (provided === undefined) return { allowed: false, status: 401 };

  return secretsMatch(provided, expected) ? { allowed: true } : { allowed: false, status: 401 };
}
