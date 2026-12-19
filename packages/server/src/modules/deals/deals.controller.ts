import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ARRAS_TYPES, COMMISSION_STATUSES, DEPOSIT_OUTCOMES, FEE_TYPES, MORTGAGE_STATUSES, OFFER_PARTIES, SPLIT_ROLES } from '@realvilla/shared';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { DealsService } from './deals.service';

const Id = (name = 'id') => Param(name, ParseUUIDPipe);
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const when = z.union([z.string().datetime({ offset: true }), day]);
const money = z.number().min(0).max(1_000_000_000);
const percent = z.number().min(0).max(100);
const opt = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional();

const dealFields = {
  title: z.string().trim().min(1).max(200).optional(),
  stage: z.string().max(60).optional(),
  stageReason: opt(z.string().max(60)),
  stageNote: opt(z.string().max(2000)),
  responsibleUserId: opt(uuid),
  sellingAgentId: opt(uuid),
  financingBank: opt(z.string().max(120)),
  mortgageStatus: opt(z.enum(MORTGAGE_STATUSES)),
  appraisalDate: opt(day),
  appraisalValue: opt(money),
  financingDeadline: opt(day),
  notaryName: opt(z.string().max(200)),
  notaryAt: opt(when),
  offerAmount: opt(money),
  offerExpiresAt: opt(when),
  agreedPrice: opt(money),
  conditions: z.string().max(5000).optional(),
  reservationDeposit: opt(money),
  reservationDate: opt(day),
  reservationRefundTerms: z.string().max(5000).optional(),
  depositReceivedAt: opt(when),
  arrasType: opt(z.enum(ARRAS_TYPES)),
  arrasDeposit: opt(money),
  arrasSignedAt: opt(day),
  completionDeadline: opt(day),
  deedDate: opt(day),
  finalPrice: opt(money),
  depositOutcome: opt(z.enum(DEPOSIT_OUTCOMES)),
  sellerFeeType: opt(z.enum(FEE_TYPES)),
  sellerFeeValue: opt(money),
  buyerFeeType: opt(z.enum(FEE_TYPES)),
  buyerFeeValue: opt(money),
  vatPercent: opt(z.number().min(0).max(30)),
  externalAgencyName: opt(z.string().max(200)),
  externalAgencyPercent: opt(percent),
  splits: z.array(z.object({ role: z.enum(SPLIT_ROLES), userId: uuid.nullable(), percent })).max(10).optional(),
  commissionStatus: z.enum(COMMISSION_STATUSES).optional(),
  invoicedAt: opt(day),
  receivedAt: opt(day),
  custom: z.record(z.string().max(80), z.unknown()).optional(),
};
const dealPatch = z.object(dealFields).strict();
const dealCreate = z.object({ ...dealFields, buyerId: uuid, propertyId: uuid, ownerId: opt(uuid), offerAmount: money.positive() }).strict();
const offerSchema = z.object({ party: z.enum(OFFER_PARTIES), amount: money.positive(), conditions: z.string().max(5000).optional(), expiresAt: opt(when) });
const answerSchema = z.object({ answer: z.enum(['accepted', 'rejected']) });

const bool = (v?: string) => (v === 'true' || v === '1' ? true : v === 'false' || v === '0' ? false : undefined);
const id = (v?: string) => (v && uuid.safeParse(v).success ? v : undefined);

@Controller('deals')
export class DealsController {
  constructor(private readonly deals: DealsService) {}

  @Get()
  list(@Auth() auth: AuthState, @Query() q: Record<string, string | undefined>) {
    return this.deals.list(auth, {
      q: q.q?.slice(0, 200),
      stage: q.stage ? q.stage.split(',').filter(Boolean).slice(0, 20) : undefined,
      buyerId: id(q.buyerId),
      ownerId: id(q.ownerId),
      propertyId: id(q.propertyId),
      responsibleUserId: q.responsibleUserId === 'me' ? auth.user.id : id(q.responsibleUserId),
      open: bool(q.open),
    });
  }

  @Get('commissions')
  commissions(@Auth() auth: AuthState, @Query() q: Record<string, string | undefined>) {
    return this.deals.commissions(auth, { from: q.from && day.safeParse(q.from).success ? q.from : undefined, to: q.to && day.safeParse(q.to).success ? q.to : undefined });
  }

  @Get('stages')
  stages() {
    return this.deals.stages();
  }

  @Get(':id')
  get(@Auth() auth: AuthState, @Id() id: string) {
    return this.deals.get(auth, id);
  }

  @Post(':id/collaborators')
  collaborators(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(z.object({ ids: z.array(uuid).max(30) }))) body: { ids: string[] }, @Meta() meta: RequestMeta) {
    return this.deals.setCollaborators(auth, id, body.ids, meta);
  }

  @Get(':id/activity')
  activity(@Auth() auth: AuthState, @Id() id: string) {
    return this.deals.timeline(auth, id);
  }

  @Post()
  create(@Auth() auth: AuthState, @Body(new ZodPipe(dealCreate)) body: z.infer<typeof dealCreate>, @Meta() meta: RequestMeta) {
    return this.deals.create(auth, body, meta);
  }

  @Patch(':id')
  update(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(dealPatch)) body: z.infer<typeof dealPatch>, @Meta() meta: RequestMeta) {
    return this.deals.update(auth, id, body, meta);
  }

  @Post(':id/offers')
  addOffer(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(offerSchema)) body: z.infer<typeof offerSchema>, @Meta() meta: RequestMeta) {
    return this.deals.addOffer(auth, id, body, meta);
  }

  @Post(':id/offers/:offerId/answer')
  answer(@Auth() auth: AuthState, @Id() id: string, @Id('offerId') offerId: string, @Body(new ZodPipe(answerSchema)) body: z.infer<typeof answerSchema>, @Meta() meta: RequestMeta) {
    return this.deals.answerOffer(auth, id, offerId, body.answer, meta);
  }

  @Post(':id/deposit-received')
  deposit(@Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    return this.deals.depositReceived(auth, id, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    await this.deals.remove(auth, id, meta);
  }
}
