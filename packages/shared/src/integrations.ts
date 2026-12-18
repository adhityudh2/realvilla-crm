/**
 * Integrations the main admin switches on and manages in Settings, Agency integrations (brief: "Integrations included").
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
  /** A long value, such as a private key: shown as a text box. */
  multiline?: boolean;
  /** Shown, and required when marked so, only while another setting has this value. */
  when?: { field: string; value: string };
}

export interface IntegrationDefinition {
  key: IntegrationKey;
  name: Label;
  description: Label;
  /** What the agency needs from the provider before it can be switched on. */
  needs: Label;
  fields: IntegrationField[];
  /**
   * agency: one setting for the whole agency. user_accounts: the agency's app, set up once, through which each
   * person connects their own account with one button in Settings, My connections.
   */
  scope?: 'agency' | 'user_accounts';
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
      en: 'Send a document for signature from its record; the signed copy comes back to the documents library as a new version.',
      es: 'Enviar un documento a firmar desde su ficha; la copia firmada vuelve a la biblioteca de documentos como versión nueva.',
    },
    needs: {
      en: 'An account with Signaturit (its API token) or DocuSign (an app with JWT access: integration key, user ID, account ID and an RSA private key, with consent given once by that user).',
      es: 'Una cuenta en Signaturit (su token de API) o en DocuSign (una app con acceso JWT: integration key, ID de usuario, ID de cuenta y una clave privada RSA, con el consentimiento dado una vez por ese usuario).',
    },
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
      { key: 'apiKey', label: { en: 'API token', es: 'Token de API' }, kind: 'secret', required: true, when: { field: 'provider', value: 'signaturit' } },
      { key: 'integrationKey', label: { en: 'Integration key', es: 'Integration key' }, kind: 'text', required: true, when: { field: 'provider', value: 'docusign' } },
      { key: 'userId', label: { en: 'User ID (who sends)', es: 'ID de usuario (quien envía)' }, kind: 'text', required: true, when: { field: 'provider', value: 'docusign' } },
      { key: 'accountId', label: { en: 'Account ID', es: 'ID de cuenta' }, kind: 'text', required: true, when: { field: 'provider', value: 'docusign' } },
      { key: 'privateKey', label: { en: 'RSA private key', es: 'Clave privada RSA' }, kind: 'secret', multiline: true, required: true, when: { field: 'provider', value: 'docusign' } },
    ],
  },
  {
    key: 'whatsapp',
    name: { en: 'WhatsApp Business', es: 'WhatsApp Business' },
    description: {
      en: 'Every WhatsApp conversation with the agency number, read and answered in the CRM under WhatsApp, plus viewing reminders and new listing alerts through the official WhatsApp Business API. A message from an unknown number becomes a new buyer lead. Click-to-chat works without it.',
      es: 'Todas las conversaciones de WhatsApp con el número de la agencia, leídas y respondidas en el CRM en WhatsApp, además de recordatorios de visita y avisos de nuevo inmueble por la API oficial de WhatsApp Business. Un mensaje de un número desconocido crea un lead de comprador. El chat con un clic funciona sin ella.',
    },
    needs: {
      en: 'A WhatsApp Business account in Meta Business, the phone number ID, a permanent access token, the app secret and approved message templates. Viewing reminder: {{1}} name, {{2}} date and time, {{3}} place. New listing: {{1}} name, {{2}} the home, {{3}} price, {{4}} link.',
      es: 'Una cuenta de WhatsApp Business en Meta Business, el ID del número, un token de acceso permanente, el secreto de la app y plantillas aprobadas. Recordatorio de visita: {{1}} nombre, {{2}} fecha y hora, {{3}} lugar. Nuevo inmueble: {{1}} nombre, {{2}} el inmueble, {{3}} precio, {{4}} enlace.',
    },
    fields: [
      { key: 'phoneNumberId', label: { en: 'Phone number ID', es: 'ID del número de teléfono' }, kind: 'text', required: true },
      { key: 'accessToken', label: { en: 'Access token', es: 'Token de acceso' }, kind: 'secret', required: true },
      { key: 'appSecret', label: { en: 'App secret', es: 'Secreto de la app' }, kind: 'secret', required: true, help: { en: 'Used to check that replies really come from WhatsApp', es: 'Sirve para comprobar que las respuestas vienen de WhatsApp' } },
      { key: 'viewingReminderTemplate', label: { en: 'Template for viewing reminders', es: 'Plantilla del recordatorio de visita' }, kind: 'text', help: { en: 'Empty: no reminders', es: 'Vacío: sin recordatorios' } },
      { key: 'reminderHours', label: { en: 'Hours before the viewing', es: 'Horas antes de la visita' }, kind: 'text', help: { en: 'For example 24', es: 'Por ejemplo 24' } },
      { key: 'newListingTemplate', label: { en: 'Template for new listing alerts', es: 'Plantilla del aviso de nuevo inmueble' }, kind: 'text', help: { en: 'Empty: no alerts', es: 'Vacío: sin avisos' } },
      { key: 'templateLanguage', label: { en: 'Template language code', es: 'Código de idioma de las plantillas' }, kind: 'text', required: true, help: { en: 'For example es or en', es: 'Por ejemplo es o en' } },
      {
        key: 'followUpTemplate',
        label: { en: 'Template to write again after 24 hours', es: 'Plantilla para volver a escribir pasadas 24 horas' },
        kind: 'text',
        help: { en: '{{1}} the person’s name. Empty: after 24 hours of silence the inbox can only wait for them to write', es: '{{1}} el nombre de la persona. Vacío: pasadas 24 horas sin mensajes, el buzón solo puede esperar a que escriban' },
      },
    ],
  },
  {
    key: 'google_calendar',
    scope: 'user_accounts',
    name: { en: 'Google app for calendars', es: 'App de Google para calendarios' },
    description: {
      en: 'Set up once for the agency. Then each person presses Connect in My connections and picks their Google account; appointments go both ways.',
      es: 'Se configura una vez para la agencia. Después cada persona pulsa Conectar en Mis conexiones y elige su cuenta de Google; las citas van en los dos sentidos.',
    },
    needs: {
      en: 'An OAuth client (web application) in Google Cloud with the Calendar API switched on, and the return address shown here added to it. While the app is in testing, only the test users added in Google can connect.',
      es: 'Un cliente OAuth (aplicación web) en Google Cloud con la API de Calendar activada, y la dirección de vuelta que se muestra aquí añadida a él. Mientras la app esté en pruebas, solo pueden conectar los usuarios de prueba añadidos en Google.',
    },
    fields: [
      { key: 'clientId', label: { en: 'Client ID', es: 'ID de cliente' }, kind: 'text', required: true },
      { key: 'clientSecret', label: { en: 'Client secret', es: 'Secreto de cliente' }, kind: 'secret', required: true },
    ],
  },
  {
    key: 'outlook_calendar',
    scope: 'user_accounts',
    name: { en: 'Microsoft app for calendars', es: 'App de Microsoft para calendarios' },
    description: {
      en: 'Set up once for the agency. Then each person presses Connect in My connections and picks their Outlook or Microsoft 365 account; appointments go both ways.',
      es: 'Se configura una vez para la agencia. Después cada persona pulsa Conectar en Mis conexiones y elige su cuenta de Outlook o Microsoft 365; las citas van en los dos sentidos.',
    },
    needs: {
      en: 'An app registration in Microsoft Entra with the delegated permissions Calendars.ReadWrite, User.Read and offline_access, a client secret, and the return address shown here added as a web redirect.',
      es: 'Un registro de aplicación en Microsoft Entra con los permisos delegados Calendars.ReadWrite, User.Read y offline_access, un secreto de cliente, y la dirección de vuelta que se muestra aquí añadida como redirección web.',
    },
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
      en: 'A Meta Business app of the agency, the Facebook page ID, the Instagram business account ID and a page access token. No Meta review is needed while it only posts to the agency’s own page and account.',
      es: 'Una app de Meta Business de la agencia, el ID de la página de Facebook, el ID de la cuenta de Instagram profesional y un token de la página. No hace falta la revisión de Meta mientras solo publique en la página y la cuenta de la propia agencia.',
    },
    fields: [
      { key: 'pageId', label: { en: 'Facebook page ID', es: 'ID de la página de Facebook' }, kind: 'text', required: true },
      { key: 'instagramAccountId', label: { en: 'Instagram business account ID', es: 'ID de la cuenta de Instagram profesional' }, kind: 'text', required: true },
      { key: 'pageAccessToken', label: { en: 'Page access token', es: 'Token de acceso de la página' }, kind: 'secret', required: true },
    ],
  },
];

