import { TeamMembers, type TeamRole } from '@/components/team-members';
import { useAppointmentLinks } from './appointment-links';
import { statusOption, StatusIcon } from '@/components/status-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_LISTS,
  TASK_PRIORITIES,
  TASK_RECURRENCES,
  VIEWING_EVENT_TYPE,
  VIEWING_OUTCOMES,
  type EventStatus,
  type TaskPriority,
  type TaskRecurrence,
  type ViewingOutcome,
  type WorkLinkObject,
  type ObjectKey,
} from '@realvilla/shared';
import { agencyTimeZone } from '../../i18n';
import { fromWallTime, parseWallInput, wallInput, wallTime, wallYmd } from '@/lib/zone';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BriefcaseBusinessIcon, HomeIcon, KeyRoundIcon, PlusIcon, Repeat2Icon, UserIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { api, ApiError } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { Avatar, ErrorAlert, Field, Modal, useToast } from '../../ui';
import { DateField, DateTimeField } from '../../components/date-field';
import { listIcon } from '../../components/list-options';
import { colorFor, userOption, RecordPicker, type PickResult } from '../../components/record-select';
import { MultiSelectField, Segmented, SelectField, StarRating } from '../../components/select-field';
import { waNumber } from '../contacts/shared';
import { useDirectory, useLabels, useMeta } from '../properties/shared';

// ---------- types ----------

export interface LinkLabel {
  id: string;
  name: string;
  reference?: string;
  address?: string;
  municipality?: string | null;
}

export interface CalEvent {
  id: string;
  type: string;
  title: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  location: string;
  notes: string;
  userId: string;
  attendeeUserIds: string[];
  propertyId: string | null;
  buyerIds: string[];
  ownerId: string | null;
  status: EventStatus;
  report: { buyerId: string; outcome: ViewingOutcome; rating?: number | null; comment?: string }[] | null;
  reportNotes: string;
  reportedAt: string | null;
  property: LinkLabel | null;
  buyers: LinkLabel[];
  owner: LinkLabel | null;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  dueAt: string | null;
  dueAllDay: boolean;
  priority: TaskPriority;
  status: 'open' | 'done' | 'cancelled';
  assigneeId: string;
  assigneeName: string;
  createdById: string | null;
  createdByName: string;
  completedAt: string | null;
  completedByName: string;
  objectKey: WorkLinkObject | null;
  recordId: string | null;
  eventId: string | null;
  recurrence: TaskRecurrence;
  automationKey: string | null;
  record: LinkLabel | null;
  overdue: boolean;
}

export interface Clash {
  id: string;
  title: string;
  type: string;
  startAt: string;
  endAt: string;
  userName: string;
  reason: 'person' | 'property';
}

export const RECORD_PATH: Record<WorkLinkObject, string> = { buyer: '/buyers', owner: '/owners', property: '/properties', deal: '/deals' };

export const OUTCOME_LABELS: Record<ViewingOutcome, [string, string]> = {
  interested: ['Interested', 'Interesado'],
  second_visit: ['Wants a second visit', 'Quiere una segunda visita'],
  offer: ['Wants to make an offer', 'Quiere hacer una oferta'],
  not_interested: ['Not interested', 'No le interesa'],
  no_show: ['Did not come', 'No se presentó'],
};


export const PRIORITY_LABELS: Record<TaskPriority, [string, string]> = {
  low: ['Low', 'Baja'],
  normal: ['Normal', 'Normal'],
  high: ['High', 'Alta'],
};

export const RECURRENCE_LABELS: Record<TaskRecurrence, [string, string]> = {
  none: ['Does not repeat', 'No se repite'],
  daily: ['Every day', 'Cada día'],
  weekly: ['Every week', 'Cada semana'],
  monthly: ['Every month', 'Cada mes'],
};

export const STATUS_LABELS: Record<EventStatus, [string, string]> = {
  scheduled: ['Scheduled', 'Programada'],
  done: ['Done', 'Hecha'],
  cancelled: ['Cancelled', 'Cancelada'],
};

/** Colours for appointment types, so a week reads at a glance. Unknown types are grey. */
const TYPE_COLORS: Record<string, string> = {
  viewing: '#a8935f',
  valuation: '#2e7d4f',
  notary: '#7b4fa0',
  owner_meeting: '#2f6db4',
  buyer_meeting: '#2f6db4',
  call: '#4a4a4a',
};
export const typeColor = (type: string) => TYPE_COLORS[type] ?? '#8a8a8a';

// ---------- small helpers ----------

const pad = (n: number) => String(n).padStart(2, '0');
/** YYYY-MM-DD in the browser's time zone. */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Value for a datetime-local input. */
export const localInput = (d: Date) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const fromYmd = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
export const startOfWeek = (d: Date) => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -((d.getDay() + 6) % 7));
export const sameDay = (a: Date, b: Date) => ymd(a) === ymd(b);

export function useTime() {
  const { locale } = useI18n();
  const loc = locale === 'es' ? 'es-ES' : 'en-GB';
  // A string is an instant from the server, shown on the agency's clock; a Date is a day of the grid, shown as it is.
  const zone = (d: string | Date) => (typeof d === 'string' ? { timeZone: agencyTimeZone() } : {});
  return {
    time: (d: string | Date) => new Intl.DateTimeFormat(loc, { timeStyle: 'short', timeZone: agencyTimeZone() }).format(new Date(d)),
    day: (d: string | Date) => new Intl.DateTimeFormat(loc, { weekday: 'short', day: 'numeric', month: 'short', ...zone(d) }).format(new Date(d)),
    longDay: (d: string | Date) => new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', ...zone(d) }).format(new Date(d)),
    month: (d: Date) => new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' }).format(d),
    weekday: (d: Date) => new Intl.DateTimeFormat(loc, { weekday: 'short' }).format(d),
  };
}

