import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DocumentTemplateKind, DocumentTemplateView, TemplateContext, fillMergeFields, hasFlag, municipalityName } from '@realvilla/shared';
import { DataSource } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { DocumentTemplate, OwnerProperty, User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactsService } from '../contacts/contacts.service';
import { DealsService } from '../deals/deals.service';
import { PropertiesService } from '../properties/properties.service';
import { SettingsService } from '../settings/settings.service';

export interface TemplateInput {
  name: string;
  kind: DocumentTemplateKind;
  context: TemplateContext;
  locale: 'en' | 'es';
  body: string;
  isActive?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any> | null;

const money = (v: unknown, locale: string) =>
  typeof v === 'number' ? new Intl.NumberFormat(locale === 'es' ? 'es-ES' : 'en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean }).format(v) : null;
const date = (v: unknown, locale: string, timeZone = 'Europe/Madrid') => {
  if (!v) return null;
  const d = new Date(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00Z` : (v as string));
  return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(d);
};
const area = (v: unknown) => (typeof v === 'number' ? `${v} m²` : null);
const name = (r: Rec) => (r ? [r.firstName, r.lastName].filter(Boolean).join(' ') || null : null);
const str = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));

const STARTERS: TemplateInput[] = [
  {
    name: 'Hoja de encargo de venta',
    kind: 'listing_agreement',
    context: 'property',
    locale: 'es',
    body: `HOJA DE ENCARGO DE VENTA

TEXTO DE EJEMPLO. El abogado de la agencia sustituye este texto antes de usarlo con clientes.

En {{property.municipality}}, a {{today}}.

De una parte, {{owner.fullName}}, con DNI/NIE ________________ y domicilio en {{owner.address}}, en adelante la PROPIEDAD.
De otra parte, {{agency.name}}, representada por {{agent.fullName}}, en adelante la AGENCIA.

La PROPIEDAD encarga a la AGENCIA la venta del inmueble con referencia {{property.reference}}, situado en {{property.address}}, {{property.municipality}}, con referencia catastral {{property.cadastralReference}} y {{property.builtArea}} construidos, por un precio de {{property.price}}.

Firmado:

La PROPIEDAD                                   La AGENCIA`,
  },
  {
    name: 'Documento de reserva',
    kind: 'reservation',
    context: 'deal',
    locale: 'es',
    body: `DOCUMENTO DE RESERVA

TEXTO DE EJEMPLO. El abogado de la agencia sustituye este texto antes de usarlo con clientes.

En {{today}}, {{buyer.fullName}}, con DNI/NIE ________________ y domicilio en {{buyer.address}}, entrega a {{agency.name}} la cantidad de {{deal.reservationDeposit}} en concepto de reserva del inmueble {{property.reference}}, situado en {{property.address}}, por un precio acordado de {{deal.agreedPrice}}.

Firmado:

El COMPRADOR                                   La AGENCIA ({{agent.fullName}})`,
  },
  {
    name: 'Hoja de visita',
    kind: 'viewing_sheet',
    context: 'buyer',
    locale: 'es',
    body: `HOJA DE VISITA

TEXTO DE EJEMPLO. El abogado de la agencia sustituye este texto antes de usarlo con clientes.

{{buyer.fullName}}, con DNI/NIE ________________, declara haber visitado con {{agency.name}}, acompañado por {{agent.fullName}}, los inmuebles siguientes en la fecha {{today}}:

Referencia            Dirección                                   Firma
____________          _________________________________          __________
____________          _________________________________          __________
____________          _________________________________          __________`,
  },
];

/** Document templates with merge fields (brief: "document templates with merge fields … whose legal wording Luis supplies"). */
@Injectable()
export class DocumentTemplatesService implements OnModuleInit {
  private readonly log = new Logger(DocumentTemplatesService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly contacts: ContactsService,
    private readonly properties: PropertiesService,
    private readonly deals: DealsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit() {
    try {
      const [{ table }] = await this.db.query(`SELECT to_regclass('document_template') AS "table"`);
      if (table) await this.seedStarters();
    } catch (e) {
      this.log.warn(`Could not add the starter document templates: ${(e as Error).message}`);
    }
  }

  private get repo() {
    return this.db.getRepository(DocumentTemplate);
  }

  private view(t: DocumentTemplate): DocumentTemplateView {
    return { id: t.id, name: t.name, kind: t.kind as DocumentTemplateKind, context: t.context as TemplateContext, locale: t.locale as 'en' | 'es', body: t.body, isActive: t.isActive, isSample: t.isSample, updatedAt: t.updatedAt.toISOString() };
  }

  /** Adds the starter templates once, marked as sample wording. */
  async seedStarters(): Promise<void> {
    if (await this.repo.count()) return;
    await this.repo.save(STARTERS.map((s) => this.repo.create({ ...s, isActive: true, isSample: true })));
  }

  async list(auth: AuthState, context?: TemplateContext): Promise<DocumentTemplateView[]> {
    const manage = hasFlag(auth.access, 'settings.manage');
    const rows = await this.repo.find({ where: { ...(context ? { context } : {}), ...(manage ? {} : { isActive: true }) }, order: { name: 'ASC' } });
    return rows.map((t) => this.view(t));
  }

  async create(auth: AuthState, input: TemplateInput, meta: RequestMeta): Promise<DocumentTemplateView> {
    const t = await this.repo.save(this.repo.create({ ...input, isActive: input.isActive ?? true, isSample: false, createdById: auth.user.id }));
    await this.audit.log({ userId: auth.user.id, action: 'document_template.created', objectKey: 'document_template', recordId: t.id, summary: t.name, meta });
    return this.view(t);
  }

  async update(auth: AuthState, id: string, input: Partial<TemplateInput>, meta: RequestMeta): Promise<DocumentTemplateView> {
    const t = await this.repo.findOneBy({ id });
    if (!t) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Template not found.' });
    const wordingChanged = input.body !== undefined && input.body !== t.body;
    Object.assign(t, input);
    if (wordingChanged) t.isSample = false;
    await this.repo.save(t);
    await this.audit.log({ userId: auth.user.id, action: 'document_template.updated', objectKey: 'document_template', recordId: t.id, summary: t.name, meta });
    return this.view(t);
  }

  async remove(auth: AuthState, id: string, meta: RequestMeta): Promise<void> {
    const t = await this.repo.findOneBy({ id });
    if (!t) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Template not found.' });
    await this.repo.delete({ id });
    await this.audit.log({ userId: auth.user.id, action: 'document_template.deleted', objectKey: 'document_template', recordId: id, summary: t.name, meta });
  }

  private async tryGet<T>(fn: () => Promise<T>): Promise<T | null> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ForbiddenException || e instanceof NotFoundException) return null;
      throw e;
    }
  }

  /**
   * Fills a template from a record. Every record is read through its own service, so a person only gets the
   * fields they may see; anything hidden from them stays as a blank line.
   */
  async render(auth: AuthState, id: string, recordId: string, meta: RequestMeta): Promise<{ title: string; text: string; isSample: boolean }> {
    const t = await this.repo.findOneBy({ id });
    if (!t || (!t.isActive && !hasFlag(auth.access, 'settings.manage'))) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Template not found.' });
    const ctx = t.context as TemplateContext;
    let property: Rec = null;
    let buyer: Rec = null;
    let owner: Rec = null;
    let deal: Rec = null;
    if (ctx === 'property') {
      property = await this.properties.get(auth, recordId);
      const link = await this.db.getRepository(OwnerProperty).findOne({ where: { propertyId: recordId }, order: { createdAt: 'ASC' } });
      if (link) owner = await this.tryGet(() => this.contacts.get('owner', auth, link.ownerId));
    } else if (ctx === 'deal') {
      deal = await this.deals.get(auth, recordId);
      property = await this.tryGet(() => this.properties.get(auth, deal!.propertyId));
      buyer = await this.tryGet(() => this.contacts.get('buyer', auth, deal!.buyerId));
      if (deal.ownerId) owner = await this.tryGet(() => this.contacts.get('owner', auth, deal!.ownerId));
    } else if (ctx === 'buyer') {
      buyer = await this.contacts.get('buyer', auth, recordId);
    } else if (ctx === 'owner') {
      owner = await this.contacts.get('owner', auth, recordId);
    } else {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Unknown template context.' });
    }
    const agentId = (deal?.responsibleUserId ?? property?.responsibleUserId ?? buyer?.responsibleUserId ?? owner?.responsibleUserId ?? auth.user.id) as string;
    const agent = (await this.db.getRepository(User).findOneBy({ id: agentId })) ?? auth.user;
    const agency = await this.settings.getAgency();
    const L = t.locale;
    const values: Record<string, string | null> = {
      'agency.name': agency.agencyName,
      'agent.fullName': name(agent),
      'agent.email': agent.email,
      today: date(new Date().toISOString(), L, agency.timeZone || undefined),
    };
    if (property) {
      Object.assign(values, {
        'property.reference': str(property.reference),
        'property.title': str(L === 'es' ? property.titleEs || property.titleEn : property.titleEn || property.titleEs),
        'property.address': str(property.streetAddress),
        'property.municipality': str(municipalityName(property.municipality as string | null)),
        'property.price': money(property.price, L),
        'property.cadastralReference': str(property.cadastralReference),
        'property.builtArea': area(property.builtArea),
        'property.bedrooms': str(property.bedrooms),
        'property.bathrooms': str(property.bathrooms),
      });
    }
    for (const [prefix, r] of [
      ['buyer', buyer],
      ['owner', owner],
    ] as const) {
      if (!r) continue;
      Object.assign(values, { [`${prefix}.fullName`]: name(r), [`${prefix}.address`]: str(r.address), [`${prefix}.email`]: str(r.email), [`${prefix}.phone`]: str(r.phone) });
    }
    if (deal) {
      Object.assign(values, {
        'deal.agreedPrice': money(deal.agreedPrice, L),
        'deal.reservationDeposit': money(deal.reservationDeposit, L),
        'deal.reservationDate': date(deal.reservationDate, L),
        'deal.arrasDeposit': money(deal.arrasDeposit, L),
        'deal.completionDeadline': date(deal.completionDeadline, L),
        'deal.deedDate': date(deal.deedDate, L),
      });
    }
    // Custom fields, as {{buyer.custom.field_name}}.
    for (const [prefix, r] of [
      ['property', property],
      ['buyer', buyer],
      ['owner', owner],
      ['deal', deal],
    ] as const) {
      for (const [k, v] of Object.entries((r?.custom as Record<string, unknown> | undefined) ?? {})) values[`${prefix}.custom.${k}`] = Array.isArray(v) ? v.join(', ') : str(v);
    }
    const text = fillMergeFields(t.body, values);
    await this.audit.log({ userId: auth.user.id, action: 'document_template.filled', objectKey: ctx, recordId, summary: t.name, meta });
    const ref = values['property.reference'];
    return { title: `${t.name}${ref ? ` ${ref}` : ''}`, text, isSample: t.isSample };
  }
}
