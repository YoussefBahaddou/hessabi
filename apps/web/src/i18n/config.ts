// Locale settings shared by the server and the client (ADR-0006). No locale prefix in URLs.
export const locales = ['fr', 'ar'] as const;

export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = 'fr';

export const LOCALE_COOKIE = 'NEXT_LOCALE';

// Display time zone. Timestamps are stored in UTC.
export const TIME_ZONE = 'Africa/Casablanca';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (locales as readonly string[]).includes(value);
}

export function directionOf(locale: Locale): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}