const DEFAULT_EVENT_TYPES = DEFAULT_LISTS.find((l) => l.key === 'event_types');

export function useEventTypes() {
  const meta = useMeta();
  const { pick } = useI18n();
  const list = meta.data?.lists.find((l) => l.key === 'event_types');
  const items = (list?.items ?? []).filter((i) => i.isActive && i.key);
  return {
    items,
    label: (key: string) => {
      const i = list?.items.find((x) => x.key === key);
      if (i) return pick(i.labelEn, i.labelEs);
      // Before the agency's own list arrives, the built-in name beats a raw key such as "viewing".
      const d = DEFAULT_EVENT_TYPES?.items.find((x) => x.key === key);
      return d ? pick(d.label.en, d.label.es) : key.replace(/_/g, ' ');
    },
  };
}

/** Name of an appointment: its title, or its type and what it is about. */
export function useEventName() {
  const types = useEventTypes();
  return (e: Pick<CalEvent, 'title' | 'type' | 'property' | 'buyers'>) =>
    e.title || [types.label(e.type), e.property?.reference ?? e.buyers[0]?.name].filter(Boolean).join(' · ');
}

// ---------- record picker ----------

import { LinkNotice, type Unlinked } from '../../components/link-notice';
export { RecordPicker, type PickResult };

const PATH_OBJECT: Record<string, ObjectKey> = { owners: 'owner', buyers: 'buyer', properties: 'property', deals: 'deal' };

function Chip({ label, onRemove, to }: { label: string; onRemove?: () => void; to?: string }) {
  const { can } = useSession();
  // A record the role cannot open is shown without a link (B32).
  const object = to ? PATH_OBJECT[to.split('/')[1] ?? ''] : undefined;
  const open = to && (!object || can(object, 'view'));
  return (
    <span className="badge gold" style={{ gap: 6 }}>
      <span aria-hidden="true" className="inline-flex">
        {object === 'property' ? <HomeIcon className="size-4" /> : <Avatar name={label} size={20} color={colorFor(label)} />}
      </span>
      {open ? <Link to={to} style={{ color: 'inherit' }}>{label}</Link> : label}
      {onRemove && (
        <button type="button" onClick={onRemove} style={{ border: 0, background: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }} aria-label="✕">
          ✕
        </button>
      )}
    </span>
  );
}

// ---------- appointment form ----------

export interface EventDefaults {
  start?: Date;
  type?: string;
  property?: PickResult;
  buyers?: PickResult[];
  owner?: PickResult;
}

