import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import {
  ASSET_MAX_BYTES,
  ASSET_STATUSES,
  AssetStatus,
  BRAND_FONTS,
  CAROUSEL_MAX_SLIDES,
  FORMAT_KEYS,
  HEX_COLOR,
  TEMPLATE_KINDS,
  TEMPLATE_LAYOUTS,
  TEMPLATE_SCOPES,
  TEMPLATE_THEMES,
  TEXT_CASES,
  TemplateKind,
} from '@realvilla/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { MarketingService } from './marketing.service';

const Id = (name = 'id') => Param(name, ParseUUIDPipe);
const uuid = z.string().uuid();
const color = z.string().regex(HEX_COLOR);
const text = (max: number) => z.string().trim().max(max);

const brandSchema = z
  .object({
    logoFileId: uuid.nullable(),
    primaryColor: color,
    accentColor: color,
    backgroundColor: color,
    headingFont: z.enum(BRAND_FONTS),
    bodyFont: z.enum(BRAND_FONTS),
    phone: text(40),
    email: z.union([z.literal(''), z.string().trim().email().max(200)]),
    taglineEn: text(140),
    taglineEs: text(140),
  })
  .partial();
const settingsSchema = z.object({ brand: brandSchema.optional(), approvalRequired: z.boolean().optional() });

const optionsSchema = z
  .object({
    showPrice: z.boolean(),
    showEnergy: z.boolean(),
    showAgent: z.boolean(),
    showQr: z.boolean(),
    showReference: z.boolean(),
    showFeatures: z.boolean(),
    headlineEn: text(80),
    headlineEs: text(80),
    titleCase: z.enum(TEXT_CASES),
    headlineCase: z.enum(TEXT_CASES),
  })
  .partial();
const templateFields = {
  name: z.string().trim().min(1).max(120),
  kind: z.enum(TEMPLATE_KINDS),
  theme: z.enum(TEMPLATE_THEMES),
  layout: z.enum(TEMPLATE_LAYOUTS),
  formats: z.array(z.enum(FORMAT_KEYS)).min(1).max(FORMAT_KEYS.length),
  options: optionsSchema.default({}),
  captionEn: z.string().max(2200).default(''),
  captionEs: z.string().max(2200).default(''),
};
const createTemplateSchema = z.object({ ...templateFields, scope: z.enum(TEMPLATE_SCOPES) });
const updateTemplateSchema = z.object(templateFields).partial();

const assetMetaSchema = z.object({
  propertyId: uuid,
  templateId: uuid.nullable().default(null),
  format: z.enum(FORMAT_KEYS),
  locale: z.enum(['en', 'es']),
  title: z.string().trim().min(1).max(200),
  caption: z.string().max(2200).default(''),
  width: z.number().int().positive().max(10_000).nullable().optional(),
  height: z.number().int().positive().max(10_000).nullable().optional(),
  pages: z.number().int().positive().max(100).nullable().optional(),
});
const reviewSchema = z.object({ approve: z.boolean(), note: z.string().trim().max(1000).nullable().optional() });

interface Upload {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const send = (res: Response, mimeType: string, data: Buffer, extra: Record<string, string> = {}) => {
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Length', String(data.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.end(data);
};

/** Marketing studio: brand kit, templates, what the studio draws from and the library of what was made. */
@Controller('marketing')
export class MarketingController {
  constructor(private readonly marketing: MarketingService) {}

  @Get('settings')
  settings(@Auth() auth: AuthState) {
    return this.marketing.getSettings(auth);
  }

  @Patch('settings')
  setSettings(@Auth() auth: AuthState, @Body(new ZodPipe(settingsSchema)) body: z.infer<typeof settingsSchema>, @Meta() meta: RequestMeta) {
    return this.marketing.setSettings(auth, body, meta);
  }

  @Post('logo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  logo(@Auth() auth: AuthState, @UploadedFile() file: Upload | undefined) {
    if (!file) throw new BadRequestException({ code: 'BAD_FILE', message: 'No file received.' });
    return this.marketing.uploadLogo(auth, file);
  }

