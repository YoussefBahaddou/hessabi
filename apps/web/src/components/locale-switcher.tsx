'use client';

import { Button } from '@hessabi/ui/components/button';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { setLocale } from '../i18n/actions';
import { type Locale, locales } from '../i18n/config';

export function LocaleSwitcher() {
  const t = useTranslations('LocaleSwitcher');
  const current = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function choose(locale: Locale) {
    startTransition(async () => {
      await setLocale(locale);
      router.refresh();
    });
  }

  return (
    <div role="group" aria-label={t('label')} className="flex items-center gap-2">
      {locales.map((locale) => (
        <Button
          key={locale}
          type="button"
          size="sm"
          variant={locale === current ? 'default' : 'outline'}
          aria-pressed={locale === current}
          disabled={isPending}
          lang={locale}
          onClick={() => {
            choose(locale);
          }}
        >
          {t(locale)}
        </Button>
      ))}
    </div>
  );
}
