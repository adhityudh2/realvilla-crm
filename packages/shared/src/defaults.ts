import { ObjectKey, VisibilityMode } from './permissions';
import { DEFAULT_WORKING_HOURS, WorkingHours } from './contacts';
import { AutomationSettings, DEFAULT_AUTOMATIONS } from './work';
import { CommissionSettings, DEFAULT_COMMISSION_SETTINGS } from './deals';
import { DEFAULT_MARKETING_SETTINGS, MarketingSettings } from './marketing';

export type Localized = { en: string; es: string };

export interface ObjectDefinition {
  key: ObjectKey;
  labelSingular: Localized;
  labelPlural: Localized;
  icon: string;
  /** Whether admins can add custom fields and pipelines to it. */
  customizable: boolean;
  hasPipeline: boolean;
}

export const OBJECTS: ObjectDefinition[] = [
  { key: 'buyer', labelSingular: { en: 'Buyer', es: 'Comprador' }, labelPlural: { en: 'Buyers', es: 'Compradores' }, icon: 'user-search', customizable: true, hasPipeline: true },
  { key: 'owner', labelSingular: { en: 'Owner', es: 'Propietario' }, labelPlural: { en: 'Owners', es: 'Propietarios' }, icon: 'key', customizable: true, hasPipeline: true },
  { key: 'property', labelSingular: { en: 'Property', es: 'Inmueble' }, labelPlural: { en: 'Properties', es: 'Inmuebles' }, icon: 'home', customizable: true, hasPipeline: true },
  { key: 'deal', labelSingular: { en: 'Deal', es: 'Operación' }, labelPlural: { en: 'Deals', es: 'Operaciones' }, icon: 'handshake', customizable: true, hasPipeline: true },
  { key: 'document', labelSingular: { en: 'Document', es: 'Documento' }, labelPlural: { en: 'Documents', es: 'Documentos' }, icon: 'file', customizable: false, hasPipeline: false },
  { key: 'task', labelSingular: { en: 'Task', es: 'Tarea' }, labelPlural: { en: 'Tasks', es: 'Tareas' }, icon: 'checkbox', customizable: false, hasPipeline: false },
  { key: 'event', labelSingular: { en: 'Appointment', es: 'Cita' }, labelPlural: { en: 'Calendar', es: 'Agenda' }, icon: 'calendar', customizable: false, hasPipeline: false },
  { key: 'template', labelSingular: { en: 'Template', es: 'Plantilla' }, labelPlural: { en: 'Marketing', es: 'Marketing' }, icon: 'palette', customizable: false, hasPipeline: false },
];

export interface FieldGroupDefinition {
  object: ObjectKey;
  key: string;
  label: Localized;
  isSensitive: boolean;
  position: number;
}

const g = (object: ObjectKey, key: string, en: string, es: string, isSensitive = false) => ({ object, key, en, es, isSensitive });

export const FIELD_GROUPS: FieldGroupDefinition[] = [
  g('buyer', 'general', 'General', 'General'),
  g('buyer', 'contact', 'Personal and contact', 'Datos personales y contacto'),
  g('buyer', 'lead', 'Lead details', 'Datos del lead'),
  g('buyer', 'finances', 'Finances', 'Finanzas', true),
  g('buyer', 'search', 'Search criteria', 'Criterios de búsqueda'),
  g('buyer', 'notes', 'Comments', 'Comentarios'),
  g('buyer', 'consent', 'Consent', 'Consentimiento'),
  g('owner', 'general', 'General', 'General'),
  g('owner', 'contact', 'Personal and contact', 'Datos personales y contacto'),
  g('owner', 'confidential', 'Confidential data', 'Datos confidenciales', true),
  g('owner', 'agreement', 'Agreement', 'Acuerdo'),
  g('owner', 'valuation', 'Home to value', 'Inmueble a valorar'),
  g('owner', 'notes', 'Comments', 'Comentarios'),
  g('owner', 'consent', 'Consent', 'Consentimiento'),
  g('property', 'general', 'General', 'General'),
  g('property', 'listing', 'Listing', 'Anuncio'),
  g('property', 'content', 'Title and description', 'Título y descripción'),
  g('property', 'characteristics', 'Characteristics', 'Características'),
  g('property', 'location', 'Location', 'Ubicación'),
  g('property', 'media', 'Photos and media', 'Fotos y multimedia'),
  g('property', 'legal', 'Legal and costs', 'Legal y gastos'),
  g('property', 'owner_terms', 'Owner terms', 'Condiciones del propietario', true),
  g('deal', 'general', 'General', 'General'),
  g('deal', 'offer', 'Offer and terms', 'Oferta y condiciones'),
  g('deal', 'commission', 'Commissions', 'Comisiones', true),
  g('document', 'general', 'General', 'General'),
  g('document', 'sensitive', 'ID and financial documents', 'Documentos de identidad y financieros', true),
].map((x, i) => ({ object: x.object, key: x.key, label: { en: x.en, es: x.es }, isSensitive: x.isSensitive, position: i }));