/** Where each key comes from and what to do after saving, shown in Settings, Agency integrations. */
export const INTEGRATION_STEPS: Record<IntegrationKey, Label[]> = {
  portal_feeds: [
    { en: 'Tick the portals the agency works with and save. The CRM makes one private feed address for each, shown below under Feed addresses. No key from the portal is needed: the address is the key.', es: 'Marca los portales con los que trabaja la agencia y guarda. El CRM crea una dirección de feed privada para cada uno, abajo en Direcciones de los feeds. No hace falta ninguna clave del portal: la dirección es la clave.' },
    { en: 'Ask each portal for a feed import (XML) and give them their address. The feed is in the Kyero v3 format, which Kyero and thinkSPAIN read directly. Idealista, Fotocasa, Habitaclia and Pisos.com may ask for their own format or a partner tool, so ask their sales team before signing.', es: 'Pide a cada portal una importación por feed (XML) y dales su dirección. El feed va en formato Kyero v3, que Kyero y thinkSPAIN leen directamente. Idealista, Fotocasa, Habitaclia y Pisos.com pueden pedir su propio formato o una herramienta de un socio, así que pregunta a su equipo comercial antes de firmar.' },
    { en: 'On each property, open Property portals and tick where it should appear. A listing goes out when it is available or reserved, has a price and has its operation (sale or rental) set.', es: 'En cada inmueble, abre Portales inmobiliarios y marca dónde debe salir. Un inmueble sale cuando está disponible o reservado, tiene precio y tiene la operación (venta o alquiler) indicada.' },
    { en: 'The portal reads the address on its own, usually once a day, so a change shows there the next time it reads. The province each portal asks for is taken from the municipality, so there is nothing to type. Make new addresses cancels the old ones if an address leaks.', es: 'El portal lee la dirección por su cuenta, normalmente una vez al día, así que un cambio aparece la próxima vez que la lee. La provincia que piden los portales sale del municipio, así que no hay que escribirla. Crear direcciones nuevas anula las anteriores si una dirección se filtra.' },
  ],
  document_templates: [
    { en: 'No key is needed. Write or paste the texts in Manage the templates, with the fields to fill from the record.', es: 'No hace falta ninguna clave. Escribe o pega los textos en Gestionar las plantillas, con los campos que se rellenan desde la ficha.' },
  ],
  esignature: [
    { en: 'Signaturit: in the Signaturit account, create an API access token (or ask Signaturit support for one) and paste it as API token. A sandbox token goes with Mode Test, a live token with Mode Live.', es: 'Signaturit: en la cuenta de Signaturit, crea un token de acceso a la API (o pídelo al soporte de Signaturit) y pégalo en Token de API. Un token de sandbox va con Modo Pruebas y uno real con Modo Real.' },
    { en: 'DocuSign: in DocuSign, open Settings, Apps and Keys. Add an app and copy its Integration key, then copy the User ID and the API Account ID shown on that page.', es: 'DocuSign: en DocuSign, abre Settings, Apps and Keys. Añade una app y copia su Integration key, y después el User ID y el API Account ID que aparecen en esa página.' },
    { en: 'DocuSign: in that app, generate an RSA key pair and paste the private key here. The user whose ID you entered gives consent once, the first time the CRM sends; Test connection says if that is still missing.', es: 'DocuSign: en esa app, genera un par de claves RSA y pega aquí la clave privada. El usuario cuyo ID has puesto da su consentimiento una vez, la primera vez que el CRM envía; Probar conexión avisa si todavía falta.' },
  ],
  whatsapp: [
    { en: 'In Meta Business (business.facebook.com), open or create a Meta app with the WhatsApp product. No Meta review is needed, because the app only uses the agency’s own WhatsApp account. Once a number is on the API, the WhatsApp app on the phone can no longer use it.', es: 'En Meta Business (business.facebook.com), abre o crea una app de Meta con el producto WhatsApp. No hace falta la revisión de Meta, porque la app solo usa la cuenta de WhatsApp de la propia agencia. Cuando un número pasa a la API, la app de WhatsApp del móvil ya no puede usarlo.' },
    { en: 'Meta gives a free test number first, which can only write to up to 5 numbers you add as recipients: use it to try the CRM. For real clients, add the agency number in WhatsApp Manager, confirm it with the code Meta sends, and add a payment method there for template messages.', es: 'Meta da primero un número de prueba gratuito, que solo puede escribir a un máximo de 5 números que añadas como destinatarios: úsalo para probar el CRM. Para clientes reales, añade el número de la agencia en WhatsApp Manager, confírmalo con el código que envía Meta y añade allí un método de pago para los mensajes con plantilla.' },
    { en: 'In the app, WhatsApp, API Setup: copy the Phone number ID. In the app settings, Basic: copy the App secret.', es: 'En la app, WhatsApp, API Setup: copia el Phone number ID. En la configuración de la app, Básica: copia el Secreto de la app.' },
    { en: 'For a token that does not expire: in Business settings, System users, add a system user with access to the app and the WhatsApp account, then Generate token with whatsapp_business_messaging and whatsapp_business_management.', es: 'Para un token que no caduca: en Configuración del negocio, Usuarios del sistema, añade un usuario del sistema con acceso a la app y a la cuenta de WhatsApp, y pulsa Generar token con whatsapp_business_messaging y whatsapp_business_management.' },
    { en: 'In WhatsApp Manager, Message templates, create the templates for reminders, new listings and following up, wait for Meta to approve them, and type their exact names here.', es: 'En WhatsApp Manager, Plantillas de mensajes, crea las plantillas de recordatorio, nuevo inmueble y seguimiento, espera a que Meta las apruebe y escribe aquí su nombre exacto.' },
    { en: "Save and switch it on, then set the callback address and verify token shown below in the app's WhatsApp configuration. From then on every conversation is in the CRM under WhatsApp.", es: 'Guarda y actívala, y pon la dirección de callback y el token de verificación de abajo en la configuración de WhatsApp de la app. Desde ese momento todas las conversaciones están en el CRM, en WhatsApp.' },
  ],
  google_calendar: [
    { en: 'In Google Cloud (console.cloud.google.com), create a project and switch on the Google Calendar API.', es: 'En Google Cloud (console.cloud.google.com), crea un proyecto y activa la API de Google Calendar.' },
    { en: "Set up the OAuth consent screen. While it is in testing, add the team's Google accounts as test users, or publish it.", es: 'Configura la pantalla de consentimiento OAuth. Mientras esté en pruebas, añade las cuentas de Google del equipo como usuarios de prueba, o publícala.' },
    { en: 'In Credentials, create an OAuth client ID of type Web application, add the return address shown below, and copy its Client ID and Client secret here.', es: 'En Credenciales, crea un ID de cliente OAuth de tipo Aplicación web, añade la dirección de vuelta de abajo y copia aquí su ID de cliente y su secreto.' },
  ],
  outlook_calendar: [
    { en: 'In Microsoft Entra (entra.microsoft.com), App registrations, New registration. Add the return address shown below as a Web redirect URI.', es: 'En Microsoft Entra (entra.microsoft.com), Registros de aplicaciones, Nuevo registro. Añade la dirección de vuelta de abajo como URI de redirección Web.' },
    { en: 'In API permissions, add the Microsoft Graph delegated permissions Calendars.ReadWrite, User.Read and offline_access.', es: 'En Permisos de API, añade los permisos delegados de Microsoft Graph Calendars.ReadWrite, User.Read y offline_access.' },
    { en: 'In Certificates and secrets, make a New client secret and copy its Value here. Copy the Application (client) ID from Overview; the tenant only if the app is for your organisation alone.', es: 'En Certificados y secretos, crea un Nuevo secreto de cliente y copia aquí su Valor. Copia el ID de aplicación (cliente) de Información general; el tenant solo si la app es solo para tu organización.' },
  ],
  meta: [
    { en: "In Meta for Developers (developers.facebook.com), create a Business app with Facebook Login and the Instagram API, and link the agency's Facebook page and Instagram professional account.", es: 'En Meta for Developers (developers.facebook.com), crea una app de tipo Negocio con Facebook Login y la API de Instagram, y vincula la página de Facebook y la cuenta profesional de Instagram de la agencia.' },
    { en: 'Use the permissions pages_manage_posts, pages_read_engagement, instagram_basic and instagram_content_publish with the standard access the app already has. No Meta review is needed, because the app only posts to the agency’s own page and account. The page and the Instagram account must belong to the same Meta Business as the app.', es: 'Usa los permisos pages_manage_posts, pages_read_engagement, instagram_basic e instagram_content_publish con el acceso estándar que la app ya tiene. No hace falta la revisión de Meta, porque la app solo publica en la página y la cuenta de la propia agencia. La página y la cuenta de Instagram deben pertenecer al mismo Meta Business que la app.' },
    { en: 'Copy the Facebook page ID (page settings, About) and the Instagram professional account ID (Meta Business settings, Instagram accounts), and a page access token that does not expire, made with a system user in Business settings.', es: 'Copia el ID de la página de Facebook (ajustes de la página, Información) y el ID de la cuenta profesional de Instagram (configuración de Meta Business, Cuentas de Instagram), y un token de la página que no caduque, creado con un usuario del sistema en Configuración del negocio.' },
  ],
};