export function EventModal({ event, defaults, onClose, onSaved }: { event?: CalEvent | null; defaults?: EventDefaults; onClose: () => void; onSaved?: (e: CalEvent) => void }) {
  const { tx, pick, errorText } = useI18n();
  const { me, scope } = useSession();
  const types = useEventTypes();
  const directory = useDirectory();
  const qc = useQueryClient();
  const toast = useToast();
  const start0 = event ? new Date(event.startAt) : (defaults?.start ?? roundedNow());
  const end0 = event ? new Date(event.endAt) : new Date(start0.getTime() + 60 * 60_000);
  const [type, setType] = useState(event?.type ?? defaults?.type ?? '');
  const [title, setTitle] = useState(event?.title ?? '');
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [start, setStart] = useState(wallInput(start0));
  const [end, setEnd] = useState(wallInput(end0));
  const [location, setLocation] = useState(event?.location ?? '');
  const [notes, setNotes] = useState(event?.notes ?? '');
  const [userId, setUserId] = useState(event?.userId ?? me!.user.id);
  const [attendees, setAttendees] = useState<string[]>(event?.attendeeUserIds ?? []);
  const links = useAppointmentLinks({
    property: event?.property ?? defaults?.property ?? null,
    owner: event?.owner ?? defaults?.owner ?? null,
  }, !!event);
  const { property, owner } = links;
  const [buyers, setBuyers] = useState<PickResult[]>(event?.buyers ?? defaults?.buyers ?? []);
  const [clashes, setClashes] = useState<Clash[] | null>(null);
  const { time, day } = useTime();
  useEffect(() => {
    if (!type && types.items.length) setType(types.items[0].key!);
  }, [type, types.items]);
  const canOthers = scope('event', 'create') === 'all';
  const people = (directory.data ?? []).filter((u) => u.roleKey !== 'financial_advisor' || u.id === userId);

  const body = (force: boolean) => {
    const s = allDay ? fromYmd(start.slice(0, 10)) : parseWallInput(start);
    const e = allDay ? addDays(fromYmd(end.slice(0, 10)), 1) : parseWallInput(end);
    return {
      type,
      title,
      allDay,
      startAt: s.toISOString(),
      endAt: e.toISOString(),
      location,
      notes,
      userId,
      attendeeUserIds: attendees.filter((a) => a !== userId),
      propertyId: property?.id ?? null,
      buyerIds: buyers.map((b) => b.id),
      ownerId: owner?.id ?? null,
      force,
    };
  };
  const save = useMutation({
    mutationFn: (force: boolean) => (event ? api.patch<CalEvent>(`/calendar/events/${event.id}`, body(force)) : api.post<CalEvent>('/calendar/events', body(force))),
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ['calendar'] });
      qc.invalidateQueries({ queryKey: ['my-day'] });
      toast(event ? tx('Appointment saved', 'Cita guardada') : tx('Appointment added', 'Cita añadida'));
      onSaved?.(saved);
      onClose();
    },
    onError: (e) => {
      // The failed write already contains the conflicts. Replaying it could create a second booking.
      if (e instanceof ApiError && e.code === 'CLASH') setClashes((e.details.clashes as Clash[]) ?? []);
    },
  });
  const changeLink = (field: 'owner' | 'property', record: PickResult | null) => {
    links.change(field, record);
    setClashes(null);
  };
  const agentOf = (r: PickResult | null) => r?.responsibleUserId ?? (r?.row?.responsibleUserId as string | undefined);
  const roles: TeamRole[] = [
    [userId, tx('Organizer', 'Organizador')],
    [agentOf(property), tx('Listing agent', 'Captador')],
    [agentOf(owner), tx('Owner agent', 'Agente del propietario')],
    ...links.ownerAgents.map((id): TeamRole => [id, tx('Owner agent', 'Agente del propietario')]),
    ...buyers.map((b): TeamRole => [agentOf(b), tx('Buyer agent', 'Agente del comprador')]),
    ...attendees.map((id): TeamRole => [id, tx('Attendee', 'Asistente')]),
  ];
  const viewing = type === VIEWING_EVENT_TYPE;
  const missingLinks = viewing && (!property || !buyers.length);
  const error = save.error instanceof ApiError && save.error.code === 'CLASH' ? null : save.error;

  return (
    <Modal
      title={event ? tx('Edit appointment', 'Editar cita') : tx('New appointment', 'Nueva cita')}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>{tx('Cancel', 'Cancelar')}</button>
          {clashes ? (
            <button className="btn primary" disabled={save.isPending || !type || missingLinks || links.blocked} onClick={() => save.mutate(true)}>{tx('Book anyway', 'Reservar igualmente')}</button>
          ) : (
            <button className="btn primary" disabled={save.isPending || !type || missingLinks || links.blocked} onClick={() => save.mutate(false)}>{tx('Save', 'Guardar')}</button>
          )}
        </>
      }
    >
      <div className="stack">
        <div className="grid2">
          <Field label={tx('Type', 'Tipo')}>
            <SelectField value={type} onChange={(v) => (setType(v), setClashes(null))} options={types.items.map((t) => ({ value: t.key!, label: pick(t.labelEn, t.labelEs), icon: listIcon('event_types', t.key!) }))} />
          </Field>
          <Field label={tx('Title', 'Título')} hint={tx('Optional. Without one, the type and the property are shown.', 'Opcional. Sin título se muestra el tipo y el inmueble.')}>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </Field>
          <Field label={allDay ? tx('First day', 'Primer día') : tx('Starts', 'Empieza')}>
            {allDay ? (
              <DateField clearable={false} value={start.slice(0, 10)} onChange={(v) => v && (setStart(`${v}T00:00`), setClashes(null))} />
            ) : (
              <DateTimeField
                value={start}
                onChange={(v) => {
                  if (!v) return;
                  const ns = parseWallInput(v);
                  const length = parseWallInput(end).getTime() - parseWallInput(start).getTime();
                  setStart(v);
                  if (!Number.isNaN(ns.getTime())) setEnd(wallInput(new Date(ns.getTime() + Math.max(length, 15 * 60_000))));
                  setClashes(null);
                }}
              />
            )}
          </Field>
          <Field label={allDay ? tx('Last day', 'Último día') : tx('Ends', 'Termina')}>
            {allDay ? (
              <DateField clearable={false} value={end.slice(0, 10)} min={start.slice(0, 10)} onChange={(v) => v && setEnd(`${v}T00:00`)} />
            ) : (
              <DateTimeField value={end} min={start.slice(0, 10)} onChange={(v) => v && (setEnd(v), setClashes(null))} />
            )}
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          {tx('All day', 'Todo el día')}
        </label>

        <div className="grid2">
          <Field label={tx('Property', 'Inmueble')} hint={links.propertyHint}>
            <RecordPicker object="property" value={property} linked={links.propertyChoices} disabled={!property && links.propertyChoices?.length === 0}
              onPick={(p) => changeLink('property', p)} onClear={() => changeLink('property', null)} />
          </Field>
          <Field label={tx('Owner', 'Propietario')} hint={links.ownerHint}>
            <RecordPicker object="owner" value={owner} linked={links.ownerChoices} disabled={!owner && links.ownerChoices?.length === 0}
              onPick={(o) => changeLink('owner', o)} onClear={() => changeLink('owner', null)} />
          </Field>
        </div>
        {property && owner && !links.mismatch && (
          <p className="m-0 text-xs text-muted-foreground">{tx('Showing linked records only. Clear either field to search beyond this pair.', 'Solo se muestran registros vinculados. Borra un campo para ampliar la búsqueda.')}</p>
        )}
        {links.mismatch && <div className="alert info">{tx('This owner is no longer linked to this property. Clear either field to change the pair.', 'Este propietario ya no está vinculado al inmueble. Borra un campo para cambiar la selección.')}</div>}
        <Field label={tx('Buyers', 'Compradores')}>
          <div className="stack tight">
            {buyers.length > 0 && (
              <div className="row">
                {buyers.map((b) => <Chip key={b.id} label={b.name} onRemove={() => setBuyers(buyers.filter((x) => x.id !== b.id))} />)}
              </div>
            )}
            <RecordPicker object="buyer" placeholder={buyers.length ? tx('Add another buyer', 'Añadir otro comprador') : undefined} exclude={buyers.map((b) => b.id)} onPick={(b) => !buyers.some((x) => x.id === b.id) && setBuyers([...buyers, b])} />
          </div>
        </Field>
        {(property || owner || buyers.length > 0) && (
          <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3">
            <TeamMembers roles={roles} />
            <p className="m-0 text-xs text-muted-foreground">{tx('Related agents are notified. Add attendees below to include them on the calendar.', 'Se avisa a los agentes relacionados. Añade asistentes abajo para incluir la cita en sus agendas.')}</p>
          </div>
        )}
        {missingLinks && <div className="alert info">{tx('A viewing needs a property and at least one buyer.', 'Una visita necesita un inmueble y al menos un comprador.')}</div>}

        <div className="grid2">
          <Field label={tx('In the calendar of', 'En la agenda de')}>
            <SelectField value={userId} disabled={!canOthers} onChange={(v) => { setUserId(v); setAttendees((ids) => ids.filter((id) => id !== v)); setClashes(null); }} options={people.map(userOption)} />
          </Field>
          <Field label={tx('Location', 'Lugar')}>
            <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={300} placeholder={property ? tx('The property, if left empty', 'El inmueble, si se deja vacío') : ''} />
          </Field>
        </div>
        <Field label={tx('Colleagues who also come', 'Compañeros que también asisten')}>
          <MultiSelectField
            placeholder={tx('Nobody else', 'Nadie más')}
            value={attendees}
            onChange={(v) => (setAttendees(v), setClashes(null))}
            options={people.filter((u) => u.id !== userId).map(userOption)}
          />
        </Field>
        <Field label={tx('Notes', 'Notas')}>
          <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
        </Field>

        {clashes && (
          <div className="alert warn stack tight">
            <strong>{tx('This clashes with:', 'Coincide con:')}</strong>
            {clashes.map((c) => (
              <div key={c.id}>
                {day(c.startAt)} {time(c.startAt)}–{time(c.endAt)} · {c.title || types.label(c.type)} · {c.userName}{' '}
                <span className="small">({c.reason === 'property' ? tx('same property', 'mismo inmueble') : tx('same person', 'misma persona')})</span>
              </div>
            ))}
          </div>
        )}
        {error && <div className="alert error">{errorText(error)}</div>}
      </div>
    </Modal>
  );
}

