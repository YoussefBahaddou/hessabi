import '@hessabi/ui/globals.css';

import type { Metadata } from 'next';
import { IBM_Plex_Sans_Arabic } from 'next/font/google';
import type { ReactNode } from 'react';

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

// `lang` and `dir` become dynamic with next-intl (T9).
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" dir="ltr" className={plexArabic.variable}>
      <body>{children}</body>
    </html>
  );
}
