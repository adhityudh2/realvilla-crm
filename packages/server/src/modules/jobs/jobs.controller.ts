import { Controller, Get, Headers, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createHash, timingSafeEqual } from 'node:crypto';
import { Public } from '../../common/request-context';
import { env } from '../../config/env';
import { JobsService } from './jobs.service';

const digest = (v: string) => createHash('sha256').update(v).digest();

@Controller('jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  /**
   * Called by the CRM's open pages every few minutes, so lead alerts and reminders go out during the working
   * day on a host without timers. Any signed-in person may call it; it only runs what is due.
   */
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @Post('tick')
  @HttpCode(200)
  tick() {
    return this.jobs.runDue();
  }

  /** Vercel's scheduled call (vercel.json "crons"), signed with CRON_SECRET. Covers nights and quiet days. */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @Get('cron')
  cron(@Headers('authorization') authorization?: string) {
    if (!env.CRON_SECRET) throw new UnauthorizedException({ code: 'CRON_CLOSED', message: 'Set CRON_SECRET to open the scheduled jobs address.' });
    const given = digest(authorization ?? '');
    if (!timingSafeEqual(given, digest(`Bearer ${env.CRON_SECRET}`))) throw new UnauthorizedException({ code: 'CRON_SECRET_WRONG', message: 'Wrong secret.' });
    return this.jobs.runDue();
  }
}
