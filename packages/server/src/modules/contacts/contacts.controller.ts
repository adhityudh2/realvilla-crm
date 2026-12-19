import { MatchingService } from '../matching/matching.service';
import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, PipeTransform, Patch, Post, Put, Query } from '@nestjs/common';
import { CONSENT_CHANNELS, CONSENT_KINDS, ContactObject, MANUAL_ACTIVITY_TYPES, OWNER_PROPERTY_ROLES, PORTAL_LINK_STATUSES, canDoAny } from '@realvilla/shared';
import { ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { ContactInput, ContactsService } from './contacts.service';
import { LinksService } from './links.service';

/** "buyers" or "owners" in the address, the object key inside. */
class ObjectPipe implements PipeTransform<string, ContactObject> {
  transform(v: string): ContactObject {
    if (v === 'buyers') return 'buyer';
    if (v === 'owners') return 'owner';
    throw new BadRequestException({ code: 'NOT_FOUND', message: 'Unknown record type.' });
  }
}
const Obj = () => Param('object', new ObjectPipe());
const Id = (name = 'id') => Param(name, ParseUUIDPipe);

// Field values are checked against the field metadata in the service; here only the envelope.
const input = z.record(z.string().max(80), z.unknown()).refine((o) => Object.keys(o).length <= 150, 'Too many fields');
const userId = z.string().uuid();
const createSchema = z.object({ values: input, allowDuplicate: z.boolean().optional() });
const sharesSchema = z.object({ shares: z.array(z.object({ userId, access: z.enum(['view', 'edit']) })).max(30) });
const activitySchema = z.object({ type: z.enum(MANUAL_ACTIVITY_TYPES), body: z.string().max(10_000), occurredAt: z.string().datetime({ offset: true }).optional() });
const consentSchema = z.object({
  kind: z.enum(CONSENT_KINDS),
  granted: z.boolean(),
  channel: z.enum(CONSENT_CHANNELS),
  wording: z.string().max(2000).optional(),
  at: z.string().datetime({ offset: true }).optional(),
});
const linkSchema = z.object({ decision: z.enum(['align', 'keep']).optional(), propertyId: z.string().uuid(), role: z.enum(OWNER_PROPERTY_ROLES), sharePercent: z.number().min(0).max(100).nullable() });
const linkPatch = z.object({ role: z.enum(OWNER_PROPERTY_ROLES).optional(), sharePercent: z.number().min(0).max(100).nullable().optional() });
const portalSchema = z.object({
  url: z.string().trim().url().max(1000).refine((u) => /^https?:\/\//i.test(u), 'Use an http or https address').optional(),
  title: z.string().trim().max(300).optional(),
  price: z.number().min(0).max(1_000_000_000).nullable().optional(),
  location: z.string().trim().max(200).optional(),
  bedrooms: z.number().min(0).max(100).nullable().optional(),
  area: z.number().min(0).max(1_000_000).nullable().optional(),
  notes: z.string().max(2000).optional(),
  status: z.enum(PORTAL_LINK_STATUSES).optional(),
  collectionId: z.string().uuid().nullable().optional(),
  unavailable: z.boolean().optional(),
});
const collectionSchema = z.object({ name: z.string().trim().min(1).max(120), linkIds: z.array(z.string().uuid()).max(200).default([]) });
const sendSchema = z
  .object({ collectionId: z.string().uuid().optional(), linkIds: z.array(z.string().uuid()).max(200).optional(), channel: z.enum(['whatsapp', 'email']), locale: z.enum(['en', 'es']) })
  .refine((v) => v.collectionId || v.linkIds?.length, 'Pick a collection or links');

const listQuery = (q: Record<string, string | string[] | undefined>) => ({
  q: typeof q.q === 'string' ? q.q.slice(0, 200) : undefined,
  stage: q.stage ? (Array.isArray(q.stage) ? q.stage : String(q.stage).split(',')).filter(Boolean) : undefined,
  responsibleUserId: typeof q.responsibleUserId === 'string' ? q.responsibleUserId : undefined,
  leadSource: typeof q.leadSource === 'string' ? q.leadSource : undefined,
  tag: typeof q.tag === 'string' ? q.tag : undefined,
  needsContact: q.needsContact === 'true' || undefined,
  review: q.review === 'true' || undefined,
  advisorUserId: typeof q.advisorUserId === 'string' ? q.advisorUserId : undefined,
  sort: typeof q.sort === 'string' ? q.sort.slice(0, 40) : undefined,
  page: q.page ? Math.max(Number(q.page) || 1, 1) : 1,
  pageSize: q.pageSize ? Math.min(Math.max(Number(q.pageSize) || 50, 1), 500) : undefined,
});

@Controller('contacts')
export class ContactsController {
  constructor(
    private readonly contacts: ContactsService,
    private readonly matching: MatchingService,
    private readonly links: LinksService,
  ) {}

  /** Is this phone or email already in the CRM? Used while typing a new contact. */
  @Get('duplicates')
  async duplicates(
    @Auth() auth: AuthState,
    @Query('phone') phone?: string,
    @Query('email') email?: string,
    @Query('whatsapp') whatsapp?: string,
    @Query('firstName') firstName?: string,
    @Query('lastName') lastName?: string,
  ) {
    if (!canDoAny(auth.access, 'buyer', 'create') && !canDoAny(auth.access, 'owner', 'create') && !canDoAny(auth.access, 'buyer', 'view') && !canDoAny(auth.access, 'owner', 'view')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot see contacts.' });
    }
    return this.contacts.findPossibleDuplicates(auth.access, { phone, email, whatsapp, firstName, lastName });
  }

  @Get(':object')
  list(@Obj() object: ContactObject, @Auth() auth: AuthState, @Query() q: Record<string, string | string[] | undefined>) {
    return this.contacts.list(object, auth, listQuery(q));
  }

  @Post(':object')
  async create(@Obj() object: ContactObject, @Auth() auth: AuthState, @Body(new ZodPipe(createSchema)) body: z.infer<typeof createSchema>, @Meta() meta: RequestMeta) {
    const r = await this.contacts.create(object, auth, body.values as ContactInput, { allowDuplicate: body.allowDuplicate }, meta);
    if (object === 'buyer') await this.matching.buyerChanged(auth, r.id);
    return this.contacts.view(object, auth, r.id);
  }

  @Get(':object/:id')
  async get(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    const out = await this.contacts.get(object, auth, id);
    // An outside partner's every look at a client is on the record (brief: financial advisor, "Activity").
    if (auth.role.isExternal) await this.contacts.logExternalView(object, auth, id, meta);
    return out;
  }

  @Patch(':object/:id')
  async update(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(input)) body: Record<string, unknown>, @Meta() meta: RequestMeta) {
    const res = await this.contacts.update(object, auth, id, body as ContactInput, meta);
    if (object === 'buyer' && res.changed.some((k) => ['searchCriteria', 'maxBudget'].includes(k))) await this.matching.buyerChanged(auth, id);
    return { ...res, record: await this.contacts.view(object, auth, id) };
  }

  @Delete(':object/:id')
  @HttpCode(204)
  async remove(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    await this.contacts.remove(object, auth, id, meta);
  }

  @Put(':object/:id/responsible')
  async reassign(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(z.object({ userId, confirmDifferent: z.boolean().optional() }))) b: { userId: string; confirmDifferent?: boolean }, @Meta() meta: RequestMeta) {
    await this.contacts.reassign(object, auth, id, b.userId, meta, b.confirmDifferent);
    return this.contacts.view(object, auth, id);
  }

  @Put(':object/:id/shares')
  async shares(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(sharesSchema)) b: z.infer<typeof sharesSchema>, @Meta() meta: RequestMeta) {
    await this.contacts.setShares(object, auth, id, b.shares, meta);
    return this.contacts.view(object, auth, id);
  }

  /** An agent asks to work on a colleague's lead as a collaborator (when the settings allow it). */
  @Post(':object/:id/join')
  @HttpCode(200)
  async join(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(z.object({ message: z.string().max(500).optional() }).optional())) b: { message?: string } | undefined, @Meta() meta: RequestMeta) {
    const result = await this.contacts.joinAsCollaborator(object, auth, id, meta, b?.message ?? '');
    return { ...result, record: await this.contacts.view(object, auth, id) };
  }

  /** The client's agent or a manager answers a colleague's request to collaborate. */
  @Post(':object/:id/collaboration-requests/:requestId/decide')
  @HttpCode(200)
  async decide(
    @Obj() object: ContactObject,
    @Auth() auth: AuthState,
    @Id() id: string,
    @Id('requestId') requestId: string,
    @Body(new ZodPipe(z.object({ approve: z.boolean(), access: z.enum(['view', 'edit']).default('edit') }))) b: { approve: boolean; access: 'view' | 'edit' },
    @Meta() meta: RequestMeta,
  ) {
    await this.contacts.decideCollaboration(object, auth, id, requestId, b.approve, b.access, meta);
    return this.contacts.view(object, auth, id);
  }

  @Post(':object/:id/review')
  @HttpCode(200)
  async review(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(z.object({ keepUserId: userId.nullable() }))) b: { keepUserId: string | null }, @Meta() meta: RequestMeta) {
    await this.contacts.resolveReview(object, auth, id, b.keepUserId, meta);
    return this.contacts.view(object, auth, id);
  }

  /** Keeps :id and folds :sourceId into it. */
  @Post(':object/:id/merge')
  @HttpCode(200)
  async merge(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(z.object({ sourceId: z.string().uuid() }))) b: { sourceId: string }, @Meta() meta: RequestMeta) {
    await this.contacts.merge(object, auth, id, b.sourceId, meta);
    return this.contacts.view(object, auth, id);
  }

  @Get(':object/:id/compare/:otherId')
  async compare(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Id('otherId') otherId: string) {
    const [a, b] = await Promise.all([this.contacts.get(object, auth, id), this.contacts.get(object, auth, otherId)]);
    return { a, b };
  }

  @Get(':object/:id/timeline')
  timeline(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Query('type') type?: string) {
    return this.contacts.timeline(object, auth, id, type);
  }

  @Post(':object/:id/timeline')
  log(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(activitySchema)) b: z.infer<typeof activitySchema>, @Meta() meta: RequestMeta) {
    return this.contacts.logActivity(object, auth, id, b, meta);
  }

  @Delete(':object/:id/timeline/:activityId')
  @HttpCode(204)
  async unlog(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Id('activityId') activityId: string, @Meta() meta: RequestMeta) {
    await this.contacts.deleteActivity(object, auth, id, activityId, meta);
  }

  @Post(':object/:id/contacted')
  @HttpCode(200)
  async contacted(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    await this.contacts.markContacted(object, auth, id, meta);
    return this.contacts.view(object, auth, id);
  }

  @Get(':object/:id/consents')
  consents(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string) {
    return this.contacts.consents(object, auth, id);
  }

  @Post(':object/:id/consents')
  addConsent(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(consentSchema)) b: z.infer<typeof consentSchema>, @Meta() meta: RequestMeta) {
    return this.contacts.addConsent(object, auth, id, b, meta);
  }

  @Get(':object/:id/history')
  history(@Obj() object: ContactObject, @Auth() auth: AuthState, @Id() id: string) {
    return this.contacts.auditTrail(object, auth, id);
  }

  // ---------- buyers only ----------

  @Put('buyers/:id/advisor')
  async advisor(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(z.object({ userId: userId.nullable() }))) b: { userId: string | null }, @Meta() meta: RequestMeta) {
    await this.contacts.setAdvisor(auth, id, b.userId, meta);
    return this.contacts.view('buyer', auth, id);
  }

  @Get('buyers/:id/portal-links')
  portalLinks(@Auth() auth: AuthState, @Id() id: string) {
    return this.links.portalLinks(auth, id);
  }

  @Post('buyers/:id/portal-links')
  addPortalLink(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(portalSchema.required({ url: true }))) b: z.infer<typeof portalSchema>, @Meta() meta: RequestMeta) {
    return this.links.addPortalLink(auth, id, b, meta);
  }

  @Patch('buyers/:id/portal-links/:linkId')
  updatePortalLink(@Auth() auth: AuthState, @Id() id: string, @Id('linkId') linkId: string, @Body(new ZodPipe(portalSchema)) b: z.infer<typeof portalSchema>, @Meta() meta: RequestMeta) {
    return this.links.updatePortalLink(auth, id, linkId, b, meta);
  }

  @Delete('buyers/:id/portal-links/:linkId')
  @HttpCode(204)
  async deletePortalLink(@Auth() auth: AuthState, @Id() id: string, @Id('linkId') linkId: string, @Meta() meta: RequestMeta) {
    await this.links.deletePortalLink(auth, id, linkId, meta);
  }

  @Post('buyers/:id/collections')
  addCollection(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(collectionSchema)) b: z.infer<typeof collectionSchema>, @Meta() meta: RequestMeta) {
    return this.links.addCollection(auth, id, b.name, b.linkIds, meta);
  }

  @Patch('buyers/:id/collections/:collectionId')
  renameCollection(@Auth() auth: AuthState, @Id() id: string, @Id('collectionId') cid: string, @Body(new ZodPipe(collectionSchema.pick({ name: true }))) b: { name: string }) {
    return this.links.renameCollection(auth, id, cid, b.name);
  }

  @Delete('buyers/:id/collections/:collectionId')
  @HttpCode(204)
  async deleteCollection(@Auth() auth: AuthState, @Id() id: string, @Id('collectionId') cid: string, @Meta() meta: RequestMeta) {
    await this.links.deleteCollection(auth, id, cid, meta);
  }

  /** Builds the message to send the client; the agent sends it from their own WhatsApp or mail. */
  @Post('buyers/:id/portal-links/send')
  @HttpCode(200)
  sendLinks(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(sendSchema)) b: z.infer<typeof sendSchema>, @Meta() meta: RequestMeta) {
    return this.links.sendLinks(auth, id, b, meta);
  }

  // ---------- owners only ----------

  @Get('owners/:id/properties')
  ownerProperties(@Auth() auth: AuthState, @Id() id: string) {
    return this.links.ownerProperties(auth, id);
  }

  @Post('owners/:id/properties')
  linkProperty(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(linkSchema)) b: z.infer<typeof linkSchema>, @Meta() meta: RequestMeta) {
    return this.links.linkProperty(auth, id, b, meta);
  }

  @Patch('owners/:id/properties/:linkId')
  updateLink(@Auth() auth: AuthState, @Id() id: string, @Id('linkId') linkId: string, @Body(new ZodPipe(linkPatch)) b: z.infer<typeof linkPatch>, @Meta() meta: RequestMeta) {
    return this.links.updateLink(auth, id, linkId, b, meta);
  }

  @Delete('owners/:id/properties/:linkId')
  @HttpCode(204)
  async unlink(@Auth() auth: AuthState, @Id() id: string, @Id('linkId') linkId: string, @Meta() meta: RequestMeta) {
    await this.links.unlinkProperty(auth, id, linkId, meta);
  }
}

/** The owners of a property, shown on the property page. */
@Controller('properties')
export class PropertyOwnersController {
  constructor(private readonly links: LinksService) {}

  @Get(':id/owners')
  owners(@Auth() auth: AuthState, @Id() id: string) {
    return this.links.propertyOwners(auth, id);
  }
}