/** The next half hour on the agency's clock, so a new appointment starts at 10:30 and not 10:23. */
export function roundedNow() {
  const w = wallTime(new Date());
  return new Date(fromWallTime({ ...w, min: 0 }).getTime() + (w.min < 30 ? 30 : 60) * 60_000);
}

// ---------- appointment details ----------

export function EventDetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const labels = useLabels();
  const { tx, pick, errorText } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const directory = useDirectory();
  const types = useEventTypes();
  const name = useEventName();
  const { time, longDay } = useTime();
  const q = useQuery({ queryKey: ['calendar', 'event', id], queryFn: () => api.get<CalEvent>(`/calendar/events/${id}`) });
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['calendar'] });
    qc.invalidateQueries({ queryKey: ['my-day'] });
  };
  const status = useMutation({ mutationFn: (s: EventStatus) => api.put(`/calendar/events/${id}/status`, { status: s }), onSuccess: () => (refresh(), toast(tx('Saved', 'Guardado'))) });
  const remove = useMutation({ mutationFn: () => api.del(`/calendar/events/${id}`), onSuccess: () => (refresh(), onClose()) });
  const e = q.data;
  if (editing && e) return <EventModal event={e} onClose={() => setEditing(false)} />;
  if (reporting && e) return <ReportModal event={e} onClose={() => setReporting(false)} />;
  const member = (uid: string) => {
    const u = directory.data?.find((x) => x.id === uid);
    const name = u ? userOption(u).label : tx('Former user', 'Usuario anterior');
    return (
      <span key={uid} className="inline-flex items-center gap-1.5 font-medium">
        <span aria-hidden="true"><Avatar name={name} src={u?.avatarUrl} color={u?.avatarColor} size={22} /></span>
        {name}
      </span>
    );
  };
  const viewing = e?.type === VIEWING_EVENT_TYPE;
  return (
    <Modal
      title={e ? name(e) : tx('Appointment', 'Cita')}
      onClose={onClose}
      footer={
        e && (
          <>
            {e.status === 'scheduled' && <button className="btn danger" onClick={() => status.mutate('cancelled')}>{tx('Cancel appointment', 'Cancelar cita')}</button>}
            {e.status !== 'scheduled' && <button className="btn" onClick={() => status.mutate('scheduled')}>{tx('Reopen', 'Reabrir')}</button>}
            {confirmDelete ? (
              <button className="btn danger" disabled={remove.isPending} onClick={() => remove.mutate()}>{tx('Yes, delete it', 'Sí, borrarla')}</button>
            ) : (
              <button className="btn ghost" onClick={() => setConfirmDelete(true)}>{tx('Delete', 'Borrar')}</button>
            )}
            <span className="spacer" />
            {e.status === 'scheduled' && !viewing && <button className="btn" onClick={() => status.mutate('done')}>{tx('Mark done', 'Marcar hecha')}</button>}
            {viewing && e.status !== 'cancelled' && <button className="btn" onClick={() => setReporting(true)}>{e.reportedAt ? tx('Edit report', 'Editar informe') : tx('Write report', 'Escribir informe')}</button>}
            <button className="btn primary" onClick={() => setEditing(true)}>{tx('Edit', 'Editar')}</button>
          </>
        )
      }
    >
      {!e ? (
        q.error ? <ErrorAlert error={q.error} /> : <p className="muted">…</p>
      ) : (
        <div className="stack">
          <div className="row">
            <span className="badge" style={{ background: `${typeColor(e.type)}1f`, color: typeColor(e.type) }}>{types.label(e.type)}</span>
            <span className={`badge${e.status === 'done' ? ' ok' : e.status === 'cancelled' ? ' danger' : ''}`}><StatusIcon value={e.status} />{tx(...STATUS_LABELS[e.status])}</span>
          </div>
          <div>
            <strong>{longDay(e.startAt)}</strong>
            {!e.allDay && <span> · {time(e.startAt)}–{time(e.endAt)}</span>}
          </div>
          <div className="row small">
            {tx('Calendar of', 'Agenda de')} {member(e.userId)}
            {e.attendeeUserIds.length > 0 && <> · {tx('with', 'con')} {e.attendeeUserIds.map(member)}</>}
          </div>
          {(e.location || e.property) && <div className="small">{e.location || [e.property?.address, labels.item('municipalities', e.property?.municipality)].filter(Boolean).join(', ')}</div>}
          <div className="row">
            {e.property && <Chip label={`${e.property.reference ?? ''} ${e.property.name}`.trim()} to={`/properties/${e.property.id}`} />}
            {e.owner && <Chip label={e.owner.name} to={`/owners/${e.owner.id}`} />}
            {e.buyers.map((b) => <Chip key={b.id} label={b.name} to={`/buyers/${b.id}`} />)}
          </div>
          {e.notes && <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{e.notes}</p>}
          {viewing && e.buyers.length > 0 && e.status === 'scheduled' && new Date(e.endAt) > new Date() && (
            <div className="card card-pad stack tight" style={{ boxShadow: 'none' }}>
              <h3>{tx('Confirm with the buyers', 'Confirmar con los compradores')}</h3>
              {e.buyers.map((b) => <ConfirmRow key={b.id} eventId={e.id} buyer={b} />)}
            </div>
          )}
          {e.report && (
            <div className="card card-pad stack tight" style={{ boxShadow: 'none' }}>
              <h3>{tx('Viewing report', 'Informe de visita')}</h3>
              {e.report.map((r) => (
                <div key={r.buyerId} className="small">
                  <strong>{e.buyers.find((b) => b.id === r.buyerId)?.name}</strong>: {tx(...OUTCOME_LABELS[r.outcome])}
                  {r.rating ? ` · ${'★'.repeat(r.rating)}` : ''}
                  {r.comment ? ` · ${r.comment}` : ''}
                </div>
              ))}
              {e.reportNotes && <div className="small muted">{e.reportNotes}</div>}
            </div>
          )}
          {(status.error || remove.error) && <div className="alert error">{errorText(status.error || remove.error)}</div>}
          <RecordTasks objectKey={null} recordId={null} eventId={e.id} compact />
        </div>
      )}
      {pick('', '')}
    </Modal>
  );
}

