import { Body, Controller, Get, Put } from '@nestjs/common';
import { VISIBILITY_MODES } from '@realvilla/shared';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta, RequireFlags } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from './settings.service';

const agencySchema = z.object({
  agencyName: z.string().trim().min(1).max(80),
  colleagueVisibility: z.enum(VISIBILITY_MODES),
  duplicateOwnership: z.enum(['first_registered', 'admin_decides', 'shared']),
  leadAssignment: z.enum(['manual', 'round_robin', 'by_municipality', 'by_property_agent']),
  uncontactedLeadHours: z.number().int().min(1).max(168),
  dataRetentionMonths: z.number().int().min(6).max(120),
  stretchPricePercent: z.number().min(0).max(50),
  exclusivityReminderDays: z.array(z.number().int().min(1).max(365)).max(6),
  defaultLocale: z.enum(['en', 'es']),
  timeZone: z.string().max(60),
  currency: z.string().length(3),
  sessionTimeoutMinutes: z.number().int().min(15).max(60 * 24 * 7),
});

@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  @RequireFlags('settings.manage')
  @Get('agency')
  get() {
    return this.settings.getAgency();
  }

  @RequireFlags('settings.manage')
  @Put('agency')
  async put(@Auth() a: AuthState, @Body(new ZodPipe(agencySchema)) body: z.infer<typeof agencySchema>, @Meta() m: RequestMeta) {
    const before = await this.settings.getAgency();
    const after = await this.settings.setAgency(body, a.user.id);
    await this.audit.log({ userId: a.user.id, action: 'settings.updated', objectKey: 'settings', before, after, meta: m });
    return after;
  }
}
