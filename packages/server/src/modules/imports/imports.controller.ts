import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { ImportOptions, ImportsService } from './imports.service';

const optionsSchema = z.object({
  mapping: z.record(z.string().regex(/^\d{1,3}$/), z.string().max(120)),
  duplicateAction: z.enum(['skip', 'update', 'create']),
  responsibleUserId: z.string().uuid().nullable().default(null),
  stage: z.string().max(60).nullable().default(null),
  leadSource: z.string().max(60).nullable().default(null),
  privacyAccepted: z.boolean().default(false),
});

/** Spreadsheet import of existing contacts: upload, map the columns, preview, import. */
@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Post(':object')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024, files: 1 } }))
  upload(@Auth() auth: AuthState, @Param('object') object: string, @UploadedFile() file: { originalname: string; buffer: Buffer } | undefined) {
    if (object !== 'buyers' && object !== 'owners') throw new BadRequestException({ code: 'NOT_FOUND', message: 'Unknown record type.' });
    if (!file) throw new BadRequestException({ code: 'BAD_FILE', message: 'No file received.' });
    return this.imports.upload(auth, object === 'buyers' ? 'buyer' : 'owner', file);
  }

  @Get('job/:id')
  get(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string) {
    return this.imports.get(auth, id);
  }

  @Post('job/:id/preview')
  @HttpCode(200)
  preview(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(optionsSchema)) b: ImportOptions) {
    return this.imports.preview(auth, id, b);
  }

  @Post('job/:id/run')
  @HttpCode(200)
  run(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(optionsSchema)) b: ImportOptions, @Meta() meta: RequestMeta) {
    return this.imports.run(auth, id, b, meta);
  }
}
