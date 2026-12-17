/**
 * Integrations the main admin switches on and manages in Settings, Integrations (brief: "Integrations included").
 * Keys and passwords given here are kept encrypted on the server and never sent back to the browser.
 */

type Label = { en: string; es: string };

export const INTEGRATION_KEYS = ['portal_feeds', 'document_templates', 'esignature', 'whatsapp', 'google_calendar', 'outlook_calendar', 'meta'] as const;
export type IntegrationKey = (typeof INTEGRATION_KEYS)[number];

export interface IntegrationField {
  key: string;
  label: Label;
  kind: 'text' | 'secret' | 'select' | 'multi';
  options?: { key: string; label: Label }[];
  required?: boolean;
  help?: Label;
}

export interface IntegrationDefinition {
  key: IntegrationKey;
  name: Label;
  description: Label;
  /** What the agency needs from the provider before it can be switched on. */
  needs: Label;
  fields: IntegrationField[];
}

export const PORTALS = [
  { key: 'idealista', name: 'Idealista' },
  { key: 'fotocasa', name: 'Fotocasa' },
  { key: 'habitaclia', name: 'Habitaclia' },
  { key: 'pisos', name: 'Pisos.com' },
  { key: 'kyero', name: 'Kyero' },
  { key: 'thinkspain', name: 'thinkSPAIN' },
] as const;
export type PortalKey = (typeof PORTALS)[number]['key'];
export const PORTAL_KEYS = PORTALS.map((p) => p.key) as PortalKey[];

export const ESIGN_PROVIDERS = ['signaturit', 'docusign'] as const;
export type EsignProvider = (typeof ESIGN_PROVIDERS)[number];

