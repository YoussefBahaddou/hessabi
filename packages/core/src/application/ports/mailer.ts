/**
 * Mailer port (ADR-0007). Types only: no runtime code, no dependency.
 *
 * Adapters live in `@hessabi/infra`. Callers hand over a complete message and the
 * adapter reports failures by throwing; the error must never carry credentials or
 * a server response.
 */

/** A plain-text e-mail. The sender is the adapter's configured account. */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Outcome of an accepted send. */
export interface MailResult {
  /** Identifier assigned by the mail server or the transport (RFC 5322 `Message-ID`). */
  messageId: string;
}

export interface Mailer {
  /** Resolves once the message is accepted for delivery; rejects if it is not. */
  send(message: MailMessage): Promise<MailResult>;
}