export interface StageDefinition {
  key: string;
  label: Localized;
  color: string;
  kind: 'open' | 'won' | 'lost' | 'paused';
  requiresReason?: boolean;
  requiredFields?: string[];
  /** Document categories the stage expects: shown as a checklist on the record. */
  requiredDocuments?: string[];
}

/**
 * The fields a record needs before it can move to a stage. Reaching an open or won stage means
 * the steps before it are done too, so their required fields count as well: a buyer cannot skip
 * from "New lead" to "Purchased" without the details the stages in between ask for. Lost and
 * paused stages ask only for their own.
 */
export function stageRequiredFields(
  stages: { key: string; kind: string; isActive: boolean; requiredFields: string[] }[],
  target: string,
): string[] {
  const at = stages.findIndex((x) => x.key === target);
  if (at < 0) return [];
  const t = stages[at];
  if (t.kind !== 'open' && t.kind !== 'won') return [...t.requiredFields];
  const fields = stages
    .slice(0, at + 1)
    .filter((x) => x.key === target || (x.isActive && (x.kind === 'open' || x.kind === 'won')))
    .flatMap((x) => x.requiredFields);
  return [...new Set(fields)];
}

const s = (key: string, en: string, es: string, color: string, kind: StageDefinition['kind'] = 'open', extra: Partial<StageDefinition> = {}): StageDefinition => ({ key, label: { en, es }, color, kind, ...extra });

export const DEFAULT_PIPELINES: Record<'buyer' | 'owner' | 'property' | 'deal', StageDefinition[]> = {
  buyer: [
    s('new_lead', 'New lead', 'Nuevo lead', 'sky'),
    s('pending_qualification', 'Pending qualification', 'Pendiente de cualificar', 'blue'),
    s('qualified', 'Qualified', 'Cualificado', 'indigo', 'open', { requiredFields: ['leadSource', 'buyerType'] }),
    s('financially_assessed', 'Financially assessed', 'Evaluado financieramente', 'violet', 'open', { requiredFields: ['maxBudget', 'needsFinancing'] }),
    s('actively_searching', 'Actively searching', 'Buscando activamente', 'teal'),
    s('negotiating', 'Negotiating', 'Negociando', 'amber'),
    s('reserved', 'Reserved', 'Reservado', 'orange', 'open', { requiredFields: ['privacyAcceptedAt'] }),
    s('purchased', 'Purchased', 'Comprado', 'green', 'won'),
    s('on_hold', 'On hold', 'En pausa', 'gray', 'paused'),
    s('lost', 'Lost', 'Perdido', 'red', 'lost', { requiresReason: true }),
  ],
  owner: [
    s('new_lead', 'New lead', 'Nuevo lead', 'sky'),
    s('valuation_scheduled', 'Valuation scheduled', 'Valoración programada', 'blue', 'open', { requiredFields: ['valuationAddress'] }),
    s('valuation_done', 'Valuation done', 'Valoración hecha', 'indigo'),
    s('proposal_sent', 'Proposal sent', 'Propuesta enviada', 'violet'),
    s('agreement_signed', 'Agreement signed', 'Acuerdo firmado', 'teal', 'open', { requiredFields: ['agreementType', 'feeType', 'feeValue', 'agreementStart'] }),
    s('on_market', 'On the market', 'En el mercado', 'cyan'),
    s('offer_received', 'Offer received', 'Oferta recibida', 'amber'),
    s('reserved', 'Reserved', 'Reservado', 'orange'),
    s('sold', 'Sold', 'Vendido', 'green', 'won'),
    s('withdrawn', 'Withdrawn or expired', 'Retirado o vencido', 'red', 'lost', { requiresReason: true }),
  ],
  property: [
    s('draft', 'Draft', 'Borrador', 'gray'),
    s('pending_approval', 'Pending approval', 'Pendiente de aprobación', 'amber'),
    s('available', 'Available', 'Disponible', 'green', 'open', { requiredFields: ['price'] }),
    s('reserved', 'Reserved', 'Reservado', 'orange'),
    s('sold', 'Sold', 'Vendido', 'blue', 'won'),
    s('withdrawn', 'Withdrawn', 'Retirado', 'red', 'lost'),
  ],
  deal: [
    s('offer_made', 'Offer made', 'Oferta realizada', 'sky', 'open', { requiredFields: ['offerAmount'] }),
    s('counter_offer', 'Counter-offer', 'Contraoferta', 'blue'),
    s('accepted', 'Accepted', 'Aceptada', 'indigo', 'open', { requiredFields: ['agreedPrice'] }),
    s('reservation', 'Reservation', 'Reserva', 'violet', 'open', { requiredFields: ['reservationDeposit', 'reservationDate'], requiredDocuments: ['reservation_contract', 'deposit_receipt'] }),
    s('arras_signed', 'Arras signed', 'Arras firmadas', 'orange', 'open', { requiredFields: ['arrasDeposit', 'arrasSignedAt', 'completionDeadline'], requiredDocuments: ['arras_contract', 'nota_simple'] }),
    s('financing', 'Financing', 'Financiación', 'amber', 'open', { requiredDocuments: ['mortgage_preapproval'] }),
    s('notary_scheduled', 'Notary scheduled', 'Notaría programada', 'teal', 'open', { requiredFields: ['notaryAt'], requiredDocuments: ['id_document', 'energy_certificate'] }),
    s('completed', 'Completed', 'Completada', 'green', 'won', { requiredFields: ['deedDate', 'finalPrice'], requiredDocuments: ['deed', 'invoice'] }),
    s('fallen_through', 'Fallen through', 'Caída', 'red', 'lost', { requiresReason: true }),
  ],
};

