import { Body, Controller, Delete, Get, HttpCode, Param, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { env, isProd } from '../../config/env';
import { Auth, AuthState, Meta, Public, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { AuthService, LoginResult, SESSION_COOKIE } from './auth.service';
import { UsersService } from '../users/users.service';

const loginSchema = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });
const challengeSchema = z.object({ challengeToken: z.string().min(10), code: z.string().min(6).max(20) });
const challengeOnlySchema = z.object({ challengeToken: z.string().min(10) });
const emailSchema = z.object({ email: z.string().email().max(200) });
const resetSchema = z.object({ token: z.string().min(10), password: z.string().min(1).max(200) });
const codeSchema = z.object({ code: z.string().min(6).max(20) });
const passwordSchema = z.object({ password: z.string().min(1).max(200) });
const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(1).max(200) });

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
  ) {}

  private finish(res: Response, result: LoginResult) {
    if (result.next === 'done') {
      res.cookie(SESSION_COOKIE, result.sessionToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.COOKIE_SECURE || isProd,
        expires: result.expiresAt,
        path: '/',
      });
      return { next: 'done' as const };
    }
    return result;
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body(new ZodPipe(loginSchema)) body: z.infer<typeof loginSchema>, @Meta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    return this.finish(res, await this.auth.login(body.email, body.password, meta));
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('two-factor/verify')
  @HttpCode(200)
  async verify(@Body(new ZodPipe(challengeSchema)) body: z.infer<typeof challengeSchema>, @Meta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    return this.finish(res, await this.auth.verifyTwoFactor(body.challengeToken, body.code, meta));
  }

  /** Two-factor setup during sign-in, for roles that require it. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('two-factor/challenge-setup/start')
  @HttpCode(200)
  challengeSetupStart(@Body(new ZodPipe(challengeOnlySchema)) body: z.infer<typeof challengeOnlySchema>) {
    return this.auth.startTwoFactorSetupFromChallenge(body.challengeToken);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('two-factor/challenge-setup/confirm')
  @HttpCode(200)
  async challengeSetupConfirm(@Body(new ZodPipe(challengeSchema)) body: z.infer<typeof challengeSchema>, @Meta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    const { session, recoveryCodes } = await this.auth.confirmTwoFactorSetupFromChallenge(body.challengeToken, body.code, meta);
    this.finish(res, session);
    return { next: 'done', recoveryCodes };
  }

  /** A fresh emailed code while signing in. */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('two-factor/resend')
  @HttpCode(200)
  resendCode(@Body(new ZodPipe(challengeOnlySchema)) body: z.infer<typeof challengeOnlySchema>) {
    return this.auth.resendChallengeCode(body.challengeToken);
  }

  /** Email setup during sign-in, for roles that require two-factor. */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('two-factor/challenge-setup/email/start')
  @HttpCode(200)
  challengeEmailStart(@Body(new ZodPipe(challengeOnlySchema)) body: z.infer<typeof challengeOnlySchema>) {
    return this.auth.startEmailSetupFromChallenge(body.challengeToken);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('two-factor/challenge-setup/email/confirm')
  @HttpCode(200)
  async challengeEmailConfirm(@Body(new ZodPipe(challengeSchema)) body: z.infer<typeof challengeSchema>, @Meta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    const { session, recoveryCodes } = await this.auth.confirmEmailSetupFromChallenge(body.challengeToken, body.code, meta);
    this.finish(res, session);
    return { next: 'done', recoveryCodes };
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('two-factor/email/start')
  @HttpCode(200)
  emailStart(@Auth() auth: AuthState) {
    return this.auth.startEmailTwoFactor(auth.user);
  }

  @Post('two-factor/email/confirm')
  @HttpCode(200)
  async emailConfirm(@Auth() auth: AuthState, @Body(new ZodPipe(codeSchema)) body: z.infer<typeof codeSchema>, @Meta() meta: RequestMeta) {
    return { recoveryCodes: await this.auth.confirmEmailTwoFactor(auth.user.id, body.code, meta) };
  }

  @Post('two-factor/setup/start')
  @HttpCode(200)
  setupStart(@Auth() auth: AuthState) {
    return this.auth.startTwoFactorSetup(auth.user);
  }

  @Post('two-factor/setup/confirm')
  @HttpCode(200)
  async setupConfirm(@Auth() auth: AuthState, @Body(new ZodPipe(codeSchema)) body: z.infer<typeof codeSchema>, @Meta() meta: RequestMeta) {
    return { recoveryCodes: await this.auth.confirmTwoFactorSetup(auth.user.id, body.code, meta) };
  }

  @Post('two-factor/disable')
  @HttpCode(200)
  async disable(@Auth() auth: AuthState, @Body(new ZodPipe(passwordSchema)) body: z.infer<typeof passwordSchema>, @Meta() meta: RequestMeta) {
    await this.auth.disableTwoFactor(auth, body.password, meta);
    return { ok: true };
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Auth() auth: AuthState, @Res({ passthrough: true }) res: Response, @Meta() meta: RequestMeta) {
    await this.auth.revokeSession(auth.session.id);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    await this.auth.logAction(auth.user.id, "auth.sign_out", meta);
    return { ok: true };
  }

  @Post('logout-all')
  @HttpCode(200)
  async logoutAll(@Auth() auth: AuthState, @Res({ passthrough: true }) res: Response) {
    await this.auth.revokeAllSessions(auth.user.id);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  }

  @Get('sessions')
  async sessions(@Auth() auth: AuthState) {
    const list = await this.auth.listSessions(auth.user.id);
    return list.map((s) => ({ id: s.id, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, current: s.id === auth.session.id }));
  }

  @Delete('sessions/:id')
  async revoke(@Auth() auth: AuthState, @Param('id') id: string) {
    const list = await this.auth.listSessions(auth.user.id);
    if (list.some((s) => s.id === id)) await this.auth.revokeSession(id);
    return { ok: true };
  }

  @Post('password/change')
  @HttpCode(200)
  async changePassword(@Auth() auth: AuthState, @Body(new ZodPipe(changePasswordSchema)) body: z.infer<typeof changePasswordSchema>, @Meta() meta: RequestMeta) {
    await this.auth.changePassword(auth, body.currentPassword, body.newPassword, meta);
    return { ok: true };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password/forgot')
  @HttpCode(200)
  async forgot(@Body(new ZodPipe(emailSchema)) body: z.infer<typeof emailSchema>, @Meta() meta: RequestMeta) {
    await this.auth.requestPasswordReset(body.email, meta);
    return { ok: true };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('password/reset')
  @HttpCode(200)
  async reset(@Body(new ZodPipe(resetSchema)) body: z.infer<typeof resetSchema>, @Meta() meta: RequestMeta) {
    await this.auth.resetPassword(body.token, body.password, meta);
    return { ok: true };
  }

  @Public()
  @Get('invite/:token')
  invite(@Param('token') token: string) {
    return this.auth.describeInvite(token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('invite/accept')
  @HttpCode(200)
  async acceptInvite(@Body(new ZodPipe(resetSchema)) body: z.infer<typeof resetSchema>, @Meta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    return this.finish(res, await this.auth.acceptInvite(body.token, body.password, meta));
  }

  @Get('me')
  me(@Auth() auth: AuthState) {
    return this.users.describeMe(auth);
  }

  @Get('me/getting-started')
  gettingStarted(@Auth() auth: AuthState) {
    return this.users.gettingStarted(auth);
  }
}
