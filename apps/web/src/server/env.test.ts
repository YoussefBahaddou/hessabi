import { afterEach, describe, expect, it, vi } from 'vitest';

import { EnvError, parseServerEnv } from './env';

// Obviously fake, and unique so that an accidental leak is easy to spot.
const FAKE_URL = 'postgresql://hessabi_app:FAKE-PASSWORD-123@db.example.invalid/hessabi';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('parseServerEnv', () => {
  it('accepts a valid environment and applies defaults', () => {
    const env = parseServerEnv({ DATABASE_URL: FAKE_URL });
    expect(env).toEqual({ DATABASE_URL: FAKE_URL, APP_COMMIT_SHA: 'local' });
  });

  it('keeps APP_COMMIT_SHA and VERCEL_REGION when set', () => {
    const env = parseServerEnv({
      DATABASE_URL: FAKE_URL,
      APP_COMMIT_SHA: 'abc1234',
      VERCEL_REGION: 'fra1',
    });
    expect(env.APP_COMMIT_SHA).toBe('abc1234');
    expect(env.VERCEL_REGION).toBe('fra1');
  });

  it('keeps the optional Gmail variables when set and ignores unknown ones', () => {
    const env = parseServerEnv({
      DATABASE_URL: FAKE_URL,
      GMAIL_SMTP_USER: 'sender@example.test',
      GMAIL_SMTP_APP_PASSWORD: 'FAKE-APP-PASSWORD',
      SOME_UNKNOWN_VARIABLE: 'true',
    });
    expect(env.GMAIL_SMTP_USER).toBe('sender@example.test');
    expect(env.GMAIL_SMTP_APP_PASSWORD).toBe('FAKE-APP-PASSWORD');
    expect(env).not.toHaveProperty('SOME_UNKNOWN_VARIABLE');
  });

  it('names DATABASE_URL when it is missing', () => {
    expect(() => parseServerEnv({})).toThrowError(EnvError);
    expect(() => parseServerEnv({})).toThrowError(/missing: DATABASE_URL/);
  });

  it('names DATABASE_URL, and never its value, when it is invalid', () => {
    const secretValue = 'mysql://user:FAKE-PASSWORD-456@db.example.invalid/hessabi';
    let message = '';
    try {
      parseServerEnv({ DATABASE_URL: secretValue });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toMatch(/invalid: DATABASE_URL/);
    expect(message).not.toContain('FAKE-PASSWORD-456');
    expect(message).not.toContain('db.example.invalid');
    expect(message).not.toContain('mysql');
  });

  it('rejects a value that is not a URL without echoing it', () => {
    const notAUrl = 'FAKE-PASSWORD-789 not a url';
    expect(() => parseServerEnv({ DATABASE_URL: notAUrl })).toThrowError(/invalid: DATABASE_URL/);
    expect(() => parseServerEnv({ DATABASE_URL: notAUrl })).not.toThrowError(/FAKE-PASSWORD-789/);
  });

  it('treats an empty APP_COMMIT_SHA as invalid and reports only its name', () => {
    expect(() => parseServerEnv({ DATABASE_URL: FAKE_URL, APP_COMMIT_SHA: '' })).toThrowError(
      /invalid: APP_COMMIT_SHA/,
    );
  });
});

describe('getServerEnv', () => {
  it('does not read the environment when the module is imported', async () => {
    vi.stubEnv('DATABASE_URL', undefined);
    await expect(import('./env')).resolves.toBeDefined();
  });

  it('parses on the first call and memoizes the result', async () => {
    vi.stubEnv('DATABASE_URL', FAKE_URL);
    const { getServerEnv } = await import('./env');
    const first = getServerEnv();
    vi.stubEnv('DATABASE_URL', 'mysql://changed.example.invalid/hessabi');
    expect(getServerEnv()).toBe(first);
    expect(getServerEnv().DATABASE_URL).toBe(FAKE_URL);
  });

  it('throws on the first call when DATABASE_URL is missing, then recovers once set', async () => {
    vi.stubEnv('DATABASE_URL', undefined);
    const { getServerEnv } = await import('./env');
    expect(() => getServerEnv()).toThrowError(/missing: DATABASE_URL/);
    vi.stubEnv('DATABASE_URL', FAKE_URL);
    expect(getServerEnv().DATABASE_URL).toBe(FAKE_URL);
  });
});
