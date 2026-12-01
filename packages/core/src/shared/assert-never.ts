/**
 * Exhaustiveness check: the compiler rejects a call whose argument is not `never`.
 * If it is ever reached at runtime, it throws.
 */
export function assertNever(value: never, message = 'Unexpected value'): never {
  throw new Error(`${message}: ${JSON.stringify(value)}`);
}