export const STAGE_COLORS = ['gray', 'red', 'orange', 'amber', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'pink'] as const;

export interface ListDefinition {
  key: string;
  label: Localized;
  items: { key: string; label: Localized }[];
}

const l = (key: string, en: string, es: string, items: [string, string, string][]): ListDefinition => ({
  key,
  label: { en, es },
  items: items.map(([k, ien, ies]) => ({ key: k, label: { en: ien, es: ies } })),
});

/** The website's fixed municipality list (realvilla-web lib/municipalities.ts). Values are sent to Sanity as written. */
export const MUNICIPALITIES = [
  'Adeje', 'Arafo', 'Arico', 'Arona', 'Buenavista del Norte',
  'Candelaria', 'El Rosario', 'El Sauzal', 'El Tanque', 'Fasnia',
  'Garachico', 'Granadilla de Abona', 'Guía de Isora', 'Güímar',
  'Icod de los Vinos', 'La Guancha', 'La Matanza de Acentejo',
  'La Orotava', 'La Victoria de Acentejo', 'Los Realejos',
  'Los Silos', 'Puerto de la Cruz', 'San Cristóbal de La Laguna',
  'San Juan de la Rambla', 'San Miguel de Abona',
  'San Sebastián de La Gomera',
  'Santa Cruz de Tenerife', 'Santa Úrsula', 'Santiago del Teide',
  'Tacoronte', 'Tegueste', 'Vilaflor',
];

export const municipalityKey = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

/**
 * The province a municipality belongs to, for portal feeds that ask for one. Every municipality on the website's
 * list is on Tenerife or La Gomera, both in the province of Santa Cruz de Tenerife. Empty when it is not on the list.
 */
export const municipalityProvince = (key: string | null | undefined): string =>
  key && MUNICIPALITIES.some((m) => municipalityKey(m) === key) ? 'Santa Cruz de Tenerife' : '';

/** The written name of a municipality key, or the key itself when it is not on the website's list. */
export const municipalityName = (key: string | null | undefined): string => {
  if (!key) return '';
  return MUNICIPALITIES.find((m) => municipalityKey(m) === key) ?? key;
};

