import { MatchingService } from '../matching/matching.service';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { WEBSITE_PLACEMENT } from '@realvilla/shared';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { WebsiteSyncService } from '../website/website-sync.service';
import { PropertiesService, PropertyInput, canPublishLive, canSendForReview } from './properties.service';
import { ForbiddenException, NotFoundException } from '@nestjs/common';

const text = (max: number) => z.string().max(max);
const optText = (max: number) => z.string().trim().max(max).nullable();
const money = z.number().min(0).max(1_000_000_000).nullable();
const count = z.number().min(0).max(500).nullable();
const area = z.number().min(0).max(100_000_000).nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

const image = z.object({
  key: z.string().min(1).max(40),
  assetId: z.string().regex(/^image-[a-zA-Z0-9]+-\d+x\d+-[a-z0-9]+$/).nullable().optional(),
  fileId: z.string().uuid().nullable().optional(),
  captionEn: optText(300).optional(),
  captionEs: optText(300).optional(),
  hotspot: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).nullable().optional(),
}).refine((i) => i.assetId || i.fileId, 'An image needs a file');

const url = z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), 'Use an http or https address');

const item = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('image') }).merge(image.innerType()),
  z.object({ kind: z.literal('youtube'), key: z.string().min(1).max(40), url, thumbnail: image.nullable().optional() }),
  z.object({
    kind: z.literal('video'),
    key: z.string().min(1).max(40),
    fileAssetId: z.string().regex(/^file-[a-zA-Z0-9]+-[a-z0-9]+$/),
    thumbnail: image.nullable().optional(),
    captionEn: optText(300).optional(),
    captionEs: optText(300).optional(),
  }),
]);

const media = z.object({
  cover: image.nullable(),
  groups: z
    .array(
      z.object({
        key: z.string().min(1).max(40),
        titleEn: text(120),
        titleEs: text(120),
        type: z.enum(['regular', 'virtualTour']),
        floorfyUrl: url.nullable().optional(),
        thumbnail: image.nullable().optional(),
        items: z.array(item).max(300),
      }),
    )
    .max(30),
});

const attribute = z.object({
  metaId: z.string().min(1).max(120),
  number: z.number().nullable().optional(),
  string: optText(300).optional(),
  stringEs: optText(300).optional(),
  boolean: z.boolean().nullable().optional(),
  select: optText(200).optional(),
  selectArray: z.array(z.string().max(200)).max(50).nullable().optional(),
});

export const propertySchema = z
  .object({
    status: z.string().max(50),
    responsibleUserId: z.string().uuid().nullable(),
    operation: optText(50),
    propertyType: optText(60),
    price: money,
    titleEn: text(200),
    titleEs: text(200),
    descriptionEn: text(20_000),
    descriptionEs: text(20_000),
    bedrooms: count,
    bathrooms: count,
    builtArea: area,
    usableArea: area,
    plotArea: area,
    attributes: z.array(attribute).max(200),
    complexName: optText(160),
    streetAddress: optText(200),
    municipality: optText(80),
    postalCode: optText(12),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    media,
    cadastralReference: optText(40),
    energyRating: optText(20),
    energyCertificateExpiresAt: date,
    communityFeesMonthly: money,
    ibiYearly: money,
    custom: z.record(z.unknown()),
  })
  .partial();

const listSchema = z.object({
  q: z.string().max(100).optional(),
  status: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').filter(Boolean) : undefined)),
  responsibleUserId: z.string().uuid().optional(),
  municipality: z.string().max(80).optional(),
  propertyType: z.string().max(60).optional(),
  operation: z.string().max(50).optional(),
  minPrice: z.coerce.number().optional(),
  maxPrice: z.coerce.number().optional(),
  website: z.enum(['published', 'not_published', 'error', 'unsent']).optional(),
  sort: z.string().max(40).optional(),
  page: z.coerce.number().int().optional(),
  pageSize: z.coerce.number().int().optional(),
});

const reassignSchema = z.object({ userId: z.string().uuid(), confirmDifferent: z.boolean().optional() });
const sharesSchema = z.object({ shares: z.array(z.object({ userId: z.string().uuid(), access: z.enum(['view', 'edit']) })).max(30) });

@Controller('properties')
export class PropertiesController {
  constructor(
    private readonly properties: PropertiesService,
    private readonly matching: MatchingService,
    private readonly website: WebsiteSyncService,
  ) {}

  @Get()
  list(@Auth() auth: AuthState, @Query(new ZodPipe(listSchema as z.ZodType<z.infer<typeof listSchema>, z.ZodTypeDef, unknown>)) q: z.infer<typeof listSchema>) {
    return this.properties.list(auth, q);
  }

  @Post()
  async create(@Auth() auth: AuthState, @Body(new ZodPipe(propertySchema.extend({ ownerId: z.string().uuid().optional() }))) body: PropertyInput & { ownerId?: string }, @Meta() meta: RequestMeta) {
    const { ownerId, ...input } = body;
    const p = await this.properties.create(auth, input, meta, ownerId);
    if (p.status === 'available') await this.matching.propertyStatusChanged(p.id);
    // A new listing created straight into a public status goes to the website.
    if (WEBSITE_PLACEMENT[p.status]?.mode === 'publish') await this.website.sendAfterSave(p.id, canPublishLive(auth) ? 'live' : 'review', auth.user.id);
    return this.properties.get(auth, p.id);
  }

