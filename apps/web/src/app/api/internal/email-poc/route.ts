import { GmailSmtpMailer } from '@hessabi/infra';

import { getServerEnv } from '@/server/env';
import { authorizePocRequest } from '@/server/poc-auth';

// E-mail proof of concept (ADR-0007, task T24). Off unless EMAIL_POC_ENABLED is exactly `true`,
// and then behind a bearer secret. The recipient, subject and body are FIXED: nothing is ever
// read from the request (no body, no query string, no other header).
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const SUBJECT = 'Hessabi — SMTP proof of concept';
const NO_STORE = { 'Cache-Control': 'no-store' };

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === '' ? undefined : value;
}

export async function POST(request: Request): Promise<Response> {
  const env = getServerEnv();

  const decision = authorizePocRequest({
    enabled: env.EMAIL_POC_ENABLED,
    secret: env.EMAIL_POC_SECRET,
    authorizationHeader: request.headers.get('authorization'),
  });
  if (!decision.allowed) {
    const headers =
      decision.status === 401 ? { ...NO_STORE, 'WWW-Authenticate': 'Bearer' } : NO_STORE;
    return new Response(null, { status: decision.status, headers });
  }

  const user = nonEmpty(env.GMAIL_SMTP_USER);
  const appPassword = nonEmpty(env.GMAIL_SMTP_APP_PASSWORD);
  const recipient = nonEmpty(env.EMAIL_POC_RECIPIENT);
  if (user === undefined || appPassword === undefined || recipient === undefined) {
    // Names nothing and prints no value: the response and the log stay generic.
    console.error('email-poc: not configured');
    return Response.json({ ok: false }, { status: 500, headers: NO_STORE });
  }

  const region = env.VERCEL_REGION ?? 'local';
  const startedAt = performance.now();
  try {
    const { messageId } = await new GmailSmtpMailer({ user, appPassword }).send({
      to: recipient,
      subject: SUBJECT,
      text: [
        'This message proves that Hessabi can send e-mail through Gmail SMTP from Vercel.',
        '',
        `Sent at: ${new Date().toISOString()}`,
        `Region: ${region}`,
      ].join('\n'),
    });
    return Response.json(
      { ok: true, messageId, durationMs: Math.round(performance.now() - startedAt), region },
      { headers: NO_STORE },
    );
  } catch {
    // Generic on purpose: transport errors can carry the SMTP reply or credentials.
    console.error('email-poc: send failed');
    return Response.json({ ok: false }, { status: 502, headers: NO_STORE });
  }
}
