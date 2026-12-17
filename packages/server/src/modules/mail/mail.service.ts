import { Injectable, Logger } from '@nestjs/common';
import { Resend } from 'resend';
import { env } from '../../config/env';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Where replies go, e.g. the agent who sent it. */
  replyTo?: string;
}

/**
 * Sends email through Resend when RESEND_API_KEY is set (the website already uses Resend).
 * Without a key, messages are written to the server log so local work never needs real email.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');
  private readonly resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;
  /** Last messages, kept in memory for local testing. */
  readonly outbox: MailMessage[] = [];

  async send(message: MailMessage): Promise<{ ok: boolean; error?: string }> {
    this.outbox.push(message);
    if (this.outbox.length > 50) this.outbox.shift();
    if (!this.resend) {
      this.logger.log(`[mail not sent: no RESEND_API_KEY] to=${message.to} subject="${message.subject}"\n${message.text}`);
      return { ok: true };
    }
    const { error } = await this.resend.emails.send({
      from: env.MAIL_FROM,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      replyTo: message.replyTo,
    });
    if (error) {
      this.logger.error(`Resend error for ${message.to}: ${error.message}`);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  }
}
