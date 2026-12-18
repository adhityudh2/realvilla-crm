import { Controller, Delete, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Auth, AuthState, Meta, RequestMeta } from '../../common/request-context';
import { CalendarSyncService } from './calendar-sync.service';

/** Each person connects their own Google or Outlook calendar from their profile. */
@Controller('calendar-sync')
export class CalendarSyncController {
  constructor(private readonly sync: CalendarSyncService) {}

  @Get()
  mine(@Auth() auth: AuthState) {
    return this.sync.mine(auth);
  }

  @Post(':provider/connect')
  @HttpCode(200)
  connect(@Auth() auth: AuthState, @Param('provider') provider: string) {
    return this.sync.connectUrl(auth, provider);
  }

  /** Google or Microsoft sends the browser back here after the person agrees (or not). */
  @Get(':provider/callback')
  async callback(
    @Auth() auth: AuthState,
    @Param('provider') provider: string,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Meta() meta: RequestMeta,
    @Res() res: Response,
  ) {
    res.redirect(302, await this.sync.callback(auth, provider, { code, state, error }, meta));
  }

  @Post(':provider/sync')
  @HttpCode(200)
  syncNow(@Auth() auth: AuthState, @Param('provider') provider: string) {
    return this.sync.syncNow(auth, provider);
  }

  @Delete(':provider')
  @HttpCode(204)
  async disconnect(@Auth() auth: AuthState, @Param('provider') provider: string, @Meta() meta: RequestMeta) {
    await this.sync.disconnect(auth, provider, meta);
  }
}