export const DEFAULT_LISTS: ListDefinition[] = [
  l('property_types', 'Property types', 'Tipos de inmueble', [
    ['apartment', 'Apartment', 'Piso'],
    ['penthouse', 'Penthouse', 'Ático'],
    ['house', 'House', 'Casa'],
    ['villa', 'Villa', 'Villa'],
    ['townhouse', 'Townhouse', 'Adosado'],
    ['studio', 'Studio', 'Estudio'],
    ['duplex', 'Duplex', 'Dúplex'],
    ['land', 'Land', 'Terreno'],
    ['commercial', 'Commercial premises', 'Local comercial'],
    ['garage', 'Garage', 'Garaje'],
  ]),
  l('municipalities', 'Municipalities', 'Municipios', MUNICIPALITIES.map((m) => [municipalityKey(m), m, m] as [string, string, string])),
  l('operations', 'Operations', 'Operaciones', [
    ['sale', 'Sale', 'Venta'],
    ['rental', 'Rental', 'Alquiler'],
  ]),
  l('lead_sources', 'Lead sources', 'Orígenes de lead', [
    ['website_contact', 'Website contact form', 'Formulario de contacto web'],
    ['website_enquiry', 'Website property enquiry', 'Consulta de inmueble web'],
    ['website_valuation', 'Website valuation form', 'Formulario de valoración web'],
    ['website_mortgage', 'Website mortgage study', 'Estudio hipotecario web'],
    ['website_offer', 'Website offer', 'Oferta web'],
    ['portal', 'Property portal', 'Portal inmobiliario'],
    ['referral', 'Referral', 'Recomendación'],
    ['walk_in', 'Walk-in', 'Visita a oficina'],
    ['phone', 'Phone call', 'Llamada'],
    ['social_media', 'Social media', 'Redes sociales'],
    ['whatsapp', 'WhatsApp', 'WhatsApp'],
    ['import', 'Spreadsheet import', 'Importación de hoja de cálculo'],
    ['other', 'Other', 'Otro'],
  ]),
  l('buyer_types', 'Buyer types', 'Tipos de comprador', [
    ['first_home', 'First home', 'Primera vivienda'],
    ['second_home', 'Second home', 'Segunda vivienda'],
    ['investor', 'Investor', 'Inversor'],
    ['relocation', 'Relocation', 'Traslado'],
  ]),
  l('document_categories', 'Document categories', 'Categorías de documento', [
    ['id_document', 'ID document', 'Documento de identidad'],
    ['proof_of_funds', 'Proof of funds', 'Justificante de fondos'],
    ['mortgage_preapproval', 'Mortgage pre-approval', 'Preaprobación hipotecaria'],
    ['listing_agreement', 'Listing agreement', 'Hoja de encargo'],
    ['title_deed', 'Title deed', 'Escritura'],
    ['nota_simple', 'Nota simple', 'Nota simple'],
    ['energy_certificate', 'Energy certificate', 'Certificado energético'],
    ['floor_plan', 'Floor plan', 'Plano'],
    ['reservation_contract', 'Reservation contract', 'Contrato de reserva'],
    ['arras_contract', 'Arras contract', 'Contrato de arras'],
    ['deed', 'Deed of sale', 'Escritura de compraventa'],
    ['offer_document', 'Signed offer', 'Oferta firmada'],
    ['deposit_receipt', 'Deposit receipt', 'Justificante de la señal'],
    ['viewing_report', 'Viewing report', 'Informe de visita'],
    ['invoice', 'Invoice', 'Factura'],
    ['other', 'Other', 'Otro'],
  ]),
  l('loss_reasons', 'Loss reasons', 'Motivos de pérdida', [
    ['bought_elsewhere', 'Bought elsewhere', 'Compró en otro sitio'],
    ['gave_up', 'Gave up searching', 'Dejó de buscar'],
    ['not_reachable', 'Not reachable', 'No localizable'],
    ['budget', 'Budget not enough', 'Presupuesto insuficiente'],
    ['financing_refused', 'Financing refused', 'Financiación denegada'],
    ['sold_privately', 'Sold privately', 'Vendido por su cuenta'],
    ['agreement_expired', 'Agreement expired', 'Encargo vencido'],
    ['buyer_withdrew', 'Buyer withdrew', 'El comprador se retiró'],
    ['seller_withdrew', 'Seller withdrew', 'El vendedor se retiró'],
    ['legal_issue', 'Legal or registry problem', 'Problema legal o registral'],
    ['other', 'Other', 'Otro'],
  ]),
  l('banks', 'Banks', 'Bancos', [
    ['santander', 'Banco Santander', 'Banco Santander'],
    ['bbva', 'BBVA', 'BBVA'],
    ['caixabank', 'CaixaBank', 'CaixaBank'],
    ['sabadell', 'Banco Sabadell', 'Banco Sabadell'],
    ['bankinter', 'Bankinter', 'Bankinter'],
    ['ing', 'ING', 'ING'],
    ['unicaja', 'Unicaja', 'Unicaja'],
    ['abanca', 'Abanca', 'Abanca'],
    ['kutxabank', 'Kutxabank', 'Kutxabank'],
    ['cajamar', 'Cajamar', 'Cajamar'],
  ]),
  l('financing_types', 'Financing types', 'Tipos de financiación', [
    ['fixed', 'Fixed-rate mortgage', 'Hipoteca a tipo fijo'],
    ['variable', 'Variable-rate mortgage', 'Hipoteca a tipo variable'],
    ['mixed', 'Mixed-rate mortgage', 'Hipoteca mixta'],
    ['non_resident', 'Non-resident mortgage', 'Hipoteca para no residentes'],
    ['cash', 'Cash purchase', 'Compra al contado'],
  ]),
  l('agreement_types', 'Agreement types', 'Tipos de encargo', [
    ['exclusive', 'Exclusive', 'Exclusiva'],
    ['non_exclusive', 'Non-exclusive', 'Sin exclusiva'],
    ['shared', 'Shared with other agencies', 'Compartido con otras agencias'],
  ]),
  l('event_types', 'Appointment types', 'Tipos de cita', [
    ['viewing', 'Viewing', 'Visita'],
    ['valuation', 'Valuation', 'Valoración'],
    ['owner_meeting', 'Owner meeting', 'Reunión con propietario'],
    ['buyer_meeting', 'Buyer meeting', 'Reunión con comprador'],
    ['notary', 'Notary', 'Notaría'],
    ['call', 'Call', 'Llamada'],
    ['other', 'Other', 'Otro'],
  ]),
];