export const integrationDefinition = (key: string) => INTEGRATIONS.find((i) => i.key === key);

/**
 * A value that only holds a place, such as "demo-placeholder" or "changeme". It never counts as a real
 * key, so an integration filled with one stays off for everyone (audit B42).
 */
export function looksLikePlaceholder(v: unknown): boolean {
  const s = String(v ?? '').trim();
  if (!s) return false;
  return /placeholder|changeme|change[-_ ]me|^demo([-_ ]|$)|^dummy|^fake|your[-_ ]?(api[-_ ]?)?(key|token|secret|id)|^x{4,}$|^<.*>$/i.test(s);
}

/** What the admin sees: settings without the secrets, and whether each secret is set. */
export interface IntegrationView {
  key: IntegrationKey;
  enabled: boolean;
  configured: boolean;
  config: Record<string, string | string[]>;
  secretsSet: string[];
  lastRunAt: string | null;
  lastError: string | null;
  /** When an admin last pressed "Test connection", and what failed then (null when it passed). */
  testedAt: string | null;
  testError: string | null;
  /** Per integration extras, such as the feed addresses. */
  info: Record<string, unknown>;
}

/** Whether a field applies, given the other settings. */
export const fieldApplies = (f: IntegrationField, config: Record<string, unknown>): boolean => !f.when || config[f.when.field] === f.when.value;

