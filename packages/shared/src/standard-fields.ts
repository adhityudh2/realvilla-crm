import { FieldMetadataType as T } from './field-metadata-type';
import { ObjectKey } from './permissions';
import { CONSENT_CHANNELS } from './contacts';

export interface StandardFieldDefinition {
  object: ObjectKey;
  name: string;
  type: T;
  group: string;
  label: { en: string; es: string };
  required?: boolean;
  settings?: Record<string, unknown>;
}

type Row = [name: string, type: T, group: string, en: string, es: string, settings?: Record<string, unknown>, required?: boolean];

const def = (object: ObjectKey, rows: Row[]): StandardFieldDefinition[] =>
  rows.map(([name, type, group, en, es, settings, required]) => ({ object, name, type, group, label: { en, es }, settings, required }));

/**
 * Standard fields from the brief. They are real database columns; admins can relabel them,
 * hide them, and add custom fields next to them.
 */
export const STANDARD_FIELDS: StandardFieldDefinition[] = [
  ...def('buyer', [
    ['firstName', T.TEXT, 'general', 'First name', 'Nombre', undefined, true],
    ['lastName', T.TEXT, 'general', 'Last name', 'Apellidos'],
    ['stage', T.SELECT, 'general', 'Stage', 'Etapa', { pipeline: true }],
    ['responsibleUserId', T.RELATION, 'general', 'Responsible agent', 'Agente responsable', { target: 'user' }],
    ['tags', T.MULTI_SELECT, 'general', 'Tags', 'Etiquetas', { tags: true }],
    ['phone', T.PHONE, 'contact', 'Phone', 'Teléfono'],
    ['whatsapp', T.PHONE, 'contact', 'WhatsApp', 'WhatsApp'],
    ['email', T.EMAIL, 'contact', 'Email', 'Email'],
    ['preferredLanguage', T.SELECT, 'contact', 'Preferred language', 'Idioma preferido', { options: ['es', 'en', 'fr', 'de', 'it', 'nl', 'ru', 'other'] }],
    ['nationality', T.TEXT, 'contact', 'Nationality', 'Nacionalidad'],
    ['address', T.TEXT, 'contact', 'Address', 'Dirección'],
    ['preferredChannel', T.SELECT, 'contact', 'Preferred contact channel', 'Canal de contacto preferido', { options: ['phone', 'whatsapp', 'email'] }],
    ['leadSource', T.SELECT, 'lead', 'Lead source', 'Origen del lead', { listKey: 'lead_sources' }],
    ['firstContactAt', T.DATE, 'lead', 'First contact', 'Primer contacto'],
    ['buyerType', T.SELECT, 'lead', 'Buyer type', 'Tipo de comprador', { listKey: 'buyer_types' }],
    ['targetMoveDate', T.DATE, 'lead', 'Target move date', 'Fecha objetivo'],
    ['onHoldUntil', T.DATE, 'lead', 'On hold until', 'En pausa hasta'],
    ['urgency', T.SELECT, 'lead', 'Urgency', 'Urgencia', { options: ['low', 'medium', 'high'] }],
    ['savings', T.MONEY, 'finances', 'Available savings', 'Ahorros disponibles'],
    ['downPayment', T.MONEY, 'finances', 'Down payment', 'Entrada'],
    ['maxBudget', T.MONEY, 'finances', 'Maximum purchase budget', 'Presupuesto máximo'],
    ['needsFinancing', T.BOOLEAN, 'finances', 'Financing needed', 'Necesita financiación'],
    ['mortgageAmount', T.MONEY, 'finances', 'Mortgage amount', 'Importe de hipoteca'],
    ['potentialBanks', T.MULTI_SELECT, 'finances', 'Potential banks', 'Bancos posibles', { listKey: 'banks' }],
    ['financingType', T.SELECT, 'finances', 'Type of financing', 'Tipo de financiación', { listKey: 'financing_types' }],
    ['mortgageStatus', T.SELECT, 'finances', 'Mortgage approval status', 'Estado de la hipoteca', { options: ['not_started', 'in_study', 'pre_approved', 'approved', 'refused'] }],
    ['preApprovalExpiresAt', T.DATE, 'finances', 'Pre-approval expiry', 'Caducidad de la preaprobación'],
    ['needsFinancialAssessment', T.BOOLEAN, 'finances', 'Needs a financial assessment', 'Necesita estudio financiero'],
    ['financialNotes', T.RICH_TEXT, 'finances', 'Financial assessment notes', 'Notas de evaluación financiera'],
    ['searchCriteria', T.TEXT, 'search', 'Search criteria', 'Criterios de búsqueda', { structured: true }],
    ['notes', T.RICH_TEXT, 'notes', 'Comments and requirements', 'Comentarios y requisitos'],
    ['privacyAcceptedAt', T.DATE_TIME, 'consent', 'Privacy notice accepted', 'Aviso de privacidad aceptado'],
    ['marketingConsent', T.BOOLEAN, 'consent', 'Marketing consent', 'Consentimiento de marketing'],
    ['advisorConsent', T.BOOLEAN, 'consent', 'Consent to share with financial advisor', 'Consentimiento para el asesor financiero'],
    ['privacyChannel', T.SELECT, 'consent', 'Privacy notice accepted through', 'Aviso de privacidad aceptado por', { options: [...CONSENT_CHANNELS] }],
  ]),
  ...def('owner', [
    ['firstName', T.TEXT, 'general', 'First name', 'Nombre', undefined, true],
    ['lastName', T.TEXT, 'general', 'Last name', 'Apellidos'],
    ['stage', T.SELECT, 'general', 'Stage', 'Etapa', { pipeline: true }],
    ['responsibleUserId', T.RELATION, 'general', 'Responsible agent', 'Agente responsable', { target: 'user' }],
    ['tags', T.MULTI_SELECT, 'general', 'Tags', 'Etiquetas', { tags: true }],
    ['phone', T.PHONE, 'contact', 'Phone', 'Teléfono'],
    ['whatsapp', T.PHONE, 'contact', 'WhatsApp', 'WhatsApp'],
    ['email', T.EMAIL, 'contact', 'Email', 'Email'],
    ['preferredLanguage', T.SELECT, 'contact', 'Preferred language', 'Idioma preferido', { options: ['es', 'en', 'fr', 'de', 'it', 'nl', 'ru', 'other'] }],
    ['address', T.TEXT, 'contact', 'Address', 'Dirección'],
    ['preferredChannel', T.SELECT, 'contact', 'Preferred contact channel', 'Canal de contacto preferido', { options: ['phone', 'whatsapp', 'email'] }],
    ['leadSource', T.SELECT, 'contact', 'Lead source', 'Origen del lead', { listKey: 'lead_sources' }],
    ['estimatedValue', T.MONEY, 'confidential', 'Estimated market value', 'Valor de mercado estimado'],
    ['minimumPrice', T.MONEY, 'confidential', 'Minimum acceptable price', 'Precio mínimo aceptable'],
    ['outstandingMortgage', T.MONEY, 'confidential', 'Outstanding mortgage', 'Hipoteca pendiente'],
    ['otherCharges', T.TEXT, 'confidential', 'Other charges or liens', 'Otras cargas'],
    ['sellingReason', T.TEXT, 'confidential', 'Reason for selling', 'Motivo de venta'],
    ['urgency', T.SELECT, 'confidential', 'Urgency', 'Urgencia', { options: ['low', 'medium', 'high'] }],
    ['agreementType', T.SELECT, 'agreement', 'Agreement type', 'Tipo de encargo', { listKey: 'agreement_types' }],
    ['feeType', T.SELECT, 'agreement', 'Fee type', 'Tipo de honorarios', { options: ['percentage', 'fixed'] }],
    ['feeValue', T.NUMBER, 'agreement', 'Agency fee', 'Honorarios'],
    ['feeIncludesVat', T.BOOLEAN, 'agreement', 'Fee includes VAT', 'Honorarios con IVA incluido'],
    ['agreementStart', T.DATE, 'agreement', 'Agreement start', 'Inicio del encargo'],
    ['exclusivityExpiresAt', T.DATE, 'agreement', 'Exclusivity expiry', 'Fin de la exclusiva'],
    ['noticePeriodDays', T.NUMBER, 'agreement', 'Notice period (days)', 'Preaviso (días)'],
    ['renewalStatus', T.SELECT, 'agreement', 'Renewal status', 'Renovación', { options: ['not_due', 'to_discuss', 'renewed', 'not_renewed'] }],
    ['notes', T.RICH_TEXT, 'notes', 'Comments', 'Comentarios'],
    ['privacyAcceptedAt', T.DATE_TIME, 'consent', 'Privacy notice accepted', 'Aviso de privacidad aceptado'],
    ['publishConsent', T.BOOLEAN, 'consent', 'Consent to publish photos and address', 'Consentimiento para publicar fotos y dirección'],
    ['privacyChannel', T.SELECT, 'consent', 'Privacy notice accepted through', 'Aviso de privacidad aceptado por', { options: [...CONSENT_CHANNELS] }],
    ['marketingConsent', T.BOOLEAN, 'consent', 'Marketing consent', 'Consentimiento de marketing'],
    ['valuationAddress', T.TEXT, 'valuation', 'Address of the home to value', 'Dirección del inmueble a valorar'],
    ['valuationMunicipality', T.SELECT, 'valuation', 'Municipality', 'Municipio', { listKey: 'municipalities' }],
    ['valuationPropertyType', T.SELECT, 'valuation', 'Property type', 'Tipo de inmueble', { listKey: 'property_types' }],
    ['valuationLatitude', T.NUMBER, 'valuation', 'Latitude', 'Latitud'],
    ['valuationLongitude', T.NUMBER, 'valuation', 'Longitude', 'Longitud'],
  ]),
  ...def('property', [
    ['reference', T.TEXT, 'general', 'Reference', 'Referencia'],
    ['status', T.SELECT, 'general', 'Status', 'Estado', { pipeline: true }],
    ['responsibleUserId', T.RELATION, 'general', 'Responsible agent', 'Agente responsable', { target: 'user' }],
    ['operation', T.SELECT, 'listing', 'Operation', 'Operación', { listKey: 'operations' }],
    ['propertyType', T.SELECT, 'listing', 'Property type', 'Tipo de inmueble', { listKey: 'property_types' }],
    ['price', T.MONEY, 'listing', 'Price', 'Precio'],
    ['titleEn', T.TEXT, 'content', 'Title (English)', 'Título (inglés)'],
    ['titleEs', T.TEXT, 'content', 'Title (Spanish)', 'Título (español)'],
    ['descriptionEn', T.RICH_TEXT, 'content', 'Description (English)', 'Descripción (inglés)'],
    ['descriptionEs', T.RICH_TEXT, 'content', 'Description (Spanish)', 'Descripción (español)'],
    ['bedrooms', T.NUMBER, 'characteristics', 'Bedrooms', 'Dormitorios'],
    ['bathrooms', T.NUMBER, 'characteristics', 'Bathrooms', 'Baños'],
    ['builtArea', T.NUMBER, 'characteristics', 'Built area (m²)', 'Superficie construida (m²)'],
    ['usableArea', T.NUMBER, 'characteristics', 'Usable area (m²)', 'Superficie útil (m²)'],
    ['plotArea', T.NUMBER, 'characteristics', 'Plot (m²)', 'Parcela (m²)'],
    ['attributes', T.TEXT, 'characteristics', 'Website attributes', 'Atributos de la web', { structured: true }],
    ['complexName', T.TEXT, 'location', 'Complex name', 'Urbanización'],
    ['streetAddress', T.TEXT, 'location', 'Street address', 'Dirección'],
    ['municipality', T.SELECT, 'location', 'Municipality', 'Municipio', { listKey: 'municipalities' }],
    ['postalCode', T.TEXT, 'location', 'Postal code', 'Código postal'],
    ['latitude', T.NUMBER, 'location', 'Latitude', 'Latitud'],
    ['longitude', T.NUMBER, 'location', 'Longitude', 'Longitud'],
    ['media', T.FILE, 'media', 'Photos, videos and virtual tours', 'Fotos, vídeos y visitas virtuales', { structured: true }],
    ['cadastralReference', T.TEXT, 'legal', 'Cadastral reference', 'Referencia catastral'],
    ['energyRating', T.SELECT, 'legal', 'Energy rating', 'Calificación energética', { options: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'in_progress', 'exempt'] }],
    ['energyCertificateExpiresAt', T.DATE, 'legal', 'Energy certificate expiry', 'Caducidad del certificado energético'],
    ['communityFeesMonthly', T.MONEY, 'legal', 'Community fees per month', 'Comunidad al mes'],
    ['ibiYearly', T.MONEY, 'legal', 'IBI per year', 'IBI anual'],
  ]),
  ...def('deal', [
    ['title', T.TEXT, 'general', 'Title', 'Título'],
    ['stage', T.SELECT, 'general', 'Stage', 'Etapa', { pipeline: true }],
    ['responsibleUserId', T.RELATION, 'general', 'Responsible agent', 'Agente responsable', { target: 'user' }],
    ['offerAmount', T.MONEY, 'offer', 'Offer amount', 'Importe de la oferta'],
    ['agreedPrice', T.MONEY, 'offer', 'Agreed price', 'Precio acordado'],
    ['conditions', T.RICH_TEXT, 'offer', 'Conditions', 'Condiciones'],
    ['offerExpiresAt', T.DATE_TIME, 'offer', 'Offer expiry', 'Caducidad de la oferta'],
    ['sellerFee', T.MONEY, 'commission', 'Seller-side fee', 'Honorarios vendedor'],
    ['buyerFee', T.MONEY, 'commission', 'Buyer-side fee', 'Honorarios comprador'],
    ['commissionStatus', T.SELECT, 'commission', 'Commission status', 'Estado de la comisión', { options: ['expected', 'invoiced', 'received'] }],
  ]),
];
