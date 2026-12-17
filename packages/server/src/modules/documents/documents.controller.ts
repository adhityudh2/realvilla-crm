import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DOCUMENT_MAX_BYTES, DOCUMENT_OBJECTS, DOCUMENT_STATUSES, DocumentObject, PREVIEWABLE_MIME_TYPES } from '@realvilla/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { DocumentsService } from './documents.service';

const Id = (name = 'id') => Param(name, ParseUUIDPipe);
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const empty = (v: unknown) => (v === '' ? null : v);

const fields = {
  category: z.string().trim().min(1).max(60),
  title: z.string().trim().max(200).optional(),
  status: z.enum(DOCUMENT_STATUSES).optional(),
  signedBy: z.preprocess(empty, z.string().trim().max(200).nullable().optional()),
  signedAt: z.preprocess(empty, day.nullable().optional()),
  expiresAt: z.preprocess(empty, day.nullable().optional()),
  notes: z.string().max(5000).optional(),
};
const createSchema = z.object({ ...fields, objectKey: z.enum(DOCUMENT_OBJECTS), recordId: uuid });
const patchSchema = z.object(fields).partial();

interface Upload {
  originalname: string;
  buffer: Buffer;
  size: number;
}

const upload = () => FileInterceptor('file', { limits: { fileSize: DOCUMENT_MAX_BYTES, files: 1 } });
const needFile = (file?: Upload) => {
  if (!file) throw new BadRequestException({ code: 'BAD_FILE', message: 'No file received.' });
  return file;
};

/** Documents on buyers, owners, properties and deals. Files are only served here, after the access check. */
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  list(@Auth() auth: AuthState, @Query() q: Record<string, string | undefined>) {
    const objectKey = (DOCUMENT_OBJECTS as readonly string[]).includes(q.objectKey ?? '') ? (q.objectKey as DocumentObject) : undefined;
    const recordId = q.recordId && uuid.safeParse(q.recordId).success ? q.recordId : undefined;
    const days = q.expiringDays !== undefined ? Number(q.expiringDays) : undefined;
    return this.documents.list(auth, {
      objectKey: objectKey && recordId ? objectKey : undefined,
      recordId: objectKey && recordId ? recordId : undefined,
      category: q.category?.slice(0, 60) || undefined,
      status: (DOCUMENT_STATUSES as readonly string[]).includes(q.status ?? '') ? q.status : undefined,
      expiringDays: days !== undefined && Number.isFinite(days) ? Math.max(0, Math.min(3650, Math.round(days))) : undefined,
      q: q.q?.slice(0, 200),
    });
  }

  @Get(':id')
  get(@Auth() auth: AuthState, @Id() id: string) {
    return this.documents.get(auth, id);
  }

  @Get(':id/file')
  async file(@Auth() auth: AuthState, @Id() id: string, @Query('version') version: string | undefined, @Query('download') download: string | undefined, @Meta() meta: RequestMeta, @Res() res: Response) {
    const v = version !== undefined ? Number(version) : undefined;
    const f = await this.documents.file(auth, id, v !== undefined && Number.isInteger(v) && v > 0 ? v : undefined, meta);
    const inline = !download && PREVIEWABLE_MIME_TYPES.includes(f.mimeType);
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Length', String(f.data.length));
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${f.fileName.replace(/["\\\r\n]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.end(f.data);
  }

  @Post()
  @UseInterceptors(upload())
  create(@Auth() auth: AuthState, @UploadedFile() file: Upload | undefined, @Body(new ZodPipe(createSchema)) body: z.infer<typeof createSchema>, @Meta() meta: RequestMeta) {
    const { objectKey, recordId, ...input } = body;
    return this.documents.create(auth, objectKey, recordId, input, needFile(file), meta);
  }

  @Patch(':id')
  update(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(patchSchema)) body: z.infer<typeof patchSchema>, @Meta() meta: RequestMeta) {
    return this.documents.update(auth, id, body, meta);
  }

  @Post(':id/versions')
  @UseInterceptors(upload())
  addVersion(@Auth() auth: AuthState, @Id() id: string, @UploadedFile() file: Upload | undefined, @Meta() meta: RequestMeta) {
    return this.documents.addVersion(auth, id, needFile(file), meta);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    await this.documents.remove(auth, id, meta);
  }
}