  @Get(':id')
  get(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string) {
    return this.properties.get(auth, id);
  }

  @Get(':id/activity')
  activity(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string) {
    return this.properties.activity(auth, id);
  }

  @Patch(':id')
  async update(
    @Auth() auth: AuthState,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(propertySchema)) body: PropertyInput,
    @Meta() meta: RequestMeta,
  ) {
    return this.saveAndSync(auth, id, body, meta);
  }

  /** Puts back the values one past change replaced, as a new edit that the history shows too. */
  @Post(':id/restore/:auditId')
  @HttpCode(200)
  async restore(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Param('auditId') auditId: string, @Meta() meta: RequestMeta) {
    if (!/^\d{1,18}$/.test(auditId)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'That version is not in this property’s history.' });
    const input = await this.properties.restoreInput(auth, id, auditId);
    return this.saveAndSync(auth, id, input, meta, auditId);
  }

  private async saveAndSync(auth: AuthState, id: string, body: PropertyInput, meta: RequestMeta, restoredFrom?: string) {
    const { property, changed } = await this.properties.update(auth, id, body, meta, restoredFrom);
    if (changed.includes('status')) await this.matching.propertyStatusChanged(id);
    // Listings already on the website follow every change: live for roles that publish, as a draft otherwise.
    const onWebsite = property.websiteState !== 'none' || WEBSITE_PLACEMENT[property.status]?.mode === 'publish';
    if (changed.length && onWebsite && canSendForReview(auth)) {
      await this.website.sendAfterSave(id, canPublishLive(auth) ? 'live' : 'review', auth.user.id);
    } else if (changed.length && onWebsite) {
      // A role that edits but does not send (audit B39): the change waits for someone who publishes.
      await this.website.markUnsent(id);
    }
    return this.properties.get(auth, id);
  }

  @Post(':id/reassign')
  @HttpCode(200)
  async reassign(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reassignSchema)) body: z.infer<typeof reassignSchema>, @Meta() meta: RequestMeta) {
    await this.properties.reassign(auth, id, body.userId, meta, body.confirmDifferent);
    return this.properties.get(auth, id);
  }

  @Put(':id/portals')
  async portals(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ portals: z.array(z.string().max(30)).max(20) }))) body: { portals: string[] }, @Meta() meta: RequestMeta) {
    await this.properties.setPortals(auth, id, body.portals, meta);
    return this.properties.get(auth, id);
  }

  @Put(':id/shares')
  async shares(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(sharesSchema)) body: z.infer<typeof sharesSchema>, @Meta() meta: RequestMeta) {
    await this.properties.setShares(auth, id, body.shares, meta);
    return this.properties.get(auth, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    return this.properties.remove(auth, id, meta);
  }

  /** Puts the listing live (making it Available if it was a draft). */
  @Post(':id/website/publish')
  @HttpCode(200)
  async publish(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    if (!canPublishLive(auth)) throw new ForbiddenException({ code: 'PUBLISH_FORBIDDEN', message: 'Your role sends listings for review instead.' });
    const p = await this.properties.findOrFail(id);
    if (WEBSITE_PLACEMENT[p.status]?.mode !== 'publish') {
      await this.properties.update(auth, id, { status: 'available' }, meta);
      await this.matching.propertyStatusChanged(id);
    } else await this.ensureCanEdit(auth, id);
    await this.website.pushQuietly(id, 'live', auth.user.id);
    return this.properties.get(auth, id);
  }

  /** Saves the listing to the website as a draft for a manager to publish. */
  @Post(':id/website/review')
  @HttpCode(200)
  async review(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    if (!canSendForReview(auth)) throw new ForbiddenException({ code: 'PUBLISH_FORBIDDEN', message: 'Your role cannot send listings to the website.' });
    const p = await this.properties.findOrFail(id);
    if (p.status === 'draft') await this.properties.update(auth, id, { status: 'pending_approval' }, meta);
    else await this.ensureCanEdit(auth, id);
    await this.website.pushQuietly(id, 'review', auth.user.id);
    return this.properties.get(auth, id);
  }

  /** Takes the listing off the website by marking it withdrawn. It is never deleted. */
  @Post(':id/website/unpublish')
  @HttpCode(200)
  async unpublish(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    if (!canPublishLive(auth)) throw new ForbiddenException({ code: 'PUBLISH_FORBIDDEN', message: 'Your role cannot take listings off the website.' });
    const { changed } = await this.properties.update(auth, id, { status: 'withdrawn' }, meta);
    if (changed.includes('status')) await this.matching.propertyStatusChanged(id);
    await this.website.pushQuietly(id, 'live', auth.user.id);
    return this.properties.get(auth, id);
  }

  /** Tries the last website write again. */
  @Post(':id/website/retry')
  @HttpCode(200)
  async retry(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string) {
    if (!canSendForReview(auth)) throw new ForbiddenException({ code: 'PUBLISH_FORBIDDEN', message: 'Your role cannot send listings to the website.' });
    await this.ensureCanEdit(auth, id);
    await this.website.pushQuietly(id, canPublishLive(auth) ? 'live' : 'review', auth.user.id);
    return this.properties.get(auth, id);
  }

  private async ensureCanEdit(auth: AuthState, id: string) {
    const detail = await this.properties.get(auth, id);
    if (!detail.permissions.edit) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot edit this property.' });
  }
}
