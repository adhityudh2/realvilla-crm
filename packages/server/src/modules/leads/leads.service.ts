import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown, UnauthorizedException } from '@nestjs/common';
import { orderByExpression, parseSort } from '../../common/sort';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  AgencySettings,
  ContactObject,
  SUPER_ADMIN_ROLE_KEY,
  WEBSITE_FORM_TARGET,
  WebsiteForm,
  addWorkingHours,
  canDo,
  canDoAny,
  displayName,
  fieldGroupAccess,
  municipalityKey,
  normalizeEmail,
  normalizePhone,
  splitName,
  formatEur,
} from '@realvilla/shared';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Brackets, DataSource, EntityManager, In, IsNull } from 'typeorm';
import type { AuthState } from '../../common/request-context';
import { env } from '../../config/env';
import {
  Buyer,
  ConsentRecord,
  Deal,
  FieldGroup,
  MediaFile,
  OptionListItem,
  Owner,
  PipelineStage,
  Property,
  Role,
  User,
  WebsiteEvent,
  WebsiteSubmission,
} from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactRecord, ContactsService } from '../contacts/contacts.service';
import { DealsService } from '../deals/deals.service';
import { DocumentsService } from '../documents/documents.service';
import { MediaService } from '../media/media.controller';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** What the website sends for each form. Checked in the controller. */
export interface LeadPayload {
  id: string;
  form: WebsiteForm;
  submittedAt?: string;
  locale?: 'en' | 'es';
  pageUrl?: string;
  name: string;
  email?: string;
  phone?: string;
  message?: string;
  propertyCode?: string;
  municipality?: string;
  propertyType?: string;
  propertyCategoryId?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  consent?: { privacy?: boolean; contact?: boolean; marketing?: boolean; wording?: { privacy?: string; contact?: string; marketing?: string } };
  offer?: {
    amount: number;
    conditions?: string;
    depositAmount?: number;
    idNumber?: string;
    address?: string;
    preferredLanguage?: string;
    reference?: string;
    validUntil?: string;
  };
  files?: { field: 'receipt' | 'offerPdf'; sha256: string; fileName: string }[];
}

export interface LeadFile {
  field: string;
  originalname: string;
  buffer: Buffer;
}

const ROTATION_KEY = 'leads.rotation';
const STRIPPED = ['idNumber'];

