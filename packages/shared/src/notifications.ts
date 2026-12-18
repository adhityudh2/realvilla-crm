/**
 * Groups of in-app notifications that each person can turn off for themselves in their profile.
 * A type missing from every group (such as a broken calendar connection) is always sent.
 */
export const NOTIFICATION_GROUPS = [
  { key: 'leads', en: 'New and returning leads', es: 'Leads nuevos y que vuelven', types: ['new_lead', 'lead_returned', 'lead_uncontacted'] },
  {
    key: 'records',
    en: 'Contacts assigned or shared with you',
    es: 'Contactos asignados o compartidos contigo',
    types: ['assigned', 'record_shared', 'ownership_review', 'advisor_assigned', 'advisor_update', 'collaborator_joined', 'collaboration_requested', 'collaboration_approved', 'collaboration_declined'],
  },
  { key: 'whatsapp', en: 'WhatsApp messages from your clients', es: 'Mensajes de WhatsApp de tus clientes', types: ['whatsapp_message'] },
  { key: 'comments', en: 'Mentions and team comments', es: 'Menciones y comentarios del equipo', types: ['mention', 'comment'] },
  { key: 'tasks', en: 'Tasks', es: 'Tareas', types: ['task_assigned', 'task_done'] },
  { key: 'calendar', en: 'Appointments and visit reports', es: 'Citas e informes de visita', types: ['event', 'event_created', 'event_updated', 'event_cancelled', 'event_moved', 'viewing_report_due'] },
  { key: 'deals', en: 'Deals', es: 'Operaciones', types: ['deal_stage', 'deal_updated'] },
  { key: 'documents', en: 'Signatures and expiring documents', es: 'Firmas y documentos que caducan', types: ['signature', 'document_expiring', 'exclusivity_expiring'] },
  { key: 'matching', en: 'Matches and properties without visits', es: 'Coincidencias e inmuebles sin visitas', types: ['match_new_listing', 'property_no_viewing'] },
  { key: 'marketing', en: 'Marketing approvals and posts', es: 'Aprobaciones y publicaciones de marketing', types: ['marketing', 'marketing_approval', 'marketing_review'] },
] as const;

export type NotificationGroupKey = (typeof NOTIFICATION_GROUPS)[number]['key'];

export const NOTIFICATION_GROUP_KEYS = NOTIFICATION_GROUPS.map((g) => g.key) as NotificationGroupKey[];

/** The group a notification type belongs to; event_* types all count as calendar. */
export function notificationGroup(type: string): NotificationGroupKey | null {
  for (const g of NOTIFICATION_GROUPS) if ((g.types as readonly string[]).includes(type)) return g.key;
  if (type.startsWith('event_')) return 'calendar';
  return null;
}
