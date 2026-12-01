import { type Locale, TIME_ZONE } from '../i18n/config';

// One number format for amounts in every locale (ADR-0006): space grouping, Latin digits.
// The tag is 'fr', not 'fr-MA': CLDR's fr-MA groups with a dot ("1.250"), 'fr' with U+202F.
const amountFormat = new Intl.NumberFormat('fr', {
  maximumFractionDigits: 0,
  useGrouping: true,
});

// Money is an integer number of dirhams. `unit` is the translated unit (Units.dh).
export function formatDh(amount: number, unit: string): string {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError('Amount must be a safe integer number of dirhams');
  }
  return `${amountFormat.format(amount)} ${unit}`;
}

// Calendar dates are shown in Africa/Casablanca with Latin digits, in French or Arabic.
export function formatDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-MA' : 'fr-MA', {
    timeZone: TIME_ZONE,
    dateStyle: 'long',
    numberingSystem: 'latn',
  }).format(date);
}
