# ADR-0007: E-mail through a Mailer port and Gmail SMTP

- Status: Accepted
- Date: 2026-12-02

## Context

- Hessabi must send e-mail from Lot 1 on (invitations) and Lot 4 (notifications and the monthly statement). Version 1 has a zero running cost (spec §1, free tiers only), and the project has no domain yet (it is decided before Lot 1), so a transactional provider that needs a verified domain, such as Resend, is not an option today.
- Spec open point 2 asks whether Gmail SMTP works from a Vercel function. Nobody has verified it. Vercel blocks outbound port 25 only, so 465 (implicit TLS) and 587 (STARTTLS) are reachable in principle. The answer needs a real send from a **production** function, which is what task T25 does.
- Decision D3 (audit F-03): a **new, dedicated Gmail account** sends the e-mail, with 2-Step Verification and an app password named `hessabi-vercel`. A personal account is never used.
- Audit F-25: an SMTP handshake costs roughly 0.5 to 2 s. Done inside a request, it would break the response-time target PERF-02 (below 500 ms). Sending must therefore happen after the response, with retries.
- The architecture is a light hexagon (context section 3): `packages/core` has no dependency on any library or I/O, and `.dependency-cruiser.cjs` forbids it from importing `nodemailer`. E-mail therefore needs a port in the core and an adapter outside it.
- Any endpoint that does something must be disabled by default and protected by a secret (Step 1 security rule 9).

## Decision

**A port in the core, adapters in infra.**

- `packages/core/src/application/ports/mailer.ts` defines `MailMessage { to, subject, text }`, `MailResult { messageId }` and `Mailer { send(message): Promise<MailResult> }`. It is **types only**: no runtime code, no dependency. Use cases will depend on this interface and never on a provider.
- `packages/infra` (`@hessabi/infra`) holds the adapter `GmailSmtpMailer`, built on **nodemailer 10.6.1** (the newest 10.6 patch at least 7 days old on 2026-12-02; 10.6.2 and 10.6.3 were younger). Later adapters (Resend once a domain exists, or a fake for tests) implement the same port without touching the core.
- `MailerError` lives in `@hessabi/infra`, not in the core, because the port is types only. A use case that needs to react to a failure treats any rejection of `send` as "not sent". If a later ADR needs a typed error in the core, it moves there then.
- nodemailer 10 ships its own TypeScript declarations (its `package.json` has a `types` entry), so **`@types/nodemailer` is not installed**. `tsc --noEmit` passes without it.

**Gmail SMTP details.**

- Host `smtp.gmail.com`, port **465**, `secure: true` (TLS from the first byte), so there is no STARTTLS downgrade to reason about. Timeouts: connection 10 s, greeting 10 s, socket inactivity 15 s, so a stuck server cannot hold a function until its limit.
- Credentials are passed to the constructor by the caller (`GMAIL_SMTP_USER`, `GMAIL_SMTP_APP_PASSWORD`, read by the web app through `getServerEnv()`). The adapter reads no environment variable and **never logs**.
- `send` **awaits** `sendMail`. On a serverless function, work that is not awaited can be frozen when the response is returned.
- On failure `send` throws `MailerError('SMTP send failed')`. The transport error is **dropped, not attached as `cause`**, because it can contain the server reply or the credentials. Unit tests inject a fake transport and check that neither the password nor the server reply appears in the message, `String(error)`, the stack or `JSON.stringify(error)`.

**The proof-of-concept route (temporary).**

- `POST /api/internal/email-poc` on the Node.js runtime, `maxDuration = 30`, never cached.
- It answers **404** unless `EMAIL_POC_ENABLED` is exactly `true`. It then answers **401** unless the `Authorization: Bearer <token>` header matches `EMAIL_POC_SECRET`. The comparison is `crypto.timingSafeEqual` on the **SHA-256 digests** of both values (fixed length, so no length leak and no exception). With no secret configured, every request is refused.
- It sends one **fixed** message to `EMAIL_POC_RECIPIENT`. The recipient, subject and body never come from the request, and the request body is never read. The response is `{ ok, messageId, durationMs, region }`. On a send failure it answers 502 `{ ok: false }` with one generic log line.
- The access decision is a pure function (`apps/web/src/server/poc-auth.ts`) with unit tests.
- The route is switched on only by the human, for the T25 run, and switched off again afterwards. Whether the route itself stays in the code or is deleted is decided when this ADR is accepted.

**Plan for real notifications (Lot 4, not built now).**

- A use case never calls the mailer inside the user's request. It writes a row to an **outbox** table in the same transaction as the business change, and a worker (a cron route or Next.js `after()`) sends it through the `Mailer` port, with retry and a bounded attempt count. This removes the SMTP latency from the response (audit F-25) and keeps a failed send from losing the notification.
- Gmail's daily sending limits and its behaviour for automated mail are to be checked before Lot 4 (unverified here).

