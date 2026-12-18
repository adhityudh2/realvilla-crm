import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { DOCUMENT_TEMPLATE_KINDS, INTEGRATION_KEYS, IntegrationKey, TEMPLATE_CONTEXTS, TemplateContext } from '@realvilla/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { Auth, AuthState, Meta, Public, RequestMeta, RequireFlags } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { DocumentTemplatesService } from './document-templates.service';
import { FeedsService } from './feeds.service';
import { IntegrationsService } from './integrations.service';

const keySchema = z.enum(INTEGRATION_KEYS);
const updateSchema = z.object({
  enabled: z.boolean().optional(),
  config: z.record(z.string().max(60), z.union([z.string().max(500), z.array(z.string().max(60)).max(30)])).optional(),
  secrets: z.record(z.string().max(60), z.string().max(8000)).optional(),
});

const templateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(DOCUMENT_TEMPLATE_KINDS),
  context: z.enum(TEMPLATE_CONTEXTS),
  locale: z.enum(['en', 'es']),
  body: z.string().max(60_000),
  isActive: z.boolean().optional(),
});

@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Get()
  @RequireFlags('settings.manage')
  list() {
    return this.integrations.list();
  }

  @Put(':key')
  @RequireFlags('settings.manage')
  update(@Auth() auth: AuthState, @Param('key', new ZodPipe(keySchema)) key: IntegrationKey, @Body(new ZodPipe(updateSchema)) body: z.infer<typeof updateSchema>, @Meta() meta: RequestMeta) {
    return this.integrations.update(auth, key, body, meta);
  }

  @Post(':key/test')
  @RequireFlags('settings.manage')
  test(@Auth() auth: AuthState, @Param('key', new ZodPipe(keySchema)) key: IntegrationKey, @Meta() meta: RequestMeta) {
    return this.integrations.test(auth, key, meta);
  }

  @Post('portal_feeds/new-key')
  @RequireFlags('settings.manage')
  newFeedKey(@Auth() auth: AuthState, @Meta() meta: RequestMeta) {
    return this.integrations.newFeedKey(auth, meta);
  }

  /** Which integrations are on, for showing their buttons. */
  @Get('available')
  available() {
    return this.integrations.available();
  }

  /** The portals switched on, for the per-property choice. */
  @Get('portals')
  portals() {
    return this.integrations.enabledPortals();
  }
}

/** The address each portal reads. No session: the agency's feed key in the address is the check. */
@Controller('feeds')
export class FeedsController {
  constructor(private readonly feeds: FeedsService) {}

  @Public()
  @Get(':file')
  async feed(@Param('file') file: string, @Query('key') key: string | undefined, @Res() res: Response) {
    const portal = /^([a-z0-9_]{1,30})\.xml$/.exec(file)?.[1] ?? '';
    const xml = await this.feeds.xml(portal, String(key ?? ''));
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.end(xml);
  }
}

@Controller('document-templates')
export class DocumentTemplatesController {
  constructor(private readonly templates: DocumentTemplatesService) {}

  @Get()
  list(@Auth() auth: AuthState, @Query('context') context?: string) {
    const c = (TEMPLATE_CONTEXTS as readonly string[]).includes(context ?? '') ? (context as TemplateContext) : undefined;
    return this.templates.list(auth, c);
  }

  @Post()
  @RequireFlags('settings.manage')
  create(@Auth() auth: AuthState, @Body(new ZodPipe(templateSchema)) body: z.infer<typeof templateSchema>, @Meta() meta: RequestMeta) {
    return this.templates.create(auth, body, meta);
  }

  @Patch(':id')
  @RequireFlags('settings.manage')
  update(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(templateSchema.partial())) body: Partial<z.infer<typeof templateSchema>>, @Meta() meta: RequestMeta) {
    return this.templates.update(auth, id, body, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequireFlags('settings.manage')
  async remove(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    await this.templates.remove(auth, id, meta);
  }

  @Post(':id/render')
  render(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ recordId: z.string().uuid() }))) body: { recordId: string }, @Meta() meta: RequestMeta) {
    return this.templates.render(auth, id, body.recordId, meta);
  }
}