/** A ready-made confirmation for one buyer, sent by the agent from their own WhatsApp or email. */
function ConfirmRow({ eventId, buyer }: { eventId: string; buyer: LinkLabel }) {
  const { tx } = useI18n();
  const [show, setShow] = useState(false);
  const q = useQuery({
    queryKey: ['calendar', 'confirmation', eventId, buyer.id],
    queryFn: () => api.get<{ text: string; subject: string; phone: string | null; email: string | null; unlinked?: Unlinked[] }>(`/calendar/events/${eventId}/confirmation/${buyer.id}`),
    enabled: show,
  });
  const wa = waNumber(q.data?.phone);
  return (
    <div className="stack tight">
      <div className="row between">
        <span>{buyer.name}</span>
        <button className="btn small" onClick={() => setShow(!show)}>{show ? tx('Hide', 'Ocultar') : tx('Prepare message', 'Preparar mensaje')}</button>
      </div>
      {show && q.data && (
        <>
          <LinkNotice unlinked={q.data.unlinked} />
          <textarea className="input" rows={4} readOnly value={q.data.text} />
          <div className="row">
            {wa && <a className="btn small" href={`https://wa.me/${wa}?text=${encodeURIComponent(q.data.text)}`} target="_blank" rel="noreferrer">WhatsApp</a>}
            {q.data.email && <a className="btn small" href={`mailto:${q.data.email}?subject=${encodeURIComponent(q.data.subject)}&body=${encodeURIComponent(q.data.text)}`}>{tx('Email', 'Email')}</a>}
            <button className="btn ghost small" onClick={() => navigator.clipboard?.writeText(q.data!.text)}>{tx('Copy', 'Copiar')}</button>
            {!wa && !q.data.email && <span className="small muted">{tx('This buyer has no phone or email.', 'Este comprador no tiene teléfono ni email.')}</span>}
          </div>
        </>
      )}
    </div>
  );
}

// ---------- viewing report ----------

