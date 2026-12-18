import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Auth, AuthState, Meta, Public, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { WhatsappService } from './whatsapp.service';

const alertSchema = z.object({ buyerIds: z.array(z.string().uuid()).min(1).max(50) });
const listSchema = z.object({ q: z.string().max(80).optional(), unread: z.enum(['true', 'false']).optional() });
const replySchema = z.object({ text: z.string().trim().min(1).max(4000) });
const numberParam = (n: string) => n.replace(/\D/g, '').slice(0, 20);

@Controller()
export class WhatsappController {
  constructor(private readonly whatsapp: WhatsappService) {}

  @Post('properties/:id/whatsapp-alert')
  @HttpCode(200)
  alert(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alertSchema)) body: z.infer<typeof alertSchema>, @Meta() meta: RequestMeta) {
    return this.whatsapp.sendListingAlerts(auth, id, body.buyerIds, meta);
  }

  /** The WhatsApp inbox: every conversation the user may read, newest first. */
  @Get('whatsapp/conversations')
  conversations(@Auth() auth: AuthState, @Query(new ZodPipe(listSchema)) q: z.infer<typeof listSchema>) {
    return this.whatsapp.conversations(auth, { q: q.q, unread: q.unread === 'true' });
  }

  @Get('whatsapp/unread')
  async unread(@Auth() auth: AuthState) {
    return { count: await this.whatsapp.unreadCount(auth) };
  }

  @Get('whatsapp/conversations/:number')
  thread(@Auth() auth: AuthState, @Param('number') number: string) {
    return this.whatsapp.thread(auth, numberParam(number));
  }

  @Post('whatsapp/conversations/:number/reply')
  reply(@Auth() auth: AuthState, @Param('number') number: string, @Body(new ZodPipe(replySchema)) body: z.infer<typeof replySchema>, @Meta() meta: RequestMeta) {
    return this.whatsapp.reply(auth, numberParam(number), body.text, meta);
  }

  @Post('whatsapp/conversations/:number/follow-up')
  followUp(@Auth() auth: AuthState, @Param('number') number: string, @Meta() meta: RequestMeta) {
    return this.whatsapp.followUp(auth, numberParam(number), meta);
  }

  /** A photo, voice note, video or file someone sent, only to people who may read the conversation. */
  @Get('whatsapp/messages/:id/file')
  async file(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { file, data } = await this.whatsapp.file(auth, id);
    const inline = /^(image|audio|video)\//.test(file.mimeType) && file.mimeType !== 'image/svg+xml';
    res.setHeader('Content-Type', inline ? file.mimeType : 'application/octet-stream');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${file.fileName.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  }

  /** Meta checks the address with the verify token shown in Settings, Agency integrations. */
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
