import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppSetting } from '../../entities';
import { CalendarSyncService } from '../calendar-sync/calendar-sync.service';
import { EsignatureService } from '../esignature/esignature.service';
import { LeadsService } from '../leads/leads.service';
import { DashboardService } from '../reports/dashboard.service';
import { SocialService } from '../social/social.service';
import { WebsiteSyncService } from '../website/website-sync.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { AutomationsService } from '../work/automations.service';

const LAST_RUN_KEY = 'jobs.lastRun';
/** One number for the Postgres lock, so two copies of the API never run the jobs at the same time. */
const LOCK_ID = 727_401;
/** A run stops starting new jobs after this long, so it ends inside the 30 seconds a serverless call has. */
const BUDGET_MS = 20_000;

interface Job {
  key: string;
  everyMinutes: number;
  run: () => Promise<unknown>;
}

export interface JobsRun {
  ran: string[];
  failed: string[];
  skipped: 'busy' | null;
}

/**
 * The periodic work (lead escalation, reminders, automations, sync and the monthly summary) for a host that
 * keeps no timers, such as the serverless API on Vercel. Each call runs the jobs that are due and records when
 * they ran, so calls can come from anywhere (a scheduled call, the CRM's open pages) without doubling the work.
 */
@Injectable()
export class JobsService {
  private readonly log = new Logger(JobsService.name);
  private readonly jobs: Job[];

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    leads: LeadsService,
    automations: AutomationsService,
    esignature: EsignatureService,
    calendar: CalendarSyncService,
    social: SocialService,
    whatsapp: WhatsappService,
    dashboard: DashboardService,
    website: WebsiteSyncService,
  ) {
    this.jobs = [
      { key: 'leads', everyMinutes: 5, run: () => leads.runChecks() },
      { key: 'social', everyMinutes: 1, run: () => social.processDue() },
      { key: 'automations', everyMinutes: 10, run: () => automations.runAll() },
      { key: 'whatsapp', everyMinutes: 10, run: () => whatsapp.sendViewingReminders() },
      { key: 'calendar', everyMinutes: 5, run: () => calendar.syncAll() },
      { key: 'esignature', everyMinutes: 15, run: () => esignature.checkOpen() },
      { key: 'websiteCatalog', everyMinutes: 15, run: () => website.refreshCatalogIfStale(0) },
      { key: 'monthlySummary', everyMinutes: 60, run: () => dashboard.monthlySummary() },
    ];
  }

  /** Runs every job that is due. Another run already going means this one does nothing. */
  async runDue(now = new Date()): Promise<JobsRun> {
    const out: JobsRun = { ran: [], failed: [], skipped: null };
    const runner = this.db.createQueryRunner();
    await runner.connect();
    try {
      const [{ locked }] = await runner.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK_ID]);
      if (!locked) return { ...out, skipped: 'busy' };
      try {
        const settings = this.db.getRepository(AppSetting);
        const row = await settings.findOne({ where: { key: LAST_RUN_KEY } });
        const last: Record<string, string> = row?.value && typeof row.value === 'object' ? { ...(row.value as Record<string, string>) } : {};
        const started = Date.now();
        for (const job of this.jobs) {
          if (Date.now() - started > BUDGET_MS) break;
          const at = last[job.key] ? Date.parse(last[job.key]) : 0;
          if (now.getTime() - at < job.everyMinutes * 60_000 - 5_000) continue;
          last[job.key] = now.toISOString();
          await settings.save({ key: LAST_RUN_KEY, value: last, updatedById: null });
          try {
            await job.run();
            out.ran.push(job.key);
          } catch (e) {
            out.failed.push(job.key);
            this.log.warn(`${job.key} failed: ${(e as Error).message}`);
          }
        }
      } finally {
        await runner.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]);
      }
    } finally {
      await runner.release();
    }
    return out;
  }
}
