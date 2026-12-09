/**
 * Breached-password port (01-CONTEXT §12.1, S2-A6). Types only: no runtime code.
 *
 * The infra adapter asks Have I Been Pwned with k-anonymity: only the first 5 characters of
 * the password's SHA-1 leave the server. The port is told nothing about the member.
 */
export interface BreachChecker {
  /**
   * Resolves `true` when the password appears in a known breach, `false` when it does not.
   * Rejects when the service cannot answer (timeout, network, unexpected reply): the caller
   * decides what that means. In production it refuses the password (fail closed).
   */
  isBreached(password: string): Promise<boolean>;
}
