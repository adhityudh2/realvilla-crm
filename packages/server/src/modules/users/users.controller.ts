import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta, RequireFlags } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { UsersService } from './users.service';

const locale = z.enum(['en', 'es']);
const name = z.string().trim().min(1).max(80);
const inviteSchema = z.object({
  email: z.string().email().max(200),
  firstName: name,
  lastName: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  roleId: z.string().uuid(),
  locale,
});
const updateSchema = z
  .object({ firstName: name, lastName: z.string().trim().max(80), phone: z.string().trim().max(40), locale, roleId: z.string().uuid() })
  .partial();
const profileSchema = updateSchema.omit({ roleId: true });

@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('users/directory')
  directory() {
    return this.users.directory();
  }

  @Patch('me')
  profile(@Auth() auth: AuthState, @Body(new ZodPipe(profileSchema)) body: z.infer<typeof profileSchema>, @Meta() meta: RequestMeta) {
    return this.users.updateProfile(auth, body, meta);
  }

  @RequireFlags('users.manage')
  @Get('users')
  list() {
    return this.users.list();
  }

  @RequireFlags('users.manage')
  @Post('users/invite')
  invite(@Auth() auth: AuthState, @Body(new ZodPipe(inviteSchema)) body: z.infer<typeof inviteSchema>, @Meta() meta: RequestMeta) {
    return this.users.invite(body, auth.user, meta);
  }

  @RequireFlags('users.manage')
  @Patch('users/:id')
  update(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateSchema)) body: z.infer<typeof updateSchema>, @Meta() meta: RequestMeta) {
    return this.users.update(id, body, auth.user, meta);
  }

  @RequireFlags('users.manage')
  @Post('users/:id/resend-invite')
  @HttpCode(200)
  resend(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    return this.users.resendInvite(id, auth.user, meta);
  }

  @RequireFlags('users.manage')
  @Post('users/:id/deactivate')
  @HttpCode(200)
  deactivate(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    return this.users.deactivate(id, auth.user, meta);
  }

  @RequireFlags('users.manage')
  @Post('users/:id/reactivate')
  @HttpCode(200)
  reactivate(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    return this.users.reactivate(id, auth.user, meta);
  }

  @RequireFlags('users.manage')
  @Post('users/:id/reset-two-factor')
  @HttpCode(200)
  resetTwoFactor(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    return this.users.resetTwoFactor(id, auth.user, meta);
  }
}