/** What everyone signed in may know about the integrations, to show or hide buttons. */
export interface IntegrationsAvailable {
  portals: string[];
  esignature: boolean;
  whatsappAlerts: boolean;
  /** The WhatsApp inbox: conversations read and answered in the CRM. */
  whatsappInbox: boolean;
  /** The calendar services each person can connect in their profile. */
  calendars: CalendarProvider[];
  /** Instagram and Facebook publishing from the marketing library. */
  socialPublishing: boolean;
}

// ---------- calendar sync ----------

export const CALENDAR_PROVIDERS = ['google', 'outlook'] as const;
export type CalendarProvider = (typeof CALENDAR_PROVIDERS)[number];
export const CALENDAR_PROVIDER_INTEGRATION: Record<CalendarProvider, IntegrationKey> = { google: 'google_calendar', outlook: 'outlook_calendar' };
export const CALENDAR_PROVIDER_NAMES: Record<CalendarProvider, string> = { google: 'Google Calendar', outlook: 'Outlook' };

export interface CalendarConnectionView {
  provider: CalendarProvider;
  accountEmail: string;
  status: 'active' | 'error';
  lastSyncAt: string | null;
  lastError: string | null;
  connectedAt: string;
}

// ---------- e-signature ----------

export const SIGNATURE_STATUSES = ['sent', 'completed', 'declined', 'expired', 'cancelled', 'error'] as const;
export type SignatureStatus = (typeof SIGNATURE_STATUSES)[number];
export const SIGNATURE_STATUS_LABELS: Record<SignatureStatus, Label> = {
  sent: { en: 'Waiting for signatures', es: 'Pendiente de firmas' },
  completed: { en: 'Signed', es: 'Firmado' },
  declined: { en: 'Declined', es: 'Rechazado' },
  expired: { en: 'Expired', es: 'Caducado' },
  cancelled: { en: 'Cancelled', es: 'Cancelado' },
  error: { en: 'Error', es: 'Error' },
};
export type SignerStatus = 'pending' | 'signed' | 'declined';
export interface SignatureSigner {
  name: string;
  email: string;
  status: SignerStatus;
}
export interface SignatureRequestView {
  id: string;
  documentId: string;
  documentVersion: number;
  provider: EsignProvider;
  status: SignatureStatus;
  signers: SignatureSigner[];
  sentById: string | null;
  sentAt: string;
  completedAt: string | null;
  signedVersion: number | null;
  lastError: string | null;
}