export const INTEGRATIONS: IntegrationDefinition[] = [
  {
    key: 'portal_feeds',
    name: { en: 'Property portals', es: 'Portales inmobiliarios' },
    description: {
      en: 'A listing feed for each portal. Choose the portals on each property; the portal reads its feed address every day.',
      es: 'Un feed de inmuebles para cada portal. Se eligen los portales en cada inmueble y el portal lee su dirección cada día.',
    },
    needs: {
      en: 'A feed agreement with each portal. Give the portal the feed address shown here.',
      es: 'Un acuerdo de feed con cada portal. Al portal se le da la dirección del feed que aparece aquí.',
    },
    fields: [
      {
        key: 'portals',
        label: { en: 'Portals in use', es: 'Portales en uso' },
        kind: 'multi',
        options: PORTALS.map((p) => ({ key: p.key, label: { en: p.name, es: p.name } })),
      },
      { key: 'province', label: { en: 'Province', es: 'Provincia' }, kind: 'text', help: { en: 'Sent with every listing, for example Málaga', es: 'Se envía con cada inmueble, por ejemplo Málaga' } },
    ],
  },
  {
    key: 'document_templates',
    name: { en: 'Document templates', es: 'Plantillas de documentos' },
    description: {
      en: 'Listing agreements, reservations and viewing sheets filled from the record, ready to print or sign.',
      es: 'Hojas de encargo, reservas y hojas de visita rellenadas desde la ficha, listas para imprimir o firmar.',
    },
    needs: { en: 'The legal wording from the agency’s lawyer.', es: 'El texto legal del abogado de la agencia.' },
    fields: [],
  },
  {
    key: 'esignature',
    name: { en: 'E-signature', es: 'Firma electrónica' },
    description: {
      en: 'Send a document for signature from its record; the signed copy comes back to the documents library.',
      es: 'Enviar un documento a firmar desde su ficha; la copia firmada vuelve a la biblioteca de documentos.',
    },
    needs: { en: 'An account with Signaturit or DocuSign and its API key.', es: 'Una cuenta en Signaturit o DocuSign y su clave de API.' },
    fields: [
      {
        key: 'provider',
        label: { en: 'Service', es: 'Servicio' },
        kind: 'select',
        required: true,
        options: [
          { key: 'signaturit', label: { en: 'Signaturit', es: 'Signaturit' } },
          { key: 'docusign', label: { en: 'DocuSign', es: 'DocuSign' } },
        ],
      },
      { key: 'environment', label: { en: 'Mode', es: 'Modo' }, kind: 'select', required: true, options: [
        { key: 'sandbox', label: { en: 'Test (sandbox)', es: 'Pruebas (sandbox)' } },
        { key: 'production', label: { en: 'Live', es: 'Real' } },
      ] },
      { key: 'apiKey', label: { en: 'API key (Signaturit) or access token (DocuSign)', es: 'Clave de API (Signaturit) o token de acceso (DocuSign)' }, kind: 'secret', required: true },
      { key: 'accountId', label: { en: 'Account ID (DocuSign only)', es: 'ID de cuenta (solo DocuSign)' }, kind: 'text' },
    ],
  },
  {
    key: 'whatsapp',
    name: { en: 'WhatsApp Business', es: 'WhatsApp Business' },
    description: {
      en: 'Automatic messages (viewing reminders, new listing alerts) through the official WhatsApp Business API. Click-to-chat works without it.',
      es: 'Mensajes automáticos (recordatorio de visita, aviso de nuevo inmueble) por la API oficial de WhatsApp Business. El chat con un clic funciona sin ella.',
    },
    needs: {
      en: 'A WhatsApp Business account in Meta Business, a phone number ID, a permanent access token and approved message templates.',
      es: 'Una cuenta de WhatsApp Business en Meta Business, el ID del número, un token de acceso permanente y plantillas de mensaje aprobadas.',
    },
    fields: [
      { key: 'phoneNumberId', label: { en: 'Phone number ID', es: 'ID del número de teléfono' }, kind: 'text', required: true },
      { key: 'accessToken', label: { en: 'Access token', es: 'Token de acceso' }, kind: 'secret', required: true },
      { key: 'viewingReminderTemplate', label: { en: 'Template for viewing reminders', es: 'Plantilla del recordatorio de visita' }, kind: 'text' },
      { key: 'newListingTemplate', label: { en: 'Template for new listing alerts', es: 'Plantilla del aviso de nuevo inmueble' }, kind: 'text' },
      { key: 'templateLanguage', label: { en: 'Template language code', es: 'Código de idioma de las plantillas' }, kind: 'text', help: { en: 'For example es or en', es: 'Por ejemplo es o en' } },
    ],
  },
  {
    key: 'google_calendar',
    name: { en: 'Google Calendar', es: 'Google Calendar' },
    description: {
      en: 'Each person connects their own Google Calendar in their profile; appointments go both ways.',
      es: 'Cada persona conecta su Google Calendar en su perfil; las citas van en los dos sentidos.',
    },
    needs: { en: 'An OAuth client in Google Cloud with the Calendar API switched on.', es: 'Un cliente OAuth en Google Cloud con la API de Calendar activada.' },
    fields: [
      { key: 'clientId', label: { en: 'Client ID', es: 'ID de cliente' }, kind: 'text', required: true },
      { key: 'clientSecret', label: { en: 'Client secret', es: 'Secreto de cliente' }, kind: 'secret', required: true },
    ],
  },
  {
    key: 'outlook_calendar',
    name: { en: 'Outlook calendar', es: 'Calendario de Outlook' },
    description: {
      en: 'Each person connects their own Outlook or Microsoft 365 calendar in their profile; appointments go both ways.',
      es: 'Cada persona conecta su calendario de Outlook o Microsoft 365 en su perfil; las citas van en los dos sentidos.',
    },
    needs: { en: 'An app registration in Microsoft Entra with calendar access.', es: 'Un registro de aplicación en Microsoft Entra con acceso al calendario.' },
    fields: [
      { key: 'clientId', label: { en: 'Application (client) ID', es: 'ID de aplicación (cliente)' }, kind: 'text', required: true },
      { key: 'clientSecret', label: { en: 'Client secret', es: 'Secreto de cliente' }, kind: 'secret', required: true },
      { key: 'tenant', label: { en: 'Tenant', es: 'Inquilino (tenant)' }, kind: 'text', help: { en: 'Leave empty for "common"', es: 'Vacío para "common"' } },
    ],
  },
  {
    key: 'meta',
    name: { en: 'Instagram and Facebook', es: 'Instagram y Facebook' },
    description: {
      en: 'Publish and schedule posts from the marketing library to the agency’s Instagram and Facebook page.',
      es: 'Publicar y programar posts desde la biblioteca de marketing en el Instagram y la página de Facebook de la agencia.',
    },
    needs: {
      en: 'A Meta Business app reviewed by Meta, the Facebook page ID, the Instagram business account ID and a page access token.',
      es: 'Una app de Meta Business revisada por Meta, el ID de la página de Facebook, el ID de la cuenta de Instagram profesional y un token de la página.',
    },
    fields: [
      { key: 'pageId', label: { en: 'Facebook page ID', es: 'ID de la página de Facebook' }, kind: 'text', required: true },
      { key: 'instagramAccountId', label: { en: 'Instagram business account ID', es: 'ID de la cuenta de Instagram profesional' }, kind: 'text', required: true },
      { key: 'pageAccessToken', label: { en: 'Page access token', es: 'Token de acceso de la página' }, kind: 'secret', required: true },
    ],
  },
];