## Consequences

### Positive

- The core stays free of any e-mail library, and `pnpm depcruise` enforces it. Changing provider is one new adapter.
- Zero cost and no domain needed for Step 1 and the first lots.
- The proof of concept uses the exact production setup (Vercel `fra1`, the dedicated account, the real app password), so its result answers spec open point 2 for real.
- The route is inert by default (404), so merging it changes nothing in production until the human sets the variables.

### Negative

- Gmail is a consumer service: it can rate-limit, flag automated mail as suspicious or require the account to be re-verified, and an app password can be revoked. Mitigation: a dedicated account, a Mailer port that makes Resend a swap once a domain exists, and an outbox with retries in Lot 4.
- The sender address is a `gmail.com` address, with no SPF/DKIM alignment to a Hessabi domain. Messages may land in spam. The T25 result records where the test message arrived.
- An SMTP failure inside the proof of concept is visible only through a generic 502 and one log line, by design (no credential leak). Diagnosing it needs the Vercel function logs and, if necessary, a local run with the same account.
- The route exists in the code base while it is disabled. Mitigation: it is off by default, behind a constant-time bearer check, fixed in content, and covered by tests of the access decision.

## Alternatives considered

- **Resend, SendGrid or another provider:** needs a verified domain, which does not exist yet. Kept as the next adapter behind the same port.
- **Port 587 with STARTTLS:** works too, but it starts in clear text and upgrades. Port 465 is simpler to secure and Vercel allows it.
- **Importing nodemailer directly in a use case or in the web app:** fastest, but it would break the layer rule and tie the business logic to one provider.
- **Sending in the background of the request without awaiting:** the function can be frozen before the message is sent. For the proof of concept the awaited send is also the thing being measured.
- **Gmail API over OAuth instead of SMTP:** needs an OAuth consent screen and refresh-token handling, which is more moving parts than an app password for a two-person application.
- **A personal Gmail account:** rejected by D3; a leak of the app password would then expose a personal mailbox.

## Result

Run on 2026-12-02 (T25) by the human, against the production deployment of commit `f33e48f` in Vercel `fra1`, with the dedicated account and its real app password.

- **Outcome: it works.** `POST /api/internal/email-poc` answered `200` with `{"ok":true,"messageId":"<…@gmail.com>","durationMs":774,"region":"fra1"}`. The message arrived in the **inbox** (not in spam) of the personal recipient address, within seconds, with the fixed subject and body. It was sent at 2026-12-02T21:35:22Z.
- **Port 465 with implicit TLS is reachable from Vercel.** No other port was tried.
- **Latency: 774 ms for one awaited send.** This is a single measurement and does not say whether the function was cold. It alone exceeds the 500 ms response target (PERF-02), which confirms audit F-25: a request must never wait for the send. Lot 4 sends after the response, from an outbox.
- **The first attempts failed with a generic `502`, as designed, and the cause was credentials, not Vercel.** The error is deliberately opaque (no server reply, no credentials), so it cannot tell a rejected login from a network fault. A local check that only tries to log in to `smtp.gmail.com:465` (it sends nothing and prints no secret) separated the two: Gmail answered `535-5.7.8 Username and Password not accepted` within a second, so the network was fine. Keep this technique for future diagnosis.
- **Pitfalls found, to remember in Lot 1:**
  - A Google app password is **16 letters** (shown as four groups of four; Gmail accepts it with or without the spaces). A value of another length is not an app password.
  - Observation, **unverified against Google's documentation**: the **App passwords** page appeared only once 2-Step Verification was on with a phone number or an authenticator app. While the account had only a passkey, Google answered "The setting you are looking for is not available for your account". Whether this is a general rule is not confirmed.
  - `GMAIL_SMTP_USER` must be the account the app password was created for.
  - Deployments are prebuilt, so a changed Vercel variable only takes effect after a **new deployment** (`gh workflow run ci.yml --ref main`). A test run before it finishes still hits the old values.
- **Switched off again:** `EMAIL_POC_ENABLED` was deleted from Vercel Production right after the test. The 404 check after the redeploy is recorded in the journal.

This ADR stays **Proposed** until T27, which sets it to **Accepted**, because the proof of concept succeeded. Whether the route is deleted from the code is decided at that point: it is inert while the flag is unset.

## References

- Specification (private): open point 2 (Gmail SMTP from Vercel); §1 (zero running cost); PERF-02 (response time below 500 ms).
- Audit (private): F-03 (sending account), F-25 (SMTP latency, outbox); decision D3.
- [ADR-0005](0005-ci-cd-github-actions-and-vercel.md): deployment and region `fra1`.
- External sources: the npm registry entry for nodemailer 10.6.1 (bundled `types` field and release dates, checked 2026-12-02). The statement that Vercel blocks only port 25 comes from the Step 1 planning notes and is exactly what T25 verifies.