@Injectable()
export class LeadsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Leads');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly contacts: ContactsService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    private readonly deals: DealsService,
    private readonly documents: DocumentsService,
  ) {}

  onApplicationBootstrap() {
    if (env.NODE_ENV === 'test' || !env.BACKGROUND_JOBS) return;
    this.timer = setInterval(() => void this.runChecks().catch((e) => this.log.warn(`Checks failed: ${(e as Error).message}`)), 5 * 60_000);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- signature ----------

  /** Same scheme as Sanity's webhooks: t=<ms>,v1=<base64url HMAC-SHA256 of "t.body">, at most 5 minutes old. */
  verify(body: string, header: string | undefined) {
    if (!env.LEADS_WEBHOOK_SECRET) throw new UnauthorizedException({ code: 'LEADS_CLOSED', message: 'The leads address is not set up.' });
    const parts = Object.fromEntries((header ?? '').split(',').map((p) => p.trim().split('=') as [string, string]));
    const t = Number(parts.t);
    const fresh = t && Math.abs(Date.now() - t) <= 5 * 60_000;
    const expected = Buffer.from(createHmac('sha256', env.LEADS_WEBHOOK_SECRET).update(`${parts.t}.${body}`).digest('base64url'));
    const given = Buffer.from(parts.v1 ?? '');
    if (!fresh || expected.length !== given.length || !timingSafeEqual(expected, given)) {
      throw new UnauthorizedException({ code: 'BAD_SIGNATURE', message: 'Signature check failed.' });
    }
  }

  // ---------- intake ----------

  /**
   * Turns a website form into a lead. A resend of the same submission returns the first result.
   * Every new lead goes through the duplicate check and the assignment rule; consent is stored with it.
   */
  async intake(payload: LeadPayload, files: LeadFile[]) {
    const subs = this.db.getRepository(WebsiteSubmission);
    const existing = await subs.findOne({ where: { externalId: payload.id } });
    if (existing) return this.summary(existing);

    // Files must be the ones the signed data describes.
    for (const f of files) {
      const declared = payload.files?.find((d) => d.field === f.field);
      const sha = createHash('sha256').update(f.buffer).digest('hex');
      if (!declared || declared.sha256 !== sha) throw new BadRequestException({ code: 'BAD_FILE', message: `File ${f.field} does not match the signed data.` });
    }

    const stored = { ...payload, offer: payload.offer ? { ...payload.offer } : undefined };
    const sub = await subs.save(
      subs.create({ externalId: payload.id, form: payload.form, receivedAt: new Date(), status: 'created', payload: stored, objectKey: WEBSITE_FORM_TARGET[payload.form].object }),
    );
    try {
      const saved: WebsiteSubmission['files'] = [];
      for (const f of files) {
        const m = await this.media.saveDocument(f.buffer, f.originalname || payload.files?.find((d) => d.field === f.field)?.fileName || f.field, null);
        saved.push({ fileId: m.id, kind: f.field, fileName: m.fileName });
      }
      sub.files = saved;
      await this.process(sub, payload);
    } catch (e) {
      sub.status = 'error';
      sub.error = (e as Error).message.slice(0, 1000);
      await subs.save(sub);
      this.log.error(`Lead ${sub.id} could not be processed: ${sub.error}`);
      // Nobody may miss it: managers see it in the leads inbox and get a notice.
      await this.notifications.notify(await this.notifications.managers(), {
        type: 'lead_error',
        title: { en: `A website form (${FORM_LABEL[payload.form].en}) could not become a lead`, es: `Un formulario web (${FORM_LABEL[payload.form].es}) no se pudo convertir en lead` },
        body: `${payload.name}: ${sub.error}`,
      });
    }
    return this.summary(sub);
  }

  /**
   * Someone the CRM does not know wrote on WhatsApp: they become a new buyer lead, given out by the assignment
   * rule like a website lead, and the agent (or the managers) hear about it.
   */
  async whatsappLead(number: string, profileName: string | null): Promise<{ objectKey: 'buyer'; id: string; responsibleUserId: string | null }> {
    const agency = await this.settings.getAgency();
    const phone = `+${number}`;
    const record = await this.db.transaction(async (tx) => {
      const first = await tx
        .getRepository(PipelineStage)
        .createQueryBuilder('s')
        .innerJoin('s.pipeline', 'p')
        .where('p.objectKey = :o AND s.isActive = true', { o: 'buyer' })
        .orderBy('s.position')
        .getOne();
      const responsibleUserId = await this.assign(tx, agency, { property: null, municipality: null });
      const { firstName, lastName } = splitName((profileName ?? '').trim());
      const r = await this.contacts.insert(
        'buyer',
        {
          stage: first?.key ?? 'new_lead',
          firstName: firstName || phone,
          lastName,
          phone,
          whatsapp: phone,
          leadSource: 'whatsapp',
          notes: '',
          responsibleUserId,
          firstContactAt: new Date().toISOString().slice(0, 10),
        } as any,
        null,
        tx,
      );
      await this.contacts.addActivity(tx, 'buyer', r.id, 'created', null, '', { leadSource: 'whatsapp' });
      return r;
    });
    const who = record.responsibleUserId ? [record.responsibleUserId] : await this.notifications.managers();
    await this.notifications.notify(who, {
      type: 'new_lead',
      title: { en: `New lead: ${displayName(record)} (WhatsApp)`, es: `Nuevo lead: ${displayName(record)} (WhatsApp)` },
      objectKey: 'buyer',
      recordId: record.id,
    });
    return { objectKey: 'buyer', id: record.id, responsibleUserId: record.responsibleUserId };
  }

  private summary(s: WebsiteSubmission) {
    return { submissionId: s.id, status: s.status, objectKey: s.objectKey, recordId: s.recordId };
  }

  private async process(sub: WebsiteSubmission, p: LeadPayload) {
    const target = WEBSITE_FORM_TARGET[p.form];
    const object = target.object;
    const agency = await this.settings.getAgency();
    const property = p.propertyCode ? await this.db.getRepository(Property).findOne({ where: { reference: p.propertyCode.trim().toUpperCase() } }) : null;
    sub.propertyId = property?.id ?? null;

    const { firstName, lastName } = splitName(p.name || '');
    const email = normalizeEmail(p.email) ? p.email!.trim() : null;
    const phone = normalizePhone(p.phone) ? p.phone!.trim() : null;
    const language = p.offer?.preferredLanguage || p.locale || null;
    const at = p.submittedAt ? new Date(p.submittedAt) : sub.receivedAt;
    const municipality = p.municipality ? await this.listKey('municipalities', municipalityKey(p.municipality), p.municipality) : null;
    const propertyType = await this.propertyTypeKey(p.propertyCategoryId, p.propertyType);

    const result = await this.db.transaction(async (tx) => {
      // Same person already in the CRM (as this kind of record)? Add the enquiry to them.
      const matches = await this.contacts.findDuplicates(null, { phone, email }, undefined, tx);
      const match = matches.find((m) => m.objectKey === object);
      let record: ContactRecord;
      let created = false;
      if (match) {
        record = await this.contacts.findOrFail(object, match.id, tx);
        let changed = false;
        if (!record.email && email) ((record.email = email), (changed = true));
        if (!record.phone && phone) ((record.phone = phone), (changed = true));
        if (!record.preferredLanguage && language) ((record.preferredLanguage = language), (changed = true));
        // A lost or paused client who writes again comes back as a new lead.
        const stages = await tx.getRepository(PipelineStage).createQueryBuilder('s').innerJoin('s.pipeline', 'p').where('p.objectKey = :o', { o: object }).orderBy('s.position').getMany();
        const current = stages.find((s) => s.key === record.stage);
        const first = stages.find((s) => s.isActive) ?? stages[0];
        if (current && (current.kind === 'lost' || current.kind === 'paused') && first) {
          await this.contacts.addActivity(tx, object, record.id, 'stage_changed', null, 'Wrote again through the website', { from: record.stage, to: first.key });
          record.stage = first.key;
          record.stageChangedAt = new Date();
          record.stageReason = null;
          record.contactedAt = null;
          record.escalatedAt = null;
          changed = true;
        }
        if (object === 'buyer' && p.form === 'mortgage' && !(record as Buyer).needsFinancialAssessment) {
          (record as Buyer).needsFinancialAssessment = true;
          changed = true;
        }
        if (object === 'owner' && p.form === 'valuation') {
          const o = record as Owner;
          o.valuationAddress = p.address ?? o.valuationAddress;
          o.valuationMunicipality = municipality ?? o.valuationMunicipality;
          o.valuationPropertyType = propertyType ?? o.valuationPropertyType;
          o.valuationLatitude = p.latitude ?? o.valuationLatitude;
          o.valuationLongitude = p.longitude ?? o.valuationLongitude;
          changed = true;
        }
        if (changed) {
          record.phoneNormalized = normalizePhone(record.phone);
          record.emailNormalized = normalizeEmail(record.email);
          await this.contacts.repo(object, tx).save(record);
        }
        sub.status = 'matched';
      } else {
        const first = await tx
          .getRepository(PipelineStage)
          .createQueryBuilder('s')
          .innerJoin('s.pipeline', 'p')
          .where('p.objectKey = :o AND s.isActive = true', { o: object })
          .orderBy('s.position')
          .getOne();
        const responsibleUserId = await this.assign(tx, agency, { property, municipality: municipality ?? property?.municipality ?? null });
        const data: Record<string, unknown> = {
          stage: first?.key ?? 'new_lead',
          firstName: firstName || (email ?? phone ?? 'Website lead'),
          lastName,
          email,
          phone,
          whatsapp: null,
          preferredLanguage: language,
          leadSource: target.leadSource,
          notes: p.message?.trim() ?? '',
          responsibleUserId,
        };
        if (object === 'buyer') {
          data.firstContactAt = at.toISOString().slice(0, 10);
          data.needsFinancialAssessment = p.form === 'mortgage';
          data.needsFinancing = p.form === 'mortgage' ? true : null;
          if (property) data.searchCriteria = null;
        } else {
          Object.assign(data, {
            valuationAddress: p.address ?? null,
            valuationMunicipality: municipality,
            valuationPropertyType: propertyType,
            valuationLatitude: p.latitude ?? null,
            valuationLongitude: p.longitude ?? null,
          });
        }
        if (p.offer?.address && object === 'buyer') data.address = p.offer.address;
        record = await this.contacts.insert(object, data as any, null, tx);
        created = true;
        sub.status = 'created';
        await this.contacts.addActivity(tx, object, record.id, 'created', null, '', { leadSource: target.leadSource, submissionId: sub.id });
      }

      await this.contacts.addActivity(tx, object, record.id, 'website_form', null, this.describe(p, property), {
        form: p.form,
        submissionId: sub.id,
        propertyId: property?.id ?? null,
        propertyCode: property?.reference ?? p.propertyCode ?? null,
        pageUrl: p.pageUrl ?? null,
        offerAmount: p.offer?.amount ?? null,
      }, at);
      if (property) {
        await this.contacts.addActivity(tx, 'property', property.id, 'website_form', null, `${displayName(record)}: ${p.form.replace('_', ' ')}`, { submissionId: sub.id, objectKey: object, recordId: record.id });
      }
      await this.storeConsent(tx, object, record, sub, p, at);
      // "Make an offer" on a listing starts a deal, with the form's files filed on it.
      let deal: { deal: Deal; moved: string[] } | null = null;
      if (p.offer && property && object === 'buyer' && Number(p.offer.amount) > 0) {
        const validUntil = p.offer.validUntil ? new Date(p.offer.validUntil) : null;
        deal = await this.deals.insert(
          tx,
          {
            buyerId: record.id,
            propertyId: property.id,
            offerAmount: Number(p.offer.amount),
            offerExpiresAt: validUntil && !Number.isNaN(validUntil.getTime()) ? validUntil : null,
            conditions: p.offer.conditions?.trim() ?? '',
            source: 'website',
            submissionId: sub.id,
          },
          null,
        );
        if (p.offer.depositAmount && Number(p.offer.depositAmount) > 0) {
          await tx.getRepository(Deal).update({ id: deal.deal.id }, { reservationDeposit: Number(p.offer.depositAmount) });
          deal.deal.reservationDeposit = Number(p.offer.depositAmount);
        }
        for (const f of sub.files ?? []) {
          const file = await tx.getRepository(MediaFile).findOne({ where: { id: f.fileId } });
          if (!file) continue;
          const offerPdf = f.kind === 'offerPdf';
          await this.documents.insert(
            tx,
            'deal',
            deal.deal.id,
            { category: offerPdf ? 'offer_document' : 'deposit_receipt', title: offerPdf ? `Offer ${property.reference}` : `Deposit receipt ${property.reference}` },
            file,
            null,
          );
        }
      }
      sub.recordId = record.id;
      sub.assignedUserId = record.responsibleUserId;
      await tx.getRepository(WebsiteSubmission).save(sub);
      return { record, created, deal };
    });

    const { record, created } = result;
    if (result.deal) await this.deals.afterChange(null, result.deal.deal, result.deal.moved);
    const who = record.responsibleUserId ? [record.responsibleUserId] : await this.notifications.managers();
    const extra = property && property.responsibleUserId && property.responsibleUserId !== record.responsibleUserId ? [property.responsibleUserId] : [];
    const label = FORM_LABEL[p.form];
    const ref = property ? ` ${property.reference}` : '';
    await this.notifications.notify([...who, ...extra], {
      type: created ? 'new_lead' : 'lead_returned',
      title: {
        en: `${created ? 'New lead' : 'Known contact wrote again'}: ${displayName(record)} (${label.en}${ref})`,
        es: `${created ? 'Nuevo lead' : 'Un contacto conocido ha vuelto a escribir'}: ${displayName(record)} (${label.es}${ref})`,
      },
      body: p.offer ? { en: `Offer of ${formatEur(p.offer.amount, 'en')}`, es: `Oferta de ${formatEur(p.offer.amount)}` } : (p.message ?? '').slice(0, 200),
      objectKey: object,
      recordId: record.id,
    });
    await this.audit.log({ userId: null, action: 'lead.received', objectKey: object, recordId: record.id, summary: `${label.en}${ref}`, after: { submissionId: sub.id, created } });
  }

  private describe(p: LeadPayload, property: Property | null) {
    // The agency works in Spanish, so the timeline entry is written in Spanish.
    const parts = [FORM_LABEL[p.form].es];
    if (property) parts.push(property.reference);
    else if (p.propertyCode) parts.push(p.propertyCode);
    if (p.offer) parts.push(`oferta ${formatEur(p.offer.amount)}${p.offer.depositAmount ? `, señal ${formatEur(p.offer.depositAmount)}` : ''}`);
    if (p.address) parts.push(p.address);
    const head = parts.join(' · ');
    const body = [p.message, p.offer?.conditions].filter((x) => x?.trim()).join('\n\n');
    return body ? `${head}\n\n${body}` : head;
  }

  private async storeConsent(tx: EntityManager, object: ContactObject, r: ContactRecord, sub: WebsiteSubmission, p: LeadPayload, at: Date) {
    const c = p.consent ?? {};
    const rows: Partial<ConsentRecord>[] = [];
    if (c.privacy !== undefined) rows.push({ kind: 'privacy', granted: c.privacy, wording: c.wording?.privacy ?? '' });
    if (c.contact !== undefined) rows.push({ kind: 'contact', granted: c.contact, wording: c.wording?.contact ?? '' });
    if (c.marketing !== undefined) rows.push({ kind: 'marketing', granted: c.marketing, wording: c.wording?.marketing ?? '' });
    if (!rows.length) return;
    await tx.getRepository(ConsentRecord).insert(rows.map((x) => ({ ...x, objectKey: object, recordId: r.id, channel: 'website_form', submissionId: sub.id, recordedById: null, at })) as any);
    const set: Record<string, unknown> = {};
    if (c.privacy) Object.assign(set, { privacyAcceptedAt: at, privacyChannel: 'website_form' });
    if (c.marketing !== undefined) set.marketingConsent = c.marketing;
    if (Object.keys(set).length) await this.contacts.repo(object, tx).update({ id: r.id }, set as any);
    await this.contacts.addActivity(tx, object, r.id, 'consent', null, '', { kinds: rows.map((x) => x.kind), channel: 'website_form' });
  }

  private async listKey(list: string, key: string, label: string): Promise<string | null> {
    const items = await this.db
      .getRepository(OptionListItem)
      .createQueryBuilder('i')
      .innerJoin('i.list', 'l')
      .where('l.key = :list', { list })
      .getMany();
    const byKey = items.find((i) => i.key === key);
    if (byKey) return byKey.key;
    const l = label.trim().toLowerCase();
    return items.find((i) => i.labelEn.toLowerCase() === l || i.labelEs.toLowerCase() === l)?.key ?? null;
  }

  private async propertyTypeKey(categoryId?: string, label?: string): Promise<string | null> {
    if (categoryId) {
      const hit = await this.db
        .getRepository(OptionListItem)
        .createQueryBuilder('i')
        .innerJoin('i.list', 'l')
        .where(`l.key = 'property_types' AND i.external_ref = :ref`, { ref: categoryId })
        .getOne();
      if (hit) return hit.key;
    }
    return label ? this.listKey('property_types', municipalityKey(label), label) : null;
  }

  // ---------- assignment ----------

  /**
   * The assignment rule from the settings:
   *  by_property_agent - an enquiry about a property goes to its agent, the rest rotate
   *  by_municipality   - the agent set for the municipality, then the property's agent, then the rotation
   *  round_robin       - always the rotation
   *  manual            - the fallback user, or nobody (a manager assigns it)
   */
  async assign(tx: EntityManager, agency: AgencySettings, ctx: { property: Property | null; municipality: string | null }): Promise<string | null> {
    const active = async (id: string | null | undefined) => {
      if (!id) return null;
      const u = await tx.getRepository(User).findOne({ where: { id } });
      return u && u.status === 'active' ? u.id : null;
    };
    if (agency.leadAssignment === 'manual') return active(agency.leadFallbackUserId);
    if (agency.leadAssignment === 'by_municipality' && ctx.municipality) {
      const id = await active(agency.leadMunicipalityAgents?.[ctx.municipality]);
      if (id) return id;
    }
    if (agency.leadAssignment === 'by_property_agent' || agency.leadAssignment === 'by_municipality') {
      const id = await active(ctx.property?.responsibleUserId);
      if (id) return id;
    }
    return (await this.nextInRotation(tx, agency)) ?? (await active(agency.leadFallbackUserId));
  }

  private async nextInRotation(tx: EntityManager, agency: AgencySettings): Promise<string | null> {
    const roles = agency.leadRotationRoleKeys?.length ? agency.leadRotationRoleKeys : ['agent'];
    const users = await tx
      .getRepository(User)
      .createQueryBuilder('u')
      .innerJoin(Role, 'r', 'r.id = u.role_id')
      .where('r.key IN (:...roles)', { roles })
      .andWhere(`u.status = 'active'`)
      .orderBy('u.created_at', 'ASC')
      .addOrderBy('u.id', 'ASC')
      .getMany();
    if (!users.length) return null;
    // Lock the pointer so two leads at the same moment do not go to the same agent.
    await tx.query(`INSERT INTO app_setting (key, value, updated_at) VALUES ($1, '{}'::jsonb, now()) ON CONFLICT (key) DO NOTHING`, [ROTATION_KEY]);
    const [row] = await tx.query(`SELECT value FROM app_setting WHERE key = $1 FOR UPDATE`, [ROTATION_KEY]);
    const last = row?.value?.lastUserId as string | undefined;
    const idx = users.findIndex((u) => u.id === last);
    const next = users[(idx + 1) % users.length];
    await tx.query(`UPDATE app_setting SET value = $2::jsonb, updated_at = now() WHERE key = $1`, [ROTATION_KEY, JSON.stringify({ lastUserId: next.id })]);
    return next.id;
  }

  // ---------- background checks ----------

  /** Uncontacted-lead escalation and agreement expiry reminders. Safe to run as often as wanted. */
  async runChecks(now = new Date()) {
    const agency = await this.settings.getAgency();
    const escalated = agency.automations.leadUncontacted.enabled ? await this.escalate(agency, now) : 0;
    const reminders = agency.automations.exclusivityExpiry.enabled ? await this.exclusivityReminders(agency, now) : 0;
    return { escalated, reminders };
  }

  private async escalate(agency: AgencySettings, now: Date) {
    let count = 0;
    for (const object of ['buyer', 'owner'] as ContactObject[]) {
      const first = await this.contacts.firstStage(object);
      if (!first) continue;
      const candidates = await this.contacts
        .repo(object)
        .createQueryBuilder('c')
        .where('c.stage = :s', { s: first.key })
        .andWhere('c.contacted_at IS NULL AND c.escalated_at IS NULL')
        .andWhere(`c.created_at > :since`, { since: new Date(now.getTime() - 30 * 86_400_000) })
        .andWhere(`c.created_at < :latest`, { latest: new Date(now.getTime() - agency.uncontactedLeadHours * 3_600_000) })
        .getMany();
      for (const r of candidates) {
        const due = addWorkingHours(r.createdAt, agency.uncontactedLeadHours, agency.workingHours, agency.timeZone);
        if (due > now) continue;
        const roles = agency.leadEscalateTo === 'managers' ? ['manager'] : agency.leadEscalateTo === 'super_admins' ? [SUPER_ADMIN_ROLE_KEY] : ['manager', SUPER_ADMIN_ROLE_KEY];
        const to = [...(await this.notifications.usersWithRoles(roles)), r.responsibleUserId];
        await this.notifications.notify(to, {
          type: 'lead_uncontacted',
          title: { en: `Not contacted yet: ${displayName(r)}`, es: `Sin contactar todavía: ${displayName(r)}` },
          body: {
            en: `This lead has waited more than ${agency.uncontactedLeadHours} working hours.`,
            es: `Este lead lleva más de ${agency.uncontactedLeadHours} horas laborables esperando.`,
          },
          objectKey: object,
          recordId: r.id,
          dedupeKey: `uncontacted:${r.id}`,
        });
        await this.contacts.repo(object).update({ id: r.id }, { escalatedAt: now } as any);
        await this.contacts.addActivity(this.db.manager, object, r.id, 'escalated', null, '', { hours: agency.uncontactedLeadHours });
        count++;
      }
    }
    return count;
  }

  /** Alerts at 30, 14 and 3 days (as set) before an owner's exclusivity ends. One alert per threshold. */
  private async exclusivityReminders(agency: AgencySettings, now: Date) {
    const days = [...(agency.exclusivityReminderDays ?? [])].sort((a, b) => a - b);
    if (!days.length) return 0;
    const today = localDate(now, agency.timeZone);
    const until = new Date(Date.parse(`${today}T00:00:00Z`) + days[days.length - 1] * 86_400_000).toISOString().slice(0, 10);
    const owners = await this.db
      .getRepository(Owner)
      .createQueryBuilder('o')
      .where('o.exclusivity_expires_at >= :today AND o.exclusivity_expires_at <= :until', { today, until })
      .getMany();
    const closed = new Set(
      (await this.contacts.stages('owner')).filter((s) => s.kind === 'won' || s.kind === 'lost').map((s) => s.key),
    );
    let count = 0;
    for (const o of owners) {
      if (closed.has(o.stage) || !o.exclusivityExpiresAt) continue;
      const left = Math.round((Date.parse(`${o.exclusivityExpiresAt}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
      const threshold = days.find((d) => left <= d);
      if (threshold === undefined) continue;
      const to = o.responsibleUserId ? [o.responsibleUserId] : await this.notifications.managers();
      const sent = await this.notifications.notify(to, {
        type: 'exclusivity_expiring',
        title:
          left === 0
            ? { en: `Exclusivity ends today: ${displayName(o)}`, es: `La exclusiva termina hoy: ${displayName(o)}` }
            : { en: `Exclusivity ends in ${left} days: ${displayName(o)}`, es: `La exclusiva termina en ${left} días: ${displayName(o)}` },
        body: { en: `Agreement end date ${o.exclusivityExpiresAt}.`, es: `Fin del encargo: ${o.exclusivityExpiresAt}.` },
        objectKey: 'owner',
        recordId: o.id,
        dedupeKey: `exclusivity:${o.id}:${o.exclusivityExpiresAt}:${threshold}`,
      });
      if (sent.length) count++;
    }
    return count;
  }

  // ---------- inbox ----------

  /** The website forms received, for managers (and agents, for their own leads). */
  async submissions(auth: AuthState, q: { status?: string; form?: string; sort?: string; page?: number }) {
    const ctx = auth.access;
    const qb = this.db.getRepository(WebsiteSubmission).createQueryBuilder('s');
    const column = parseSort(q.sort, ['from', 'result', 'form', 'agent', 'received'] as const);
    if (column)
      orderByExpression(
        qb,
        {
          from: `LOWER(s.payload->>'name')`,
          result: 's.status',
          form: 's.form',
          agent: `(SELECT LOWER(u.first_name || ' ' || u.last_name) FROM "user" u WHERE u.id = s.assigned_user_id)`,
          received: 's.received_at',
        }[column.key],
        column.dir,
        's.id',
      );
    else qb.orderBy('s.received_at', 'DESC');
    const everything = ctx.role.key === SUPER_ADMIN_ROLE_KEY || ctx.role.key === 'manager' || (ctx.role.objects.buyer?.view === 'all' && ctx.role.objects.owner?.view === 'all');
    if (!everything) {
      if (!canDoAny(ctx, 'buyer', 'view') && !canDoAny(ctx, 'owner', 'view')) return { items: [], total: 0, page: 1, pageSize: 50 };
      qb.andWhere(new Brackets((w) => w.where('s.assigned_user_id = :me', { me: ctx.userId })));
    }
    if (q.status) qb.andWhere('s.status = :st', { st: q.status });
    if (q.form) qb.andWhere('s.form = :f', { f: q.form });
    const page = Math.max(q.page ?? 1, 1);
    const [rows, total] = await qb.skip((page - 1) * 50).take(50).getManyAndCount();
    const names = await this.recordNames(rows);
    const items = rows.map((s) => ({
      id: s.id,
      form: s.form,
      receivedAt: s.receivedAt,
      status: s.status,
      objectKey: s.objectKey,
      recordId: s.recordId,
      recordName: s.recordId ? names.get(s.recordId) ?? null : null,
      assignedUserId: s.assignedUserId,
      propertyId: s.propertyId,
      propertyCode: s.payload?.propertyCode ?? null,
      name: s.payload?.name ?? '',
      error: s.error,
      files: s.files.length,
    }));
    return { items, total, page, pageSize: 50 };
  }

  private async recordNames(rows: WebsiteSubmission[]) {
    const out = new Map<string, string>();
    for (const object of ['buyer', 'owner'] as ContactObject[]) {
      const ids = rows.filter((r) => r.objectKey === object && r.recordId).map((r) => r.recordId!) ;
      if (!ids.length) continue;
      const recs = await this.contacts.repo(object).find({ where: { id: In(ids) } });
      for (const r of recs) out.set(r.id, displayName(r));
    }
    return out;
  }

  /** One submission as received. The ID number is shown only to users who may see sensitive documents. */
  async submission(auth: AuthState, id: string) {
    const s = await this.db.getRepository(WebsiteSubmission).findOne({ where: { id } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Submission not found.' });
    await this.checkSubmissionAccess(auth, s);
    const payload = JSON.parse(JSON.stringify(s.payload));
    if (payload.offer && !(await this.seesSensitiveDocs(auth))) for (const k of STRIPPED) delete payload.offer[k];
    return { ...s, payload };
  }

  async submissionFile(auth: AuthState, id: string, fileId: string) {
    const s = await this.db.getRepository(WebsiteSubmission).findOne({ where: { id } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Submission not found.' });
    await this.checkSubmissionAccess(auth, s);
    if (!(await this.seesSensitiveDocs(auth))) throw new NotFoundException({ code: 'NOT_FOUND', message: 'File not found.' });
    const ref = s.files.find((f) => f.fileId === fileId);
    if (!ref) throw new NotFoundException({ code: 'NOT_FOUND', message: 'File not found.' });
    const f = await this.db.getRepository(MediaFile).findOneOrFail({ where: { id: fileId } });
    await this.audit.log({ userId: auth.user.id, action: 'document.downloaded', objectKey: s.objectKey, recordId: s.recordId, summary: f.fileName });
    return { file: f, data: await this.media.read(f) };
  }

  private async checkSubmissionAccess(auth: AuthState, s: WebsiteSubmission) {
    const ctx = auth.access;
    if (ctx.role.key === SUPER_ADMIN_ROLE_KEY || ctx.role.key === 'manager') return;
    if (s.objectKey && s.recordId) {
      const r = await this.contacts.repo(s.objectKey).findOne({ where: { id: s.recordId } });
      if (r && canDo(ctx, s.objectKey, 'view', await this.contacts.ownership(s.objectKey, r))) return;
    }
    throw new NotFoundException({ code: 'NOT_FOUND', message: 'Submission not found.' });
  }

  private async seesSensitiveDocs(auth: AuthState) {
    const g = await this.db.getRepository(FieldGroup).findOne({ where: { objectKey: 'document', key: 'sensitive' } });
    if (!g) return auth.access.role.key === SUPER_ADMIN_ROLE_KEY;
    return fieldGroupAccess(auth.access, 'document', g, { responsibleUserId: auth.access.userId }) !== 'none';
  }

  /** Re-runs a submission that failed (for example while a setting was wrong). */
  async retry(auth: AuthState, id: string) {
    const ctx = auth.access;
    if (ctx.role.key !== SUPER_ADMIN_ROLE_KEY && ctx.role.key !== 'manager') throw new NotFoundException({ code: 'NOT_FOUND', message: 'Submission not found.' });
    const s = await this.db.getRepository(WebsiteSubmission).findOne({ where: { id, status: 'error' } });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'No failed submission with that id.' });
    try {
      s.error = null;
      await this.process(s, s.payload as LeadPayload);
    } catch (e) {
      s.status = 'error';
      s.error = (e as Error).message.slice(0, 1000);
      await this.db.getRepository(WebsiteSubmission).save(s);
    }
    return this.summary(s);
  }

  // ---------- website events ----------

  async event(input: { type: string; propertyCode?: string; path?: string; locale?: string }) {
    const property = input.propertyCode ? await this.db.getRepository(Property).findOne({ where: { reference: input.propertyCode.trim().toUpperCase() } }) : null;
    await this.db.getRepository(WebsiteEvent).insert({ type: input.type, propertyId: property?.id ?? null, propertyCode: input.propertyCode ?? null, path: (input.path ?? '').slice(0, 300), locale: input.locale ?? null });
    if (property && input.type === 'whatsapp_click') {
      await this.contacts.addActivity(this.db.manager, 'property', property.id, 'whatsapp_click', null, '', { path: input.path ?? '' });
    }
  }

  async unassignedCount() {
    const [b, o] = await Promise.all([
      this.db.getRepository(Buyer).count({ where: { responsibleUserId: IsNull() } }),
      this.db.getRepository(Owner).count({ where: { responsibleUserId: IsNull() } }),
    ]);
    return b + o;
  }
}

export const FORM_LABEL: Record<WebsiteForm, { en: string; es: string }> = {
  contact: { en: 'Website contact form', es: 'Formulario de contacto' },
  property_enquiry: { en: 'Property enquiry', es: 'Consulta de inmueble' },
  valuation: { en: 'Valuation request', es: 'Solicitud de valoración' },
  mortgage: { en: 'Mortgage study', es: 'Estudio hipotecario' },
  offer: { en: 'Offer', es: 'Oferta' },
};

/** YYYY-MM-DD in the agency's time zone. */
export const localDate = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