export const DEFAULT_TAGS: { key: string; label: Localized; color: string }[] = [
  { key: 'vip', label: { en: 'VIP', es: 'VIP' }, color: 'amber' },
  { key: 'urgent', label: { en: 'Urgent', es: 'Urgente' }, color: 'red' },
  { key: 'foreign_buyer', label: { en: 'Foreign buyer', es: 'Comprador extranjero' }, color: 'blue' },
];

export interface AgencySettings {
  agencyName: string;
  colleagueVisibility: VisibilityMode;
  duplicateOwnership: 'first_registered' | 'admin_decides' | 'shared';
  /** The agent responsible for a client may share it with colleagues and hand it to one, without a manager. */
  agentsShareOwnClients: boolean;
  /** Colleagues may ask to work on a client they cannot open; the client's agent or a manager answers. */
  collaborationRequests: boolean;
  /**
   * What people who only take part in a deal (the buyer's agent, the listing agent, the advisor), and are not
   * its agent or a collaborator with edit rights, may change: 'stage' and field groups such as 'offer'.
   */
  dealParticipantEdits: string[];
  leadAssignment: 'manual' | 'round_robin' | 'by_municipality' | 'by_property_agent';
  /** Municipality key -> user id, used by "by municipality". */
  leadMunicipalityAgents: Record<string, string>;
  /** Roles whose active users take turns in the rotation. */
  leadRotationRoleKeys: string[];
  /** Who gets a lead no rule could place. Empty = left unassigned for a manager. */
  leadFallbackUserId: string | null;
  uncontactedLeadHours: number;
  /** Who is alerted when a lead is not contacted in time (the responsible agent always is). */
  leadEscalateTo: 'managers' | 'super_admins' | 'both';
  workingHours: WorkingHours;
  dataRetentionMonths: number;
  stretchPricePercent: number;
  exclusivityReminderDays: number[];
  defaultLocale: 'en' | 'es';
  timeZone: string;
  currency: string;
  sessionTimeoutMinutes: number;
  /** Automatic follow-ups, each switched on or off by the admin. */
  automations: AutomationSettings;
  /** Tax on fees and the default commission splits (Settings > Commissions). */
  commissions: CommissionSettings;
  /** Brand kit and the approval setting (Marketing, Brand kit). */
  marketing: MarketingSettings;
  /** Email the agency's monthly summary to the Super Admins on the 1st. */
  monthlySummaryEmail: boolean;
}

export const DEFAULT_AGENCY_SETTINGS: AgencySettings = {
  agencyName: 'REALVILLA',
  colleagueVisibility: 'limited',
  duplicateOwnership: 'first_registered',
  agentsShareOwnClients: true,
  collaborationRequests: true,
  dealParticipantEdits: ['offer'],
  leadAssignment: 'by_property_agent',
  leadMunicipalityAgents: {},
  leadRotationRoleKeys: ['agent'],
  leadFallbackUserId: null,
  uncontactedLeadHours: 2,
  leadEscalateTo: 'both',
  workingHours: DEFAULT_WORKING_HOURS,
  dataRetentionMonths: 24,
  stretchPricePercent: 5,
  exclusivityReminderDays: [30, 14, 3],
  defaultLocale: 'es',
  timeZone: 'Europe/Madrid',
  currency: 'EUR',
  sessionTimeoutMinutes: 480,
  automations: DEFAULT_AUTOMATIONS,
  commissions: DEFAULT_COMMISSION_SETTINGS,
  marketing: DEFAULT_MARKETING_SETTINGS,
  monthlySummaryEmail: true,
};
