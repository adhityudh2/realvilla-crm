import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { SOCIAL_NETWORKS } from '@realvilla/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { Auth, AuthState, Meta, Public, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { SocialService } from './social.service';

const uuid = z.string().uuid();
const publishSchema = z.object({
  networks: z.array(z.enum(SOCIAL_NETWORKS)).min(1).max(2),
  caption: z.string().max(5000).default(''),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
});

/** Instagram and Facebook publishing from the marketing library. */
@Controller()
export class SocialController {
  constructor(private readonly social: SocialService) {}

  @Get('marketing/social-posts')
  list(@Auth() auth: AuthState, @Query('propertyId') propertyId?: string, @Query('setId') setId?: string) {
    return this.social.list(auth, { propertyId: propertyId && uuid.safeParse(propertyId).success ? propertyId : undefined, setId: setId && uuid.safeParse(setId).success ? setId : undefined });
  }

  @Post('marketing/assets/:id/publish')
  publish(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(publishSchema)) body: z.infer<typeof publishSchema>, @Meta() meta: RequestMeta) {
    return this.social.publish(auth, id, body, meta);
  }

  @Post('marketing/social-posts/:id/cancel')
  @HttpCode(200)
  cancel(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    return this.social.cancel(auth, id, meta);
  }

  @Post('marketing/social-posts/:id/retry')
  @HttpCode(200)
  retry(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    return this.social.retry(auth, id, meta);
  }

  /** Meta fetches each picture from here while publishing. The address is signed and expires. */
  @Public()
  @Get('public/social-media/:token')
  async media(@Param('token') token: string, @Res() res: Response) {
    const data = await this.social.media(token);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  }
}
