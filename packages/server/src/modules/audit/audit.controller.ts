import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { RequireFlags } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { AuditService } from './audit.service';

const querySchema = z.object({
  userId: z.string().uuid().optional(),
  objectKey: z.string().max(40).optional(),
  recordId: z.string().max(60).optional(),
  action: z.string().max(60).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  sort: z.string().max(20).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

@RequireFlags('audit.read')
@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  search(@Query(new ZodPipe(querySchema)) q: z.infer<typeof querySchema>) {
    return this.audit.search(q);
  }
}
