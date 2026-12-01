# ADR-0006: Internationalisation without a locale prefix

- Status: Accepted
- Date: 2026-12-01

## Context

- **Product needs.** Hessabi is used by exactly two members. The default language is French, Arabic (right-to-left) must work from the first screen, and English will be added later as one more translation file (spec requirements PAR-01 and I18N-01 to I18N-03; planning decision A8). Amounts are whole Moroccan dirhams, shown as "1 250 DH" with Latin digits.
- **No public pages.** The application is private and behind authentication from Lot 1. Search-engine indexing and shareable per-language URLs are not needed, and the layout already sends `robots: noindex`.
- **Platform facts verified on 2026-12-01** (Node 26.13.1, ICU 78.3, tz database 2026e; Next.js 16.4.6; next-intl 4.16.1):
  - next-intl supports a setup "without i18n routing": a `getRequestConfig` function decides the locale for each request, and no `proxy.ts` (the Next.js 16 name of `middleware.ts`) is needed. The function must return `locale`.
  - `Intl.NumberFormat('fr-MA')` groups thousands with a **dot** (`1.250`), because CLDR's Moroccan French uses `.` as group separator. `Intl.NumberFormat('fr')` groups with U+202F, a narrow no-break space (`1 250`). `ar-MA` also uses a dot; plain `ar` uses commas.
  - `Intl.DateTimeFormat('ar-MA', { numberingSystem: 'latn' })` gives Latin digits and the Moroccan month names (for example "1 يوليوز 2026").
  - The tz database 2026e and Windows ("Morocco Standard Time") both put `Africa/Casablanca` at UTC+0 from October 2026 onward, and at UTC+1 during parts of earlier years. The offset of Morocco has therefore changed over time and may change again.

## Decision

- **Locale source.** We use next-intl **without locale routing**. URLs carry no `/fr` or `/ar` prefix. The locale comes from the `NEXT_LOCALE` cookie, and the default is `fr`. Later, the signed-in member's profile preference will choose the initial language, and the cookie will remain the per-device override.
- **Validation.** The cookie is untrusted input. `getRequestConfig` accepts it only if `isLocale()` says it is one of `fr` or `ar`, and falls back to `fr` otherwise. Message files are loaded through a static map (`fr` and `ar` keys), so a cookie value is never used to build a file path.
- **Switching.** A server action `setLocale(locale)` validates its argument and sets the cookie (`path=/`, `sameSite=lax`, `httpOnly`, `secure` in production, one year). A client component `LocaleSwitcher` calls it and then `router.refresh()`.
- **No `proxy.ts` and no `middleware.ts`** exist in `apps/web`.
- **Document language and direction.** The root layout sets `<html lang dir>` from the locale: `ar` is `rtl`, everything else `ltr`. It also wraps the tree in `NextIntlClientProvider` and in the Radix `DirectionProvider`, so Radix components follow the direction.
- **Arabic with Latin digits.** Arabic is right-to-left but uses Latin digits (0 to 9) everywhere. Dates are formatted with `numberingSystem: 'latn'`.
- **One number format for amounts, in every locale.** `formatDh(amount, unit)` throws unless `amount` is a safe integer, formats it with `Intl.NumberFormat('fr', { maximumFractionDigits: 0, useGrouping: true })`, and appends a space and the translated unit ("DH" or "درهم"). This gives "1 250 DH" and "1 250 درهم", with the same grouping in both languages.
  - The tag is `fr`, **not `fr-MA`**: the first plan named `fr-MA`, but that locale groups with a dot (see Context), which would contradict the product display rule "1 250 DH". Tests normalise U+202F, U+00A0 and other whitespace before comparing, and assert that no Arabic-Indic digit appears.
- **Dates and time zone.** `formatDate(date, locale)` uses `fr-MA` or `ar-MA`, `dateStyle: 'long'` and `timeZone: 'Africa/Casablanca'`. We always use the IANA zone, never a fixed offset such as UTC+1. Timestamps are stored in UTC. Date tests use an instant in the past (2026-06-30 23:30 UTC, which is 1 July in Casablanca) so they depend on settled tz history and still fail if the formatter uses UTC.
- **Messages.** `apps/web/messages/fr.json` and `ar.json` hold the translations, with identical nested keys. `pnpm check:i18n` (script `tools/scripts/check-i18n.mjs`, part of `pnpm verify`) fails on a missing key, an empty value, or a physical-direction class.
- **Logical CSS only.** We write `ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start` and `text-end`, never `ml-`, `mr-`, `pl-`, `pr-`, `left-N`, `right-N`, `text-left` or `text-right`. The check scans `.ts` and `.tsx` files in `apps/web/src` and `packages/ui/src`.
- **English later** (I18N-02): add `messages/en.json` with the same keys, add `en` to `locales` in `src/i18n/config.ts`, and add its entry in the message map and in `LocaleSwitcher` keys. No routing change is needed.

## Consequences

### Positive

- The same URL works in both languages, and links, bookmarks and the future API do not depend on a locale segment.
- No proxy or middleware runs on every request, and there is no redirect logic to maintain.
- Amounts look the same in French and Arabic, and Arabic users never see Arabic-Indic digits.
- Adding English is a data change (one JSON file) plus one line of configuration.
- The parity check and the logical-class check make "0 untranslated strings" and a working RTL layout cheap to enforce in CI.

### Negative

- Reading the cookie makes every page dynamic (server-rendered on demand). There is no static prerendering of pages, which is acceptable for an authenticated app with two users, but it removes a free performance gain. Response caching by a CDN must not ignore the cookie.
- A URL does not say which language it shows, so a link cannot force a language. This is acceptable for a private application.
- The locale lives in a cookie, so it is per browser until the profile preference exists (Lot 1).
- Number and date output depends on the runtime's ICU and tz data. Tests avoid pinned future offsets and compare normalised whitespace to stay stable across Node versions.
- The check script is a text scan: it can miss a physical class assembled at runtime, and it ignores `.css` and `.mdx` files. Review stays necessary for those.

## Alternatives considered

- **Locale prefix routing (`/fr/...`, `/ar/...`) with `proxy.ts`:** the standard next-intl setup. It adds a routing layer, redirects and a locale segment in every link, for benefits (SEO, shareable per-language URLs) that a private app does not need.
- **`Accept-Language` negotiation only:** it ignores an explicit choice by the member and gives no way to override it per device.
- **`fr-MA` or `ar-MA` for amounts:** both group with a dot, which breaks the "1 250 DH" display rule. The plain `ar` locale groups with commas (`1,250`), and whether its default numbering system is Latin or Arabic-Indic depends on the runtime's ICU data, so it cannot be relied on.
- **A per-locale number format** (Arabic with its own grouping): two members read the same amount in two languages, and one format avoids mistakes when they compare figures.
- **A fixed UTC+1 offset for Morocco:** wrong as soon as the tz database changes, as it did in 2026. The IANA zone is the only reliable source.

## References

- Specification (private): requirements PAR-01, I18N-01, I18N-02 and I18N-03; the "Whole dirhams" and "Two dates per operation" principles.
- Audit (private): decision A8 (next-intl without a locale prefix).
- Related: [ADR-0003](0003-monorepo-and-toolchain.md) (version pins). Verified by the T9 unit tests, `pnpm check:i18n`, `next build`, and HTTP probes on a production build (2026-12-01).
