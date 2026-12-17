import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { OwnerReportService } from './owner-report.service';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const query = z.object({ propertyId: z.string().uuid().optional(), from: day, to: day, locale: z.enum(['en', 'es']).optional() });
const sendSchema = query.extend({ note: z.string().max(2000).optional() });

@Controller('owners/:id/report')
export class OwnerReportController {
  constructor(private readonly reports: OwnerReportService) {}

  @Get()
  get(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(query)) q: z.infer<typeof query>) {
    return this.reports.build(auth, id, q);
  }

  @Post('send')
  send(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(sendSchema)) body: z.infer<typeof sendSchema>, @Meta() meta: RequestMeta) {
    return this.reports.send(auth, id, body, meta);
  }
}