  @Get('templates')
  templates(@Auth() auth: AuthState, @Query('kind') kind?: string) {
    return this.marketing.listTemplates(auth, (TEMPLATE_KINDS as readonly string[]).includes(kind ?? '') ? (kind as TemplateKind) : undefined);
  }

  @Post('templates')
  createTemplate(@Auth() auth: AuthState, @Body(new ZodPipe(createTemplateSchema)) body: z.infer<typeof createTemplateSchema>, @Meta() meta: RequestMeta) {
    return this.marketing.createTemplate(auth, body, meta);
  }

  @Patch('templates/:id')
  updateTemplate(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(updateTemplateSchema)) body: z.infer<typeof updateTemplateSchema>, @Meta() meta: RequestMeta) {
    return this.marketing.updateTemplate(auth, id, body, meta);
  }

  @Post('templates/:id/copy')
  copyTemplate(@Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    return this.marketing.copyTemplate(auth, id, meta);
  }

  @Delete('templates/:id')
  @HttpCode(204)
  async removeTemplate(@Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    await this.marketing.removeTemplate(auth, id, meta);
  }

  @Get('properties/:id/context')
  context(@Auth() auth: AuthState, @Id() id: string) {
    return this.marketing.context(auth, id);
  }

  @Get('properties/:id/comparables')
  comparables(@Auth() auth: AuthState, @Id() id: string) {
    return this.marketing.comparables(auth, id);
  }

  @Get('photos/:propertyId/:key')
  async photo(@Auth() auth: AuthState, @Id('propertyId') propertyId: string, @Param('key') key: string, @Query('w') w: string | undefined, @Res() res: Response) {
    const width = Math.max(200, Math.min(2400, Number(w) || 1600));
    const f = await this.marketing.photo(auth, propertyId, key.slice(0, 200), width);
    send(res, f.mimeType, f.data, { 'Cache-Control': 'private, max-age=3600' });
  }

  @Get('assets')
  assets(@Auth() auth: AuthState, @Query() q: Record<string, string | undefined>) {
    return this.marketing.listAssets(auth, {
      propertyId: q.propertyId && uuid.safeParse(q.propertyId).success ? q.propertyId : undefined,
      kind: (TEMPLATE_KINDS as readonly string[]).includes(q.kind ?? '') ? (q.kind as TemplateKind) : undefined,
      status: (ASSET_STATUSES as readonly string[]).includes(q.status ?? '') ? (q.status as AssetStatus) : undefined,
      createdById: q.createdById && uuid.safeParse(q.createdById).success ? q.createdById : undefined,
      q: q.q?.slice(0, 200) || undefined,
    });
  }

  /** Files come as `files`, with what they are as JSON in `meta`. */
  @Post('assets')
  @UseInterceptors(FilesInterceptor('files', CAROUSEL_MAX_SLIDES, { limits: { fileSize: ASSET_MAX_BYTES, files: CAROUSEL_MAX_SLIDES } }))
  createAssets(@Auth() auth: AuthState, @UploadedFiles() files: Upload[] | undefined, @Body('meta') raw: string | undefined, @Meta() meta: RequestMeta) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw ?? '');
    } catch {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Describe the files in meta.' });
    }
    const input = assetMetaSchema.safeParse(parsed);
    if (!input.success) throw new BadRequestException({ code: 'VALIDATION', message: 'Some details are not valid.', issues: input.error.issues });
    return this.marketing.createAssets(auth, input.data, files ?? [], meta);
  }

  @Get('assets/:id/file')
  async file(@Auth() auth: AuthState, @Id() id: string, @Query('download') download: string | undefined, @Res() res: Response) {
    const f = await this.marketing.file(auth, id);
    const name = f.fileName.replace(/["\\\r\n]/g, '_');
    send(res, f.mimeType, f.data, {
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    });
  }

  @Post('assets/:id/review')
  review(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(reviewSchema)) body: z.infer<typeof reviewSchema>, @Meta() meta: RequestMeta) {
    return this.marketing.review(auth, id, body.approve, body.note ?? null, meta);
  }

  @Delete('assets/:id')
  @HttpCode(204)
  async remove(@Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    await this.marketing.remove(auth, id, meta);
  }
}
