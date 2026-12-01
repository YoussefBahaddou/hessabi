import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';

import { defaultLocale, isLocale, type Locale, LOCALE_COOKIE, TIME_ZONE } from './config';

// Static loaders: the cookie value only selects a key, it is never used to build a file path.
const messageLoaders = {
  fr: () => import('../../messages/fr.json'),
  ar: () => import('../../messages/ar.json'),
} satisfies Record<Locale, unknown>;

// next-intl "without i18n routing": the locale comes from the NEXT_LOCALE cookie.
// The cookie is untrusted input: an unknown value falls back to the default locale.
export default getRequestConfig(async () => {
  const store = await cookies();
  const cookieValue = store.get(LOCALE_COOKIE)?.value;
  const locale = isLocale(cookieValue) ? cookieValue : defaultLocale;

  return {
    locale,
    timeZone: TIME_ZONE,
    messages: (await messageLoaders[locale]()).default,
  };
});
