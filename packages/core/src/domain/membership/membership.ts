/** A ledger has exactly two members, in position 1 (member A) or 2 (member B). */
export const MEMBER_POSITIONS = [1, 2] as const;

export type MemberPosition = (typeof MEMBER_POSITIONS)[number];

export const MAX_LEDGER_MEMBERS = 2;

export type LedgerMembership = {
  userId: string;
  position: MemberPosition;
  joinedAt: Date;
  leftAt: Date | null;
};

export type MembershipError = 'too_many_members' | 'duplicate_position' | 'duplicate_user';

/** Active from `joinedAt` (inclusive) until `leftAt` (exclusive); never left means active. */
export function isActiveMembership(membership: LedgerMembership, now: Date): boolean {
  if (membership.joinedAt.getTime() > now.getTime()) return false;
  return membership.leftAt === null || membership.leftAt.getTime() > now.getTime();
}

/**
 * The other member of the ledger, or `null`.
 *
 * `userId` must itself be a member that has not left: a stranger never learns who the
 * members are. A member counts as active here when `leftAt` is null, because this function
 * has no clock (see `isActiveMembership` for the time-aware rule).
 */
export function counterpartOf(
  members: readonly LedgerMembership[],
  userId: string,
): LedgerMembership | null {
  const active = members.filter((member) => member.leftAt === null);
  if (!active.some((member) => member.userId === userId)) return null;
  return active.find((member) => member.userId !== userId) ?? null;
}

/**
 * Structural errors of a set of memberships, each reported once and in a fixed order.
 * Every row counts, including a member who has left: positions are unique per ledger
 * for ever, and a third member is refused by the database trigger.
 */
export function validateMemberships(members: readonly LedgerMembership[]): MembershipError[] {
  const errors: MembershipError[] = [];
  if (members.length > MAX_LEDGER_MEMBERS) errors.push('too_many_members');
  if (new Set(members.map((member) => member.position)).size !== members.length) {
    errors.push('duplicate_position');
  }
  if (new Set(members.map((member) => member.userId)).size !== members.length) {
    errors.push('duplicate_user');
  }
  return errors;
}
