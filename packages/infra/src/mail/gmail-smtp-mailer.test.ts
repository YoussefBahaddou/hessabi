import { describe, expect, it, vi } from 'vitest';

import {
  GmailSmtpMailer,
  type MailTransport,
  type SmtpTransportOptions,
} from './gmail-smtp-mailer.ts';
import { MailerError } from './mailer-error.ts';

// Obviously fake, and unique so that an accidental leak is easy to spot.
const USER = 'sender@example.invalid';
const PASSWORD = 'FAKE-APP-PASSWORD-abcd1234';
const SERVER_REPLY = '535 5.7.8 Username and Password not accepted FAKE-SERVER-REPLY';

type SendMailOptions = Parameters<MailTransport['sendMail']>[0];

function build(sendMail: MailTransport['sendMail']) {
  const factory = vi.fn<(options: SmtpTransportOptions) => MailTransport>(() => ({ sendMail }));
  const mailer = new GmailSmtpMailer({ user: USER, appPassword: PASSWORD }, factory);
  return { mailer, factory };
}

const MESSAGE = { to: 'to@example.invalid', subject: 'Subject', text: 'Body' };

describe('GmailSmtpMailer', () => {
  it('configures Gmail SMTP over implicit TLS with bounded timeouts', () => {
    const { factory } = build(() => Promise.resolve({ messageId: '<id@example.invalid>' }));
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: USER, pass: PASSWORD },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  });

  it('maps the message fields and sends from the Hessabi account', async () => {
    const sendMail = vi.fn<MailTransport['sendMail']>(() =>
      Promise.resolve({ messageId: '<id@example.invalid>' }),
    );
    const { mailer } = build(sendMail);

    const result = await mailer.send(MESSAGE);

    expect(result).toEqual({ messageId: '<id@example.invalid>' });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith({
      from: `Hessabi <${USER}>`,
      to: MESSAGE.to,
      subject: MESSAGE.subject,
      text: MESSAGE.text,
    } satisfies SendMailOptions);
  });

  it('awaits the transport before resolving', async () => {
    let release: (value: { messageId: string }) => void = () => undefined;
    const pending = new Promise<{ messageId: string }>((resolve) => {
      release = resolve;
    });
    const { mailer } = build(() => pending);

    let settled = false;
    const sent = mailer.send(MESSAGE).then((result) => {
      settled = true;
      return result;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);

    release({ messageId: '<late@example.invalid>' });
    await expect(sent).resolves.toEqual({ messageId: '<late@example.invalid>' });
    expect(settled).toBe(true);
  });

  it('throws a generic MailerError that never contains the password or the server reply', async () => {
    const failure = Object.assign(new Error(`Invalid login: ${SERVER_REPLY} (${PASSWORD})`), {
      response: SERVER_REPLY,
      command: 'AUTH PLAIN',
      options: { auth: { user: USER, pass: PASSWORD } },
    });
    const { mailer } = build(() => Promise.reject(failure));

    const error: unknown = await mailer.send(MESSAGE).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MailerError);
    const mailerError = error as MailerError;
    expect(mailerError.message).toBe('SMTP send failed');
    expect(mailerError.cause).toBeUndefined();
    for (const text of [
      mailerError.message,
      String(mailerError),
      mailerError.stack ?? '',
      JSON.stringify(mailerError),
    ]) {
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain('FAKE-SERVER-REPLY');
      expect(text).not.toContain('AUTH PLAIN');
    }
  });

  it('does not echo the message of an unexpected transport error', async () => {
    const { mailer } = build(() => Promise.reject(new Error(PASSWORD)));
    await expect(mailer.send(MESSAGE)).rejects.toThrowError(MailerError);
    await expect(mailer.send(MESSAGE)).rejects.not.toThrowError(PASSWORD);
  });

  it('rejects an accepted send that has no message id', async () => {
    const { mailer } = build(() => Promise.resolve({ messageId: '' }));
    await expect(mailer.send(MESSAGE)).rejects.toThrowError(MailerError);
  });

  it('does not log anything', async () => {
    const spies = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'info'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'error'),
    ];
    const { mailer } = build(() => Promise.reject(new Error(PASSWORD)));
    await mailer.send(MESSAGE).catch(() => undefined);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
