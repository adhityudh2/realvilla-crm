import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { WEBSITE_FORMS } from '@realvilla/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Auth, AuthState, Public } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { LeadFile, LeadPayload, LeadsService } from './leads.service';

const s = (max: number) => z.string().trim().max(max);
const wording = s(2000).optional();

/** What the website signs and sends. Anything else is dropped. */
export const leadSchema = z
  .object({
    id: z.string().trim().min(8).max(100),
    form: z.enum(WEBSITE_FORMS),
    submittedAt: z.string().datetime({ offset: true }).optional(),
    locale: z.enum(['en', 'es']).optional(),
    pageUrl: s(500).optional(),
    name: s(200).min(1),
    email: s(200).email().optional().or(z.literal('').transform(() => undefined)),
    phone: s(50).optional(),
    message: s(5000).optional(),
    propertyCode: s(40).optional(),
    municipality: s(120).optional(),
    propertyType: s(120).optional(),
    propertyCategoryId: s(120).optional(),
    address: s(300).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    consent: z
      .object({
        privacy: z.boolean().optional(),
        contact: z.boolean().optional(),
        marketing: z.boolean().optional(),
        wording: z.object({ privacy: wording, contact: wording, marketing: wording }).partial().optional(),
      })
      .optional(),
    offer: z
      .object({
        amount: z.number().positive().max(1_000_000_000),
        conditions: s(5000).optional(),
        depositAmount: z.number().min(0).max(1_000_000_000).optional(),
        idNumber: s(40).optional(),
        address: s(300).optional(),
        preferredLanguage: s(20).optional(),
        reference: s(60).optional(),
        validUntil: s(40).optional(),
      })
      .optional(),
    files: z
      .array(z.object({ field: z.enum(['receipt', 'offerPdf']), sha256: z.string().regex(/^[a-f0-9]{64}$/), fileName: s(200) }))
      .max(2)
      .optional(),
  })
  .refine((p) => p.email || p.phone, { message: 'An email or a phone number is needed', path: ['email'] })
  .refine((p) => p.form !== 'offer' || p.offer, { message: 'An offer needs its amount', path: ['offer'] });

const eventSchema = z.object({
  type: z.enum(['listing_view', 'whatsapp_click', 'phone_click', 'email_click']),
  propertyCode: s(40).optional(),
  path: s(300).optional(),
  locale: z.enum(['en', 'es']).optional(),
});

interface Upload {
  originalname: string;
  buffer: Buffer;
}

/**
 * The website's server calls these, never a browser. Each call is signed with the shared LEADS_WEBHOOK_SECRET,
 * so the routes need no session (and sit under /api/webhooks, outside the CSRF check).
 */
@Controller('webhooks/website')
export class LeadsWebhookController {
  constructor(private readonly leads: LeadsService) {}

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('leads')
  @HttpCode(200)
  @UseInterceptors(FileFieldsInterceptor([{ name: 'receipt', maxCount: 1 }, { name: 'offerPdf', maxCount: 1 }], { limits: { fileSize: 15 * 1024 * 1024, files: 2, fields: 5 } }))
  async lead(@Body() body: { data?: string }, @Headers('x-realvilla-signature') signature: string | undefined, @UploadedFiles() files: Record<string, Upload[] | undefined> = {}) {
    const data = typeof body?.data === 'string' ? body.data : '';
    this.leads.verify(data, signature);
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      throw new BadRequestException({ code: 'VALIDATION', message: 'The data field is not JSON.' });
    }
    const payload = new ZodPipe(leadSchema).transform(parsed) as LeadPayload;
    const list: LeadFile[] = [];
    for (const [field, arr] of Object.entries(files ?? {})) for (const f of arr ?? []) list.push({ field, originalname: f.originalname, buffer: f.buffer });
    return this.leads.intake(payload, list);
  }

  @Public()
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Post('events')
  @HttpCode(204)
  async event(@Req() req: Request & { rawBody?: Buffer }, @Headers('x-realvilla-signature') signature: string | undefined) {
    this.leads.verify(req.rawBody?.toString('utf8') ?? '', signature);
    await this.leads.event(new ZodPipe(eventSchema).transform(req.body));
  }
}

/** The leads inbox: every website form as received, with its outcome. */
@Controller('leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get('submissions')
  submissions(@Auth() auth: AuthState, @Query('status') status?: string, @Query('form') form?: string, @Query('page') page?: string, @Query('sort') sort?: string) {
    return this.leads.submissions(auth, { status, form, sort, page: page ? Number(page) || 1 : 1 });
  }

  @Get('submissions/:id')
  submission(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string) {
    return this.leads.submission(auth, id);
  }

  @Get('submissions/:id/files/:fileId')
  async file(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Param('fileId', ParseUUIDPipe) fileId: string, @Res() res: Response) {
    const { file, data } = await this.leads.submissionFile(auth, id, fileId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.fileName.replace(/[^\w.\- ]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  }

  @Post('submissions/:id/retry')
  @HttpCode(200)
  retry(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string) {
    return this.leads.retry(auth, id);
  }
}
