import '@hessabi/ui/globals.css';

import { DirectionProvider } from '@radix-ui/react-direction';
import type { Metadata } from 'next';
import { IBM_Plex_Sans_Arabic } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';

import { defaultLocale, directionOf, isLocale } from '../i18n/config';

// Self-hosted at build time by next/font: no third-party request at runtime (spec 11.6).
const plexArabic = IBM_Plex_Sans_Arabic({
  weight: ['400', '500', '600', '700'],
  subsets: ['arabic', 'latin'],
  variable: '--font-plex-arabic',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Hessabi',
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const dir = directionOf(isLocale(locale) ? locale : defaultLocale);

  return (
    <html lang={locale} dir={dir} className={plexArabic.variable}>
      <body>
        <NextIntlClientProvider>
          <DirectionProvider dir={dir}>{children}</DirectionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