export const integrationDefinition = (key: string) => INTEGRATIONS.find((i) => i.key === key);

/** What the admin sees: settings without the secrets, and whether each secret is set. */
export interface IntegrationView {
  key: IntegrationKey;
  enabled: boolean;
  configured: boolean;
  config: Record<string, string | string[]>;
  secretsSet: string[];
  lastRunAt: string | null;
  lastError: string | null;
  /** Per integration extras, such as the feed addresses. */
  info: Record<string, unknown>;
}

// ---------- document templates ----------

export const DOCUMENT_TEMPLATE_KINDS = ['listing_agreement', 'reservation', 'viewing_sheet', 'offer', 'other'] as const;
export type DocumentTemplateKind = (typeof DOCUMENT_TEMPLATE_KINDS)[number];
export const DOCUMENT_TEMPLATE_KIND_LABELS: Record<DocumentTemplateKind, Label> = {
  listing_agreement: { en: 'Listing agreement', es: 'Hoja de encargo' },
  reservation: { en: 'Reservation', es: 'Reserva' },
  viewing_sheet: { en: 'Viewing sheet', es: 'Hoja de visita' },
  offer: { en: 'Offer', es: 'Oferta' },
  other: { en: 'Other', es: 'Otro' },
};
/** Which record a template is filled from. */
export const TEMPLATE_CONTEXTS = ['property', 'deal', 'buyer', 'owner'] as const;
export type TemplateContext = (typeof TEMPLATE_CONTEXTS)[number];

