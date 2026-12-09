import { describe, expect, it } from 'vitest';

import { RECOVERY_CODE_COUNT } from './recovery-codes.ts';

describe('RECOVERY_CODE_COUNT', () => {
  it('is 10, the number Better Auth is configured to issue', () => {
    expect(RECOVERY_CODE_COUNT).toBe(10);
  });
});