// ---------- WhatsApp ----------

export type WhatsappPurpose = 'viewing_reminder' | 'new_listing';
export interface WhatsappAlertResult {
  buyerId: string;
  name: string;
  /** sent, or why it was not sent. */
  result: 'sent' | 'no_number' | 'no_consent' | 'opted_out' | 'already_sent' | 'no_access' | 'failed';
}

/** WhatsApp lets a business write freely only within 24 hours of the person's last message; after that, only approved templates. */
export const WHATSAPP_WINDOW_HOURS = 24;
export type WhatsappChatKind = 'text' | 'image' | 'audio' | 'video' | 'document' | 'sticker' | 'location' | 'contacts' | 'template' | 'reaction' | 'other';
export interface WhatsappChatMessageView {
  id: string;
  direction: 'in' | 'out';
  kind: WhatsappChatKind;
  body: string;
  /** A photo, voice note, video or file kept in the CRM. */
  hasFile: boolean;
  mimeType: string | null;
  fileName: string | null;
  /** received, sending, sent, delivered, read or failed. */
  status: string;
  error: string | null;
  sentById: string | null;
  at: string;
}
export interface WhatsappConversationView {
  number: string;
  /** The name WhatsApp gives for the person, from their profile. */
  profileName: string | null;
  contact: { objectKey: 'buyer' | 'owner'; id: string; name: string; responsibleUserId: string | null } | null;
  lastMessage: { direction: 'in' | 'out'; kind: WhatsappChatKind; body: string; at: string };
  unread: number;
  /** Until when a free reply can be sent; null when the person has not written in the last 24 hours. */
  replyUntil: string | null;
}
export interface WhatsappThreadView {
  conversation: WhatsappConversationView;
  messages: WhatsappChatMessageView[];
  /** Whether a template to restart the conversation is set in Settings. */
  canFollowUp: boolean;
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

// ---------- Instagram and Facebook publishing ----------

export const SOCIAL_NETWORKS = ['instagram', 'facebook'] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];
export const SOCIAL_NETWORK_NAMES: Record<SocialNetwork, string> = { instagram: 'Instagram', facebook: 'Facebook' };