/** Merge fields offered in the template editor, by the record the template is filled from. */
export const MERGE_FIELDS: Record<TemplateContext, { key: string; label: Label }[]> = {
  property: [
    { key: 'property.reference', label: { en: 'Reference', es: 'Referencia' } },
    { key: 'property.title', label: { en: 'Title', es: 'Título' } },
    { key: 'property.address', label: { en: 'Address', es: 'Dirección' } },
    { key: 'property.municipality', label: { en: 'Municipality', es: 'Municipio' } },
    { key: 'property.price', label: { en: 'Price', es: 'Precio' } },
    { key: 'property.cadastralReference', label: { en: 'Cadastral reference', es: 'Referencia catastral' } },
    { key: 'property.builtArea', label: { en: 'Built area', es: 'Superficie construida' } },
    { key: 'property.bedrooms', label: { en: 'Bedrooms', es: 'Dormitorios' } },
    { key: 'property.bathrooms', label: { en: 'Bathrooms', es: 'Baños' } },
    { key: 'owner.fullName', label: { en: 'Owner name', es: 'Nombre del propietario' } },
    { key: 'owner.address', label: { en: 'Owner address', es: 'Dirección del propietario' } },
    { key: 'owner.email', label: { en: 'Owner email', es: 'Email del propietario' } },
    { key: 'owner.phone', label: { en: 'Owner phone', es: 'Teléfono del propietario' } },
  ],
  deal: [
    { key: 'deal.agreedPrice', label: { en: 'Agreed price', es: 'Precio acordado' } },
    { key: 'deal.reservationDeposit', label: { en: 'Reservation deposit', es: 'Señal de reserva' } },
    { key: 'deal.reservationDate', label: { en: 'Reservation date', es: 'Fecha de reserva' } },
    { key: 'deal.arrasDeposit', label: { en: 'Arras deposit', es: 'Arras' } },
    { key: 'deal.completionDeadline', label: { en: 'Completion deadline', es: 'Fecha límite de escritura' } },
    { key: 'deal.deedDate', label: { en: 'Deed date', es: 'Fecha de escritura' } },
    { key: 'property.reference', label: { en: 'Property reference', es: 'Referencia del inmueble' } },
    { key: 'property.title', label: { en: 'Property title', es: 'Título del inmueble' } },
    { key: 'property.address', label: { en: 'Property address', es: 'Dirección del inmueble' } },
    { key: 'property.cadastralReference', label: { en: 'Cadastral reference', es: 'Referencia catastral' } },
    { key: 'buyer.fullName', label: { en: 'Buyer name', es: 'Nombre del comprador' } },
    { key: 'buyer.address', label: { en: 'Buyer address', es: 'Dirección del comprador' } },
    { key: 'buyer.email', label: { en: 'Buyer email', es: 'Email del comprador' } },
    { key: 'owner.fullName', label: { en: 'Owner name', es: 'Nombre del propietario' } },
  ],
  buyer: [
    { key: 'buyer.fullName', label: { en: 'Name', es: 'Nombre' } },
    { key: 'buyer.address', label: { en: 'Address', es: 'Dirección' } },
    { key: 'buyer.email', label: { en: 'Email', es: 'Email' } },
    { key: 'buyer.phone', label: { en: 'Phone', es: 'Teléfono' } },
  ],
  owner: [
    { key: 'owner.fullName', label: { en: 'Name', es: 'Nombre' } },
    { key: 'owner.address', label: { en: 'Address', es: 'Dirección' } },
    { key: 'owner.email', label: { en: 'Email', es: 'Email' } },
    { key: 'owner.phone', label: { en: 'Phone', es: 'Teléfono' } },
  ],
};
/** Custom fields can be used too, as {{buyer.custom.field_name}}. Fields every template can use: */
export const COMMON_MERGE_FIELDS: { key: string; label: Label }[] = [
  { key: 'agency.name', label: { en: 'Agency name', es: 'Nombre de la agencia' } },
  { key: 'agent.fullName', label: { en: 'Agent name', es: 'Nombre del agente' } },
  { key: 'agent.email', label: { en: 'Agent email', es: 'Email del agente' } },
  { key: 'today', label: { en: 'Today’s date', es: 'Fecha de hoy' } },
];

/** Replaces {{field}} with its value; a field with no value becomes a blank line to fill by hand. */
export const fillMergeFields = (body: string, values: Record<string, string | null | undefined>): string =>
  body.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_, key: string) => {
    const v = values[key];
    return v === null || v === undefined || v === '' ? '________________' : v;
  });

export interface DocumentTemplateView {
  id: string;
  name: string;
  kind: DocumentTemplateKind;
  context: TemplateContext;
  locale: 'en' | 'es';
  body: string;
  isActive: boolean;
  isSample: boolean;
  updatedAt: string;
}
