import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { env } from '../config/env';
import { MailService } from '../modules/mail/mail.service';

/**
 * Returns clean JSON errors and alerts the developer about server errors.
 * Alerts are throttled to one email per error message per hour.
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');
  private readonly lastAlert = new Map<string, number>();

  constructor(private readonly mail: MailService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const payload = typeof body === 'string' ? { message: body } : (body as Record<string, unknown>);
      res.status(status).json({ statusCode: status, code: payload.code ?? (status === 404 ? 'NOT_FOUND' : 'ERROR'), ...payload });
      return;
    }

    const err = exception instanceof Error ? exception : new Error(String(exception));
    this.logger.error(`${req.method} ${req.originalUrl}: ${err.message}`, err.stack);
    void this.alert(req, err);
    res.status(500).json({ statusCode: 500, code: 'INTERNAL', message: 'Something went wrong. The developer has been notified.' });
  }

  private async alert(req: Request, err: Error) {
    if (!env.ALERT_EMAIL) return;
    const last = this.lastAlert.get(err.message) ?? 0;
    if (Date.now() - last < 3_600_000) return;
    this.lastAlert.set(err.message, Date.now());
    await this.mail
      .send({
        to: env.ALERT_EMAIL,
        subject: `[REALVILLA CRM] Server error: ${err.message.slice(0, 80)}`,
        text: `${new Date().toISOString()}\n${req.method} ${req.originalUrl}\n\n${err.stack ?? err.message}`,
      })
      .catch(() => undefined);
  }
}
