/**
 * Thrown by a `Mailer` adapter when a message could not be sent.
 *
 * The message is fixed and generic on purpose, and the original error is NOT attached
 * as `cause`: transport errors can carry the SMTP server response or the credentials.
 */
export class MailerError extends Error {
  constructor(message = 'SMTP send failed') {
    super(message);
    this.name = 'MailerError';
  }
}
