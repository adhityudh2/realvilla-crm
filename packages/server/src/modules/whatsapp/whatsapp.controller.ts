import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Auth, AuthState, Meta, Public, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { WhatsappService } from './whatsapp.service';

const alertSchema = z.object({ buyerIds: z.array(z.string().uuid()).min(1).max(50) });

@Controller()
export class WhatsappController {
  constructor(private readonly whatsapp: WhatsappService) {}

  @Post('properties/:id/whatsapp-alert')
  @HttpCode(200)
  alert(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alertSchema)) body: z.infer<typeof alertSchema>, @Meta() meta: RequestMeta) {
    return this.whatsapp.sendListingAlerts(auth, id, body.buyerIds, meta);
  }

  /** Meta checks the address with the verify token shown in Settings, Integrations. */
  @Public()
  @Get('webhooks/whatsapp')
  verify(@Query('hub.mode') mode?: string, @Query('hub.verify_token') token?: string, @Query('hub.challenge') challenge?: string) {
    return this.whatsapp.verify(mode, token, challenge);
  }

  @Public()
  @Post('webhooks/whatsapp')
  @HttpCode(200)
  async webhook(@Req() req: RawBodyRequest<Request>, @Headers('x-hub-signature-256') signature: string | undefined, @Body() body: unknown) {
    await this.whatsapp.webhook(req.rawBody, signature, body);
    return { ok: true };
  }
}
