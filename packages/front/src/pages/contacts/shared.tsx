import { StatusIcon } from '@/components/status-options';
import { DEAL_CASCADE, type ContactObject } from '@realvilla/shared';
import { useI18n } from '../../i18n';
import { STAGE_COLOR_HEX } from '../../ui';
import { useDirectory, useLabels } from '../properties/shared';

export interface ContactRow {
  id: string;
  firstName: string;
  lastName: string;
  name: string;
  stage: string;
  responsibleUserId: string | null;
  tags: string[];
  visibility: 'full' | 'read' | 'limited';
  phone?: string | null;
  email?: string | null;
  leadSource?: string | null;
  contactedAt?: string | null;
  escalatedAt?: string | null;
  ownershipReview?: boolean;
  createdAt?: string;
  updatedAt?: string;
  maxBudget?: number | null;
  advisorUserId?: string | null;
  /** The next open task on the record, when the user may see it. */
  nextStep?: { title: string; dueAt: string | null; dueAllDay: boolean } | null;
}

export interface ContactDetail extends ContactRow, Record<string, unknown> {
  custom?: Record<string, unknown>;
  access: Record<string, 'none' | 'read' | 'edit'>;
  shares: { userId: string; access: 'view' | 'edit' }[];
  permissions: {
    edit: boolean;
    delete: boolean;
    assign: boolean;
    share?: boolean;
    handOver?: boolean;
    requestCollaboration?: boolean;
    merge: boolean;
    resolveReview: boolean;
  };
  collaborationRequests?: { id: string; requesterId: string; message: string; createdAt: string }[];
  myCollaborationRequest?: { id: string; createdAt: string } | null;
}

export interface DuplicateMatch {
  objectKey: ContactObject;
  id: string;
  name: string | null;
  stage: string;
  responsibleUserId: string | null;
  matchedOn: ('phone' | 'email' | 'name')[];
  canOpen: boolean;
  createdAt: string;
}

export interface Activity {
  id: string;
  type: string;
  occurredAt: string;
  userId: string | null;
  body: string;
  meta: Record<string, unknown>;
}

export const OBJECTS: Record<ContactObject, { path: string; api: string; one: [string, string]; many: [string, string] }> = {
  buyer: { path: '/buyers', api: '/contacts/buyers', one: ['Buyer', 'Comprador'], many: ['Buyers', 'Compradores'] },
  owner: { path: '/owners', api: '/contacts/owners', one: ['Owner', 'Propietario'], many: ['Owners', 'Propietarios'] },
};

export function useStages(object: ContactObject) {
  const labels = useLabels();
  const stages = labels.meta?.pipelines.find((p) => p.objectKey === object)?.stages ?? [];
  // Stages a deal moves this record into (the built-in rules plus any set in Settings, Pipelines), so the record
  // reaches them by starting a deal, never by hand. Same rule as the server's.
  const dealDriven = new Set<string>();
  for (const t of Object.values(DEAL_CASCADE)) if (t[object]) dealDriven.add(t[object]!);
  for (const s of labels.meta?.pipelines.find((p) => p.objectKey === 'deal')?.stages ?? []) if (s.cascade?.[object]) dealDriven.add(s.cascade[object]!);
  return { ...labels, stages, dealDriven, stage: (key: string) => stages.find((s) => s.key === key) };
}

export function StageBadge({ object, stage }: { object: ContactObject; stage: string }) {
  const { pick } = useI18n();
  const s = useStages(object).stage(stage);
  const color = STAGE_COLOR_HEX[s?.color ?? 'gray'] ?? '#8a8a8a';
  return (
    <span className="badge" style={{ background: `${color}1f`, color }}>
      <StatusIcon value={stage} stage={s} inherit />
      {s ? pick(s.labelEn, s.labelEs) : stage}
    </span>
  );
}

export function useAgentName() {
  const directory = useDirectory();
  return (id: string | null | undefined) => {
    if (!id) return '';
    const u = directory.data?.find((d) => d.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : '';
  };
}

/** Phone number as wa.me wants it: digits only, with the country code. */
export const waNumber = (phone: string | null | undefined) => {
  if (!phone) return null;
  let p = phone.replace(/[^\d+]/g, '');
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  if (!p.startsWith('+') && p.length === 9) p = `+34${p}`;
  const digits = p.replace(/\D/g, '');
  return digits.length >= 8 ? digits : null;
};

export const ACTIVITY_LABELS: Record<string, [string, string]> = {
  call: ['Call', 'Llamada'],
  whatsapp: ['WhatsApp', 'WhatsApp'],
  email: ['Email', 'Email'],
  meeting: ['Meeting', 'Reunión'],
  note: ['Note', 'Nota'],
  created: ['Added to the CRM', 'Añadido al CRM'],
  stage_changed: ['Stage changed', 'Cambio de etapa'],
  assigned: ['Agent changed', 'Cambio de agente'],
  website_form: ['Website form', 'Formulario web'],
  whatsapp_click: ['WhatsApp click on the website', 'Clic de WhatsApp en la web'],
  merged: ['Merged with a duplicate', 'Fusionado con un duplicado'],
  imported: ['Imported', 'Importado'],
  consent: ['Consent recorded', 'Consentimiento registrado'],
  portal_links_sent: ['Portal links sent', 'Enlaces de portales enviados'],
  property_linked: ['Property linked', 'Inmueble vinculado'],
  escalated: ['Not contacted in time', 'No contactado a tiempo'],
  appointment: ['Appointment', 'Cita'],
  viewing: ['Viewing booked', 'Visita programada'],
  viewing_report: ['Viewing report', 'Informe de visita'],
  task_done: ['Task done', 'Tarea hecha'],
  matches_sent: ['Properties sent', 'Inmuebles enviados'],
  document: ['Document added', 'Documento añadido'],
  deal: ['Deal', 'Operación'],
  offer: ['Offer', 'Oferta'],
  owner_report: ['Owner report sent', 'Informe al propietario enviado'],
  marketing: ['Marketing', 'Marketing'],
  shared: ['Shared with a colleague', 'Compartido con un compañero'],
  updated: ['Details changed', 'Datos cambiados'],
};

export const CONSENT_LABELS: Record<string, [string, string]> = {
  privacy: ['Privacy notice', 'Aviso de privacidad'],
  contact: ['May be contacted', 'Puede ser contactado'],
  marketing: ['Marketing', 'Marketing'],
  advisor: ['Share with the financial advisor', 'Compartir con el asesor financiero'],
  publish: ['Publish photos and address', 'Publicar fotos y dirección'],
};

export const CHANNEL_LABELS: Record<string, [string, string]> = {
  website_form: ['Website form', 'Formulario web'],
  email: ['Email', 'Email'],
  phone: ['Phone', 'Teléfono'],
  in_person: ['In person', 'En persona'],
  whatsapp: ['WhatsApp', 'WhatsApp'],
  paper: ['On paper', 'En papel'],
  import: ['Import', 'Importación'],
};

export const FORM_LABELS: Record<string, [string, string]> = {
  contact: ['Contact form', 'Formulario de contacto'],
  property_enquiry: ['Property enquiry', 'Consulta de inmueble'],
  valuation: ['Valuation request', 'Solicitud de valoración'],
  mortgage: ['Mortgage study', 'Estudio hipotecario'],
  offer: ['Offer', 'Oferta'],
};