export const SOCIAL_POST_STATUSES = ['scheduled', 'publishing', 'published', 'failed', 'cancelled'] as const;
export type SocialPostStatus = (typeof SOCIAL_POST_STATUSES)[number];
export const SOCIAL_POST_STATUS_LABELS: Record<SocialPostStatus, { en: string; es: string }> = {
  scheduled: { en: 'Scheduled', es: 'Programado' },
  publishing: { en: 'Publishing', es: 'Publicando' },
  published: { en: 'Published', es: 'Publicado' },
  failed: { en: 'Failed', es: 'Falló' },
  cancelled: { en: 'Cancelled', es: 'Cancelado' },
};

/** Where each picture format can go. A story goes to Instagram and Facebook page stories; PDFs go nowhere. */
export function socialNetworksFor(format: string): SocialNetwork[] {
  if (format === 'story') return ['instagram', 'facebook'];
  if (format === 'ig_square' || format === 'ig_portrait' || format === 'ig_carousel' || format === 'fb_post') return ['instagram', 'facebook'];
  return [];
}

/** Captions longer than this are refused by Instagram. */
export const SOCIAL_CAPTION_MAX = 2200;
/** How far ahead a post can be scheduled. */
export const SOCIAL_SCHEDULE_MAX_DAYS = 75;

export interface SocialPostView {
  id: string;
  setId: string;
  propertyId: string;
  propertyReference: string;
  title: string;
  format: string;
  network: SocialNetwork;
  caption: string;
  scheduledAt: string;
  status: SocialPostStatus;
  permalink: string | null;
  error: string | null;
  publishedAt: string | null;
  createdByName: string;
  createdAt: string;
}
