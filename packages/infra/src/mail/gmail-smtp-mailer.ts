import type { Mailer, MailMessage, MailResult } from '@hessabi/core';
import nodemailer from 'nodemailer';

import { MailerError } from './mailer-error.ts';

/** Credentials of the dedicated Gmail account (D3) and its app password. */
export interface GmailSmtpCredentials {
  user: string;
  appPassword: string;
}

/** The SMTP transport options this adapter hands to the transport factory. */
export interface SmtpTransportOptions {
  host: string;
  port: number;
  secure: boolean;
  auth: { user: string; pass: string };
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
}

/** The only part of a nodemailer transport that the adapter uses. */
export interface MailTransport {
  sendMail(options: {
    from: string;
    to: string;
    subject: string;
    text: string;
  }): Promise<{ messageId: string }>;
}

export type CreateMailTransport = (options: SmtpTransportOptions) => MailTransport;

const defaultCreateTransport: CreateMailTransport = (options) =>
  nodemailer.createTransport(options);

/**
 * Sends plain-text e-mail through Gmail SMTP, implicit TLS on port 465 (ADR-0007).
 *
 * `send` awaits the transport: on a serverless function the work must be finished
 * before the response, or the runtime may freeze it. A failure is reported as a
 * `MailerError` with a fixed message, never with the credentials or the server reply.
 * This class never logs.
 */
export class GmailSmtpMailer implements Mailer {
  readonly #transport: MailTransport;
  readonly #from: string;

  constructor(
    { user, appPassword }: GmailSmtpCredentials,
    createTransport: CreateMailTransport = defaultCreateTransport,
  ) {
    this.#from = `Hessabi <${user}>`;
    this.#transport = createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass: appPassword },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  async send({ to, subject, text }: MailMessage): Promise<MailResult> {
    let messageId: unknown;
    try {
      const info = await this.#transport.sendMail({ from: this.#from, to, subject, text });
      messageId = info.messageId;
    } catch {
      // Dropped on purpose: the transport error may contain the server reply or credentials.
      throw new MailerError();
    }
    if (typeof messageId !== 'string' || messageId === '') throw new MailerError();
    return { messageId };
  }
}
