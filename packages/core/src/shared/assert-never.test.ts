import { describe, it, expect } from 'vitest';

import { assertNever } from './assert-never.ts';

describe('assertNever', () => {
  it('throws with the default message and the serialized value', () => {
    expect(() => assertNever('x' as never)).toThrow('Unexpected value: "x"');
  });

  it('throws with a custom message', () => {
    expect(() => assertNever(42 as never, 'Unknown kind')).toThrow('Unknown kind: 42');
  });
});
