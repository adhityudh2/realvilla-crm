import type { Action, FieldAccess, ObjectKey, PermissionFlag, PublishMode, Scope, VisibilityMode } from '@realvilla/shared';

type Pair = [en: string, es: string];

export const OBJECT_LABELS: Record<ObjectKey, Pair> = {
  buyer: ['Buyers', 'Compradores'],
  owner: ['Owners', 'Propietarios'],
  property: ['Properties', 'Inmuebles'],
  deal: ['Deals', 'Operaciones'],
  document: ['Documents', 'Documentos'],
  task: ['Tasks', 'Tareas'],
  event: ['Calendar events', 'Eventos de agenda'],
  template: ['Templates', 'Plantillas'],
};

export const ACTION_LABELS: Record<Action, Pair> = {
  view: ['View', 'Ver'],
  create: ['Create', 'Crear'],
  edit: ['Edit', 'Editar'],
  delete: ['Delete', 'Eliminar'],
  export: ['Export', 'Exportar'],
  assign: ['Assign', 'Asignar'],
};

export const SCOPE_LABELS: Record<Scope, Pair> = {
  none: ['None', 'Nada'],
  own: ['Own', 'Propios'],
  assigned: ['Own + assigned', 'Propios + asignados'],
  all: ['All', 'Todos'],
};

export const FIELD_ACCESS_LABELS: Record<FieldAccess, Pair> = {
  none: ['Hidden', 'Oculto'],
  read: ['Read only', 'Solo lectura'],
  edit: ['Can edit', 'Puede editar'],
};

export const VISIBILITY_LABELS: Record<VisibilityMode, [en: string, es: string, hintEn: string, hintEs: string]> = {
  private: ['Private', 'Privado', 'Agents see only their own buyers and owners.', 'Los agentes solo ven sus propios compradores y propietarios.'],
  limited: ['Limited', 'Limitado', 'Agents see that a colleague’s contact exists (name and agent), not the details.', 'Los agentes ven que el contacto de un compañero existe (nombre y agente), sin los detalles.'],
  open: ['Open', 'Abierto', 'Agents can read colleagues’ contacts, except sensitive fields.', 'Los agentes pueden leer los contactos de sus compañeros, salvo los campos sensibles.'],
};

export const PUBLISH_LABELS: Record<PublishMode, Pair> = {
  direct: ['Publish directly', 'Publica directamente'],
  approval: ['Sends for approval', 'Envía a aprobación'],
  none: ['Cannot publish', 'No puede publicar'],
};

export const FLAG_LABELS: Record<PermissionFlag, Pair> = {
  'users.manage': ['Manage users', 'Gestionar usuarios'],
  'roles.manage': ['Manage roles and permissions', 'Gestionar roles y permisos'],
  'settings.manage': ['Manage agency settings, pipelines and lists', 'Gestionar ajustes, embudos y listas'],
  'records.reassign': ['Reassign records between agents', 'Reasignar registros entre agentes'],
  'records.bulk_export': ['Bulk export', 'Exportación masiva'],
  'records.hard_delete': ['Delete permanently', 'Eliminar definitivamente'],
  'audit.read': ['Read the activity log', 'Ver el registro de actividad'],
  'website.publish': ['Approve website publishing', 'Aprobar publicaciones en la web'],
  'templates.brand_edit': ['Edit brand templates', 'Editar plantillas de marca'],
  'dashboard.agency': ['See the agency dashboard', 'Ver el panel de la agencia'],
};

/** Labels for the fixed options of deal fields. */
export const OPTION_LABELS: Record<string, Pair> = {
  not_needed: ['No mortgage', 'Sin hipoteca'],
  not_started: ['Not started', 'Sin empezar'],
  in_study: ['In study', 'En estudio'],
  pre_approved: ['Pre-approved', 'Preaprobada'],
  applied: ['Applied', 'Solicitada'],
  appraisal: ['Appraisal', 'Tasación'],
  approved: ['Approved', 'Aprobada'],
  refused: ['Refused', 'Denegada'],
  penitenciales: ['Penitenciales (either side may withdraw)', 'Penitenciales (desistimiento)'],
  confirmatorias: ['Confirmatorias', 'Confirmatorias'],
  penales: ['Penales', 'Penales'],
  none: ['Nothing to settle', 'Nada que liquidar'],
  refunded: ['Refunded to the buyer', 'Devuelta al comprador'],
  kept_by_seller: ['Kept by the seller', 'Se la queda el vendedor'],
  doubled_to_buyer: ['Seller pays back double', 'El vendedor devuelve el doble'],
  split: ['Shared', 'Repartida'],
  pending: ['Not decided yet', 'Pendiente de decidir'],
  percentage: ['Percentage of the price', 'Porcentaje del precio'],
  fixed: ['Fixed amount', 'Importe fijo'],
  expected: ['Expected', 'Prevista'],
  invoiced: ['Invoiced', 'Facturada'],
  received: ['Received', 'Cobrada'],
  draft: ['Draft', 'Borrador'],
  sent_for_signature: ['Sent for signature', 'Enviado a firmar'],
  signed: ['Signed', 'Firmado'],
  expired: ['Expired', 'Caducado'],
  // Languages, contact channels and urgency (B31)
  es: ['Spanish', 'Español'],
  en: ['English', 'Inglés'],
  fr: ['French', 'Francés'],
  de: ['German', 'Alemán'],
  it: ['Italian', 'Italiano'],
  nl: ['Dutch', 'Neerlandés'],
  ru: ['Russian', 'Ruso'],
  sv: ['Swedish', 'Sueco'],
  no: ['Norwegian', 'Noruego'],
  da: ['Danish', 'Danés'],
  fi: ['Finnish', 'Finés'],
  pl: ['Polish', 'Polaco'],
  pt: ['Portuguese', 'Portugués'],
  other: ['Other', 'Otro'],
  phone: ['Phone call', 'Llamada'],
  whatsapp: ['WhatsApp', 'WhatsApp'],
  email: ['Email', 'Email'],
  low: ['Low', 'Baja'],
  medium: ['Medium', 'Media'],
  high: ['High', 'Alta'],
};

/** Stage colours as people name them. */
export const COLOR_LABELS: Record<string, Pair> = {
  gray: ['Gray', 'Gris'],
  red: ['Red', 'Rojo'],
  orange: ['Orange', 'Naranja'],
  amber: ['Amber', 'Ámbar'],
  green: ['Green', 'Verde'],
  teal: ['Teal', 'Verde azulado'],
  cyan: ['Cyan', 'Cian'],
  sky: ['Sky blue', 'Celeste'],
  blue: ['Blue', 'Azul'],
  indigo: ['Indigo', 'Índigo'],
  violet: ['Violet', 'Violeta'],
  pink: ['Pink', 'Rosa'],
};

