import { Body, Controller, Get, Put } from '@nestjs/common';
import { SPLIT_ROLES, VISIBILITY_MODES } from '@realvilla/shared';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta, RequireFlags } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from './settings.service';

const on = z.object({ enabled: z.boolean() });
const onDays = (max: number) => z.object({ enabled: z.boolean(), days: z.number().int().min(1).max(max) });
const automationsSchema = z.object({
  leadUncontacted: on,
  exclusivityExpiry: on,
  buyerNoContact: onDays(365).extend({ stageDays: z.record(z.string().max(60), z.number().int().min(1).max(365)) }),
  viewingReport: on,
  viewingFeedback: onDays(30),
  documentExpiry: onDays(365),
  onHoldReturn: on,
  propertyNoViewing: onDays(365),
  newListingAlert: on,
});

const splitLine = z.object({ role: z.enum(SPLIT_ROLES), percent: z.number().min(0).max(100) });
const commissionsSchema = z
  .object({
    vatPercent: z.number().min(0).max(30),
    vatLabel: z.string().trim().min(1).max(20),
    defaultBuyerFeePercent: z.number().min(0).max(20),
    splitTemplates: z
      .array(
        z.object({
          key: z.string().regex(/^[a-z0-9_]{1,40}$/),
          label: z.string().trim().min(1).max(60),
          lines: z.array(splitLine).min(1).max(10).refine((l) => Math.abs(l.reduce((t, x) => t + x.percent, 0) - 100) < 0.01, 'The shares must add up to 100%'),
        }),
      )
      .min(1)
      .max(20),
    defaultTemplateKey: z.string().max(40),
  })
  .refine((c) => c.splitTemplates.some((t) => t.key === c.defaultTemplateKey), 'Pick a default split that exists');

const agencySchema = z.object({
  agencyName: z.string().trim().min(1).max(80),
  colleagueVisibility: z.enum(VISIBILITY_MODES),
  duplicateOwnership: z.enum(['first_registered', 'admin_decides', 'shared']),
  agentsShareOwnClients: z.boolean().optional(),
  collaborationRequests: z.boolean().optional(),
  dealParticipantEdits: z.array(z.string().max(60)).max(30).optional(),
  leadAssignment: z.enum(['manual', 'round_robin', 'by_municipality', 'by_property_agent']),
  leadMunicipalityAgents: z.record(z.string().max(80), z.string().uuid()).optional(),
  leadRotationRoleKeys: z.array(z.string().max(60)).max(20).optional(),
  leadFallbackUserId: z.string().uuid().nullable().optional(),
  uncontactedLeadHours: z.number().int().min(1).max(168),
  leadEscalateTo: z.enum(['managers', 'super_admins', 'both']).optional(),
  workingHours: z
    .object({
      days: z.array(z.number().int().min(0).max(6)).max(7),
      start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    })
    .refine((w) => w.end > w.start, 'The day must end after it starts')
    .optional(),
  dataRetentionMonths: z.number().int().min(6).max(120),
  stretchPricePercent: z.number().min(0).max(50),
  exclusivityReminderDays: z.array(z.number().int().min(1).max(365)).max(6),
  defaultLocale: z.enum(['en', 'es']),
  timeZone: z.string().max(60),
  currency: z.string().length(3),
  sessionTimeoutMinutes: z.number().int().min(15).max(60 * 24 * 7),
  automations: automationsSchema.optional(),
  commissions: commissionsSchema.optional(),
  monthlySummaryEmail: z.boolean().optional(),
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
    const after = await this.settings.setAgency({ ...before, ...body }, a.user.id);
    await this.audit.log({ userId: a.user.id, action: 'settings.updated', objectKey: 'settings', before, after, meta: m });
    return after;
  }
}
