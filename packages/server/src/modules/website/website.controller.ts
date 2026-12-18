import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Req, UnauthorizedException } from '@nestjs/common';
import { MAPPED_CHARACTERISTICS } from '@realvilla/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { Auth, AuthState, Public, RequireFlags } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { WebsiteSyncService } from './website-sync.service';

const settingsSchema = z.object({
  attributeMap: z.object(Object.fromEntries(MAPPED_CHARACTERISTICS.map((k) => [k, z.string().max(120).nullable().optional()]))),
  attributeMapManual: z.array(z.enum(MAPPED_CHARACTERISTICS)).optional(),
  acceptStudioChanges: z.boolean(),
});

const label = z.string().trim().min(1).max(80);
const attributeSchema = z.object({
  labelEn: label,
  labelEs: label,
  shortLabelEn: z.string().trim().max(40).optional(),
  shortLabelEs: z.string().trim().max(40).optional(),
  valueType: z.enum(['number', 'boolean', 'select', 'string']),
  options: z.array(z.object({ en: z.string().trim().max(80), es: z.string().trim().max(80) })).max(60).optional(),
  isMultiSelect: z.boolean().optional(),
  unitEn: z.string().trim().max(20).optional(),
  unitEs: z.string().trim().max(20).optional(),
  categoryId: z.string().max(120).nullable().optional(),
});

@Controller('website')
export class WebsiteController {
  constructor(private readonly sync: WebsiteSyncService) {}

  @Get('status')
  status() {
    return this.sync.status();
  }

  /** Attribute definitions from the website, for the property form. */
  @Get('attributes')
  attributes() {
    return this.sync.listAttributes();
  }

  /** The website's attribute groups, for adding an attribute. */
  @RequireFlags('settings.manage')
  @Get('attribute-categories')
  attributeCategories() {
    return this.sync.attributeCategories();
  }

  /** Adds an attribute on the website (Sanity) and copies the catalog again. */
  @RequireFlags('settings.manage')
  @Post('attributes')
  createAttribute(@Auth() auth: AuthState, @Body(new ZodPipe(attributeSchema)) body: z.infer<typeof attributeSchema>) {
    return this.sync.createAttribute(body, auth.user.id);
  }

  @RequireFlags('settings.manage')
  @Get('attributes/:id/removal')
  reviewRemoval(@Param('id') id: string) {
    return this.sync.reviewAttributeRemoval(id);
  }

  @RequireFlags('settings.manage')
  @Post('attributes/:id/remove')
  @HttpCode(200)
  removeAttribute(
    @Auth() auth: AuthState,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ revision: z.string().regex(/^[0-9a-f]{64}$/) }))) body: { revision: string },
  ) {
    return this.sync.deleteAttribute(id, body.revision, auth.user.id);
  }

  @RequireFlags('settings.manage')
  @Get('settings')
  settings() {
    return this.sync.getSettings();
  }

  @RequireFlags('settings.manage')
  @Put('settings')
  setSettings(@Auth() auth: AuthState, @Body(new ZodPipe(settingsSchema)) body: z.infer<typeof settingsSchema>) {
    return this.sync.setSettings(body, auth.user.id);
  }

  @RequireFlags('settings.manage')
  @Post('catalog/refresh')
  @HttpCode(200)
  refreshCatalog(@Auth() auth: AuthState) {
    return this.sync.refreshCatalog(auth.user.id);
  }

  /** Outside production: removes [TEST] and E2E listings and the website documents the CRM made for them. */
  @RequireFlags('settings.manage')
  @Post('test-data/purge')
  @HttpCode(200)
  purgeTestData(@Auth() auth: AuthState) {
    return this.sync.purgeTestData(auth.user.id);
  }

  /** Reads every listing from Sanity and brings it into the CRM. Never writes to Sanity. */
  @RequireFlags('settings.manage')
  @Post('import')
  @HttpCode(200)
  import(@Auth() auth: AuthState) {
    return this.sync.importAll(auth.user.id);
  }
}

/** Sanity calls this when a property changes in Studio. Checked by signature, not by session. */
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly sync: WebsiteSyncService) {}

  @Public()
  @Post('sanity')
  @HttpCode(200)
  async sanity(@Req() req: Request & { rawBody?: Buffer }, @Headers('sanity-webhook-signature') signature: string | undefined) {
    if (!this.sync.verifyWebhook(req.rawBody, signature)) {
      throw new UnauthorizedException({ code: 'BAD_SIGNATURE', message: 'Signature check failed.' });
    }
    const body = req.body as { _id?: string; ids?: { created?: string[]; updated?: string[]; deleted?: string[] } };
    const ids = new Set<string>();
    if (body?._id) ids.add(body._id);
    for (const list of [body?.ids?.created, body?.ids?.updated, body?.ids?.deleted]) for (const id of list ?? []) ids.add(id);
    const results = [];
    for (const id of [...ids].slice(0, 50)) results.push({ id, ...(await this.sync.handleChange(String(id))) });
    return { ok: true, results };
  }
}
