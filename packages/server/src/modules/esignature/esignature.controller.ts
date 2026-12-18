import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Auth, AuthState, Meta, Public, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { EsignatureService } from './esignature.service';

const sendSchema = z.object({
  signers: z
    .array(z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(200) }))
    .min(1)
    .max(10),
  subject: z.string().trim().max(100).optional(),
  message: z.string().trim().max(2000).optional(),
});

@Controller()
export class EsignatureController {
  constructor(private readonly esign: EsignatureService) {}

  @Get('documents/:id/signatures')
  list(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string) {
    return this.esign.list(auth, id);
  }

  @Post('documents/:id/signatures')
  send(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(sendSchema)) body: z.infer<typeof sendSchema>, @Meta() meta: RequestMeta) {
    return this.esign.send(auth, id, body, meta);
  }

  @Post('signatures/:id/check')
  @HttpCode(200)
  check(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string) {
    return this.esign.check(auth, id);
  }

  @Post('signatures/:id/cancel')
  @HttpCode(200)
  cancel(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    return this.esign.cancel(auth, id, meta);
  }

  /** Called by Signaturit or DocuSign. The key in the address is the check. */
  @Public()
  @Post('webhooks/esignature/:provider')
  @HttpCode(200)
  async webhook(@Param('provider') provider: string, @Query('key') key: string | undefined, @Body() body: unknown) {
    await this.esign.webhook(provider, key, body);
    return { ok: true };
  }
}
