import { Button } from '@hessabi/ui/components/button';
import { getLocale, getTranslations } from 'next-intl/server';

import { LocaleSwitcher } from '../components/locale-switcher';
import { defaultLocale, isLocale } from '../i18n/config';
import { formatDate, formatDh } from '../lib/format';

// Fixed sample values: the page only demonstrates formatting (Latin digits, Africa/Casablanca).
const SAMPLE_AMOUNT_DH = 1250;
const SAMPLE_DATE = new Date('2026-06-30T23:30:00Z');

export default async function HomePage() {
  const [t, tUnits, rawLocale] = await Promise.all([
    getTranslations('Home'),
    getTranslations('Units'),
    getLocale(),
  ]);
  const locale = isLocale(rawLocale) ? rawLocale : defaultLocale;

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground">{t('subtitle')}</p>
      </header>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="text-muted-foreground">{t('sampleAmount')}</dt>
        <dd data-testid="sample-amount">{formatDh(SAMPLE_AMOUNT_DH, tUnits('dh'))}</dd>
        <dt className="text-muted-foreground">{t('sampleDate')}</dt>
        <dd data-testid="sample-date">{formatDate(SAMPLE_DATE, locale)}</dd>
      </dl>

      <div className="flex flex-wrap items-center gap-4">
        <Button>{t('cta')}</Button>
        <LocaleSwitcher />
      </div>
    </main>
  );
}
