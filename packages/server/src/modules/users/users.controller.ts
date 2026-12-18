import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { NOTIFICATION_GROUP_KEYS, SAVED_VIEW_PAGES, SAVED_VIEWS_MAX } from '@realvilla/shared';
import type { Response } from 'express';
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
const profileSchema = updateSchema
  .omit({ roleId: true })
  .extend({
    mutedNotifications: z.array(z.enum(NOTIFICATION_GROUP_KEYS as [string, ...string[]])).max(20),
    savedViews: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(40),
          page: z.enum(SAVED_VIEW_PAGES),
          name: z.string().trim().min(1).max(60),
          query: z.string().max(1000),
        }),
      )
      .max(SAVED_VIEWS_MAX),
  })
  .partial();

/** Profile photos are made small in the browser; this is a generous ceiling. */
const AVATAR_MAX_BYTES = 1024 * 1024;
const AVATAR_TYPES: { ext: string; mime: string; test: (b: Buffer) => boolean }[] = [
  { ext: 'jpg', mime: 'image/jpeg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', mime: 'image/png', test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', mime: 'image/webp', test: (b) => b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
];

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

  @Post('me/avatar')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: AVATAR_MAX_BYTES, files: 1 } }))
  setAvatar(@Auth() auth: AuthState, @UploadedFile() file: { buffer: Buffer } | undefined, @Meta() meta: RequestMeta) {
    const type = file && AVATAR_TYPES.find((t) => t.test(file.buffer));
    if (!file || !type) throw new BadRequestException({ code: 'BAD_IMAGE', message: 'Choose a JPG, PNG or WebP picture.' });
    return this.users.setAvatar(auth, file.buffer, type.ext, meta);
  }

  @Delete('me/avatar')
  removeAvatar(@Auth() auth: AuthState, @Meta() meta: RequestMeta) {
    return this.users.removeAvatar(auth, meta);
  }

  /** Any signed-in person may see a colleague's photo. */
  @Get('users/:id/avatar/:file')
  async avatar(@Param('id', ParseUUIDPipe) id: string, @Param('file') file: string, @Res() res: Response) {
    const { data, ext } = await this.users.avatar(id, file);
    res.setHeader('Content-Type', AVATAR_TYPES.find((t) => t.ext === ext)?.mime ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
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
