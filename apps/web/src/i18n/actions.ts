'use server';

import { cookies } from 'next/headers';

import { isLocale, LOCALE_COOKIE } from './config';

const ONE_YEAR_IN_SECONDS = 60 * 60 * 24 * 365;

// Server actions are public endpoints: validate the argument, never trust the client type.
export async function setLocale(locale: string): Promise<void> {
  if (!isLocale(locale)) {
    throw new Error('Unsupported locale');
  }

  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, {
    path: '/',
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    maxAge: ONE_YEAR_IN_SECONDS,
  });
}
