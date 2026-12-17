import { Controller, Get, Post, Query, Res } from '@nestjs/common';
import { PERIODS } from '@realvilla/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta, RequireFlags } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { AuditService } from '../audit/audit.service';
import { DashboardService } from './dashboard.service';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const query = z.object({
  period: z.enum(PERIODS).optional(),
  from: day.optional(),
  to: day.optional(),
  agentId: z.string().uuid().optional(),
  locale: z.enum(['en', 'es']).optional(),
});
type Query = z.infer<typeof query>;

@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  get(@Auth() auth: AuthState, @Query(new ZodPipe(query)) q: Query) {
    return this.dashboard.forUser(auth, q);
  }

  @Get('export.xlsx')
  async export(@Auth() auth: AuthState, @Query(new ZodPipe(query)) q: Query, @Meta() meta: RequestMeta, @Res() res: Response) {
    const { buffer, fileName } = await this.dashboard.excel(auth, q, q.locale ?? auth.user.locale);
    await this.audit.log({ userId: auth.user.id, action: 'dashboard.exported', objectKey: 'settings', summary: fileName, meta });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }

  /** Sends last month's summary to the person asking, so they can see what arrives on the 1st. */
  @RequireFlags('settings.manage')
  @Post('summary/test')
  async testSummary(@Auth() auth: AuthState, @Meta() meta: RequestMeta) {
    const today = new Date().toISOString().slice(0, 10);
    const lastMonth = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 15)).toISOString().slice(0, 10);
    const out = await this.dashboard.sendSummary(lastMonth, auth.user.id);
    await this.audit.log({ userId: auth.user.id, action: 'dashboard.summary_sent', objectKey: 'settings', summary: `${out.sent}`, meta });
    return out;
  }
}