export function ReportModal({ event, onClose }: { event: CalEvent; onClose: () => void }) {
  const { tx, errorText } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const name = useEventName();
  const [entries, setEntries] = useState(
    event.buyers.map((b) => {
      const prev = event.report?.find((r) => r.buyerId === b.id);
      return { buyerId: b.id, outcome: prev?.outcome ?? ('interested' as ViewingOutcome), rating: prev?.rating ?? null, comment: prev?.comment ?? '' };
    }),
  );
  const [notes, setNotes] = useState(event.reportNotes ?? '');
  const save = useMutation({
    mutationFn: () => api.post(`/calendar/events/${event.id}/report`, { entries, notes }),
    onSuccess: () => {
      // The open appointment shows the report and "Done" at once, not after it is opened again (audit B25).
      qc.setQueryData<CalEvent>(['calendar', 'event', event.id], (old) =>
        old ? { ...old, status: 'done', report: entries, reportNotes: notes, reportedAt: new Date().toISOString() } : old,
      );
      qc.invalidateQueries({ queryKey: ['calendar'] });
      qc.invalidateQueries({ queryKey: ['my-day'] });
      qc.invalidateQueries({ queryKey: ['matches'] });
      qc.invalidateQueries({ queryKey: ['contact'] });
      toast(tx('Report saved', 'Informe guardado'));
      onClose();
    },
  });
  const set = (i: number, patch: Partial<(typeof entries)[number]>) => setEntries(entries.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  return (
    <Modal
      title={`${tx('Viewing report', 'Informe de visita')}: ${name(event)}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>{tx('Cancel', 'Cancelar')}</button>
          <button className="btn primary" disabled={save.isPending} onClick={() => save.mutate()}>{tx('Save report', 'Guardar informe')}</button>
        </>
      }
    >
      <div className="stack">
        {entries.map((e, i) => (
          <div key={e.buyerId} className="card card-pad stack tight" style={{ boxShadow: 'none' }}>
            <strong>{event.buyers.find((b) => b.id === e.buyerId)?.name}</strong>
            <div className="grid2">
              <Field label={tx('How did it go?', '¿Cómo fue?')}>
                <SelectField value={e.outcome} onChange={(v) => set(i, { outcome: v as ViewingOutcome })} options={VIEWING_OUTCOMES.map((o) => statusOption(o, tx(...OUTCOME_LABELS[o])))} />
              </Field>
              <Field label={tx('Rating', 'Valoración')}>
                <StarRating value={e.rating ?? null} onChange={(v) => set(i, { rating: v })} aria-label={tx('Rating', 'Valoración')} />
              </Field>
            </div>
            <Field label={tx('What they said', 'Qué dijo')}>
              <textarea className="input" rows={2} value={e.comment} onChange={(ev) => set(i, { comment: ev.target.value })} maxLength={2000} />
            </Field>
          </div>
        ))}
        <Field label={tx('Notes for the owner and the team', 'Notas para el propietario y el equipo')}>
          <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
        </Field>
        <p className="small muted">{tx('Saving marks the viewing done and logs it on each buyer and on the property. "Not interested" hides the property from that buyer\'s matches.', 'Al guardar, la visita queda hecha y se anota en cada comprador y en el inmueble. "No le interesa" oculta el inmueble de las coincidencias de ese comprador.')}</p>
        {save.error && <div className="alert error">{errorText(save.error)}</div>}
      </div>
    </Modal>
  );
}

// ---------- tasks ----------

export interface TaskDefaults {
  objectKey?: WorkLinkObject | null;
  record?: PickResult | null;
  eventId?: string | null;
}

export function TaskModal({ task, defaults, onClose }: { task?: TaskItem | null; defaults?: TaskDefaults; onClose: () => void }) {
  const { tx, errorText } = useI18n();
  const { me, scope } = useSession();
  const directory = useDirectory();
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [dueAllDay, setDueAllDay] = useState(task?.dueAllDay ?? true);
  const [due, setDue] = useState(task?.dueAt ? (task.dueAllDay ? wallYmd(task.dueAt) : wallInput(task.dueAt)) : wallYmd(new Date()));
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'normal');
  const [recurrence, setRecurrence] = useState<TaskRecurrence>(task?.recurrence ?? 'none');
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId ?? me!.user.id);
  const [objectKey, setObjectKey] = useState<WorkLinkObject | null>(task?.objectKey ?? defaults?.objectKey ?? null);
  const [record, setRecord] = useState<PickResult | null>(task?.record ?? defaults?.record ?? null);
  const canDelegate = scope('task', 'assign') === 'all';
  const canDelete = !!task && scope('task', 'delete') !== 'none';
  const [confirmDelete, setConfirmDelete] = useState(false);
  // "About: a buyer" with no buyer picked would save a task about nothing (audit B10).
  const missingRecord = !!objectKey && !record;
  const people = (directory.data ?? []).filter((u) => u.roleKey !== 'financial_advisor' || u.id === assigneeId);
  const dueValue = () => {
    if (!due) return null;
    if (dueAllDay) return due.slice(0, 10);
    const d = parseWallInput(due.length === 10 ? `${due}T09:00` : due);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  };
  const save = useMutation({
    mutationFn: () => {
      const body = {
        title,
        description,
        dueAt: dueValue(),
        dueAllDay,
        priority,
        recurrence,
        assigneeId,
        objectKey: record ? objectKey : null,
        recordId: record?.id ?? null,
        ...(task ? {} : { eventId: defaults?.eventId ?? null }),
      };
      return task ? api.patch(`/tasks/${task.id}`, body) : api.post('/tasks', body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['my-day'] });
      toast(task ? tx('Task saved', 'Tarea guardada') : tx('Task added', 'Tarea añadida'));
      onClose();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/tasks/${task!.id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['my-day'] });
      qc.invalidateQueries({ queryKey: ['contact'] });
      toast(tx('Task deleted', 'Tarea borrada'));
      onClose();
    },
  });
  const canSave = !!title.trim() && !missingRecord && !save.isPending;
  return (
    <Modal
      title={task ? tx('Edit task', 'Editar tarea') : tx('New task', 'Nueva tarea')}
      onClose={onClose}
      footer={
        <>
          {canDelete &&
            (confirmDelete ? (
              <button className="btn danger solid" disabled={remove.isPending} onClick={() => remove.mutate()}>{tx('Yes, delete it', 'Sí, borrarla')}</button>
            ) : (
              <button className="btn ghost danger" onClick={() => setConfirmDelete(true)}>{tx('Delete', 'Borrar')}</button>
            ))}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>{tx('Cancel', 'Cancelar')}</button>
          <button className="btn primary" disabled={!canSave} onClick={() => save.mutate()}>{tx('Save', 'Guardar')}</button>
        </>
      }
    >
      <form className="stack" onSubmit={(e) => (e.preventDefault(), canSave && save.mutate())}>
        <Field label={tx('What needs doing', 'Qué hay que hacer')}>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} autoFocus />
        </Field>
        <div className="grid2">
          <Field label={tx('Due', 'Para')}>
            {dueAllDay ? (
              <DateField value={due.slice(0, 10)} placeholder={tx('No due date', 'Sin fecha')} onChange={setDue} />
            ) : (
              <DateTimeField value={due.length === 10 ? `${due}T09:00` : due} onChange={setDue} />
            )}
          </Field>
          <Field label={tx('Priority', 'Prioridad')}>
            <SelectField value={priority} onChange={(v) => setPriority(v as TaskPriority)} options={TASK_PRIORITIES.map((p) => statusOption(p, tx(...PRIORITY_LABELS[p])))} />
          </Field>
        </div>
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={!dueAllDay} onChange={(e) => setDueAllDay(!e.target.checked)} />
            {tx('At a set time', 'A una hora concreta')}
          </label>
          <label className="check">
            <input type="checkbox" checked={!due} onChange={(e) => setDue(e.target.checked ? '' : ymd(new Date()))} />
            {tx('No due date', 'Sin fecha')}
          </label>
        </div>
        <div className="grid2">
          <Field label={tx('For', 'Para quién')}>
            <SelectField value={assigneeId} disabled={!canDelegate} onChange={setAssigneeId} options={people.map(userOption)} />
          </Field>
          <Field label={tx('Repeats', 'Se repite')}>
            <SelectField value={recurrence} disabled={!due} onChange={(v) => setRecurrence(v as TaskRecurrence)} options={TASK_RECURRENCES.map((r) => ({ value: r, label: tx(...RECURRENCE_LABELS[r]), icon: <Repeat2Icon /> }))} />
          </Field>
        </div>
        <Field label={tx('About', 'Sobre')}>
          <div className="stack tight">
            <Segmented
              aria-label={tx('About', 'Sobre')}
              className="flex-wrap"
              value={objectKey ?? 'none'}
              onChange={(v) => (setObjectKey(v === 'none' ? null : (v as WorkLinkObject)), setRecord(null))}
              options={[
                { value: 'none', label: tx('Nothing', 'Nada') },
                { value: 'buyer', label: tx('Buyer', 'Comprador'), icon: <UserIcon /> },
                { value: 'owner', label: tx('Owner', 'Propietario'), icon: <KeyRoundIcon /> },
                { value: 'property', label: tx('Property', 'Inmueble'), icon: <HomeIcon /> },
                { value: 'deal', label: tx('Deal', 'Operación'), icon: <BriefcaseBusinessIcon /> },
              ]}
            />
            {objectKey && <RecordPicker object={objectKey} value={record} onPick={setRecord} onClear={() => setRecord(null)} />}
            {missingRecord && <span className="small muted">{tx('Pick the record, or choose “Nothing”.', 'Elige el registro, o «Nada».')}</span>}
          </div>
        </Field>
        <Field label={tx('Details', 'Detalles')}>
          <textarea className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} />
        </Field>
        {save.error && <div className="alert error">{errorText(save.error)}</div>}
        {remove.error && <div className="alert error">{errorText(remove.error)}</div>}
      </form>
    </Modal>
  );
}

/** A list of tasks with a box to tick each one done. */
export function TaskList({ items, showRecord = true, showAssignee = false, empty }: { items: TaskItem[]; showRecord?: boolean; showAssignee?: boolean; empty?: string }) {
  const { tx, formatDay, errorText } = useI18n();
  const { me } = useSession();
  const { time } = useTime();
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<TaskItem | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['my-day'] });
    qc.invalidateQueries({ queryKey: ['contact'] });
  };
  const toggle = useMutation({
    mutationFn: ({ t, to }: { t: TaskItem; to: 'complete' | 'reopen' }) => api.post(`/tasks/${t.id}/${to}`),
    onSuccess: (_d, { t, to }) => {
      refresh();
      // Ticking by mistake is easy on a phone, so "Done" comes with a way back.
      if (to === 'complete') toast(tx(`Done: ${t.title}`, `Hecho: ${t.title}`), false, { label: tx('Undo', 'Deshacer'), onClick: () => toggle.mutate({ t: { ...t, status: 'done' }, to: 'reopen' }) });
    },
    onError: (e) => toast(errorText(e), true),
  });
  if (!items.length) return <div className="px-4 py-8 text-center text-sm text-muted-foreground">{empty ?? tx('Nothing here.', 'Nada por aquí.')}</div>;
  return (
    <>
      <ul className="divide-y">
        {items.map((t) => {
          const done = t.status === 'done';
          const meta = [
            showRecord && t.record ? (t.record.reference ? `${t.record.reference} · ${t.record.name}` : t.record.name) : '',
            showAssignee || t.assigneeId !== me?.user.id ? (t.assigneeId === me?.user.id ? tx('You', 'Tú') : t.assigneeName) : '',
            t.recurrence !== 'none' ? tx(...RECURRENCE_LABELS[t.recurrence]) : '',
            t.automationKey ? tx('Automatic', 'Automática') : '',
          ].filter(Boolean);
          return (
            <li key={t.id} className="flex items-start gap-3 px-4 py-3">
              <Checkbox
                className="mt-0.5 size-5"
                checked={done}
                disabled={toggle.isPending}
                onCheckedChange={() => toggle.mutate({ t, to: done ? 'reopen' : 'complete' })}
                aria-label={done ? tx('Mark as not done', 'Marcar como pendiente') : tx('Mark as done', 'Marcar como hecha')}
              />
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(t)}>
                <span className={cn('block font-medium', done && 'text-muted-foreground line-through')}>{t.title}</span>
                {meta.length > 0 && <span className="block truncate text-[13px] text-muted-foreground">{meta.join(' · ')}</span>}
              </button>
              <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
                {t.priority === 'high' && !done && <Badge variant="danger"><StatusIcon value="high" />{tx('High', 'Alta')}</Badge>}
                {done ? (
                  <span className="text-[13px] text-muted-foreground">{formatDay(t.completedAt)}</span>
                ) : t.dueAt ? (
                  <span className={cn('text-[13px] tabular-nums', t.overdue ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                    {formatDay(t.dueAt, t.dueAllDay)}
                    {!t.dueAllDay && ` ${time(t.dueAt)}`}
                  </span>
                ) : null}
                {showRecord && t.record && t.objectKey && (
                  <Button variant="ghost" size="sm" className="hidden h-7 sm:inline-flex" asChild>
                    <Link to={`${RECORD_PATH[t.objectKey]}/${t.record.id}`}>{tx('Open', 'Abrir')}</Link>
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {editing && <TaskModal task={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

/** Open tasks for a record or an appointment, with a button to add one. */
export function RecordTasks({ objectKey, recordId, recordName, eventId, compact }: { objectKey: WorkLinkObject | null; recordId: string | null; recordName?: string; eventId?: string; compact?: boolean }) {
  const { tx } = useI18n();
  const { can } = useSession();
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const params = new URLSearchParams({ view: showDone ? 'done' : 'open', assignee: 'all' });
  if (objectKey && recordId) (params.set('objectKey', objectKey), params.set('recordId', recordId));
  if (eventId) params.set('eventId', eventId);
  const q = useQuery({ queryKey: ['tasks', 'record', params.toString()], queryFn: () => api.get<TaskItem[]>(`/tasks?${params}`), enabled: can('task', 'view') });
  if (!can('task', 'view')) return null;
  const empty = showDone ? tx('No finished tasks.', 'No hay tareas hechas.') : tx('No open tasks.', 'No hay tareas pendientes.');
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 font-sans text-sm font-semibold normal-case tracking-normal">{tx('Tasks', 'Tareas')}</h3>
        <div className="flex items-center gap-1">
          {!compact && <Button variant="ghost" size="sm" onClick={() => setShowDone(!showDone)}>{showDone ? tx('Show open', 'Ver pendientes') : tx('Show done', 'Ver hechas')}</Button>}
          {can('task', 'create') && <Button variant="outline" size="sm" onClick={() => setAdding(true)}><PlusIcon />{tx('Task', 'Tarea')}</Button>}
        </div>
      </div>
      {q.data && (q.data.length ? (
        <div className="-mx-1"><TaskList items={q.data} showRecord={!objectKey} /></div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{empty}</p>
      ))}
      {adding && (
        <TaskModal
          defaults={{ objectKey, record: objectKey && recordId ? { id: recordId, name: recordName ?? '' } : null, eventId: eventId ?? null }}
          onClose={() => setAdding(false)}
        />
      )}
    </section>
  );
}

/** Appointments linked to a record, past and coming. */
export function RecordEvents({ objectKey, recordId, defaults }: { objectKey: WorkLinkObject; recordId: string; defaults: EventDefaults }) {
  const { tx } = useI18n();
  const { can } = useSession();
  const types = useEventTypes();
  const name = useEventName();
  const { time, day } = useTime();
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const from = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const to = new Date(Date.now() + 9 * 86_400_000).toISOString();
  // The server allows 100 days at a time: the last three months and the coming week.
  const q = useQuery({
    queryKey: ['calendar', 'record', objectKey, recordId],
    queryFn: () => api.get<CalEvent[]>(`/calendar/events?from=${from}&to=${to}&objectKey=${objectKey}&recordId=${recordId}`),
    enabled: can('event', 'view'),
  });
  if (!can('event', 'view')) return null;
  const items = [...(q.data ?? [])].sort((a, b) => b.startAt.localeCompare(a.startAt));
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 font-sans text-sm font-semibold normal-case tracking-normal">{tx('Appointments and viewings', 'Citas y visitas')}</h3>
        {can('event', 'create') && <Button variant="outline" size="sm" onClick={() => setAdding(true)}><PlusIcon />{tx('Appointment', 'Cita')}</Button>}
      </div>
      {items.length ? (
        <table className="table">
          <tbody>
            {items.map((e) => (
              <tr key={e.id}>
                <td style={{ width: 8, padding: 0, background: typeColor(e.type) }} />
                <td>
                  <a href="#" className="row-link" onClick={(ev) => (ev.preventDefault(), setOpen(e.id))}>{name(e)}</a>
                  <div className="small muted">{types.label(e.type)}{e.buyers.length ? ` · ${e.buyers.map((b) => b.name).join(', ')}` : ''}</div>
                </td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <span className="small">{day(e.startAt)}{!e.allDay && ` ${time(e.startAt)}`}</span>{' '}
                  {e.status !== 'scheduled' ? (
                    <span className={`badge${e.status === 'done' ? ' ok' : ' danger'}`}><StatusIcon value={e.status} />{tx(...STATUS_LABELS[e.status])}</span>
                  ) : e.type === VIEWING_EVENT_TYPE && new Date(e.endAt) < new Date() && !e.reportedAt ? (
                    <span className="badge warn">{tx('Report missing', 'Falta informe')}</span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{tx('No appointments in the last three months or the coming week.', 'No hay citas en los últimos tres meses ni la próxima semana.')}</p>
      )}
      {adding && <EventModal defaults={defaults} onClose={() => setAdding(false)} />}
      {open && <EventDetailModal id={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
