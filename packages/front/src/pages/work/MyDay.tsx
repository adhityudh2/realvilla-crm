import type { Dashboard } from '@realvilla/shared';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangleIcon, CalendarClockIcon, CheckCircle2Icon, ChevronRightIcon, FileClockIcon, PhoneMissedIcon, ScaleIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { wallYmd } from '../../lib/zone';
import { Loading } from '../../ui';
import { type CalEvent, EventDetailModal, type TaskItem, TaskList, typeColor, useEventName, useEventTypes, useTime } from './shared';

interface MyDay {
  events: CalEvent[];
  today: TaskItem[];
  overdue: TaskItem[];
  counts: { overdue: number; today: number; open: number };
  pendingReports: CalEvent[];
}

const daysUntil = (ymd: string, today: string) => Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

/** One row of the "Needs attention" list: what it is, how many, and where to act on it. */
function AttentionRow({ to, onClick, icon, label, detail, tone }: { to?: string; onClick?: () => void; icon: ReactNode; label: string; detail?: string; tone: 'danger' | 'warn' }) {
  const body = (
    <>
      <span className={`grid size-8 shrink-0 place-items-center rounded-md ${tone === 'danger' ? 'bg-[var(--danger-soft)] text-[var(--danger)]' : 'bg-[var(--warning-soft)] text-[var(--warning)]'}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{label}</span>
        {detail && <span className="block truncate text-[13px] text-muted-foreground">{detail}</span>}
      </span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </>
  );
  const cls = 'flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/50';
  return <li>{to ? <Link to={to} className={cls}>{body}</Link> : <button type="button" className={cls} onClick={onClick}>{body}</button>}</li>;
}

/**
 * The top of the home page, in the order the day is worked: what is late or due soon first, then
 * today's appointments and tasks in one list, and the small counts last (audit, "Inicio").
 */
export function MyDayPanel({ aside }: { aside?: ReactNode }) {
  const { tx, count, formatDay } = useI18n();
  const { me, can } = useSession();
  const types = useEventTypes();
  const name = useEventName();
  const { time } = useTime();
  const [open, setOpen] = useState<string | null>(null);
  const show = can('event', 'view') || can('task', 'view');
  const q = useQuery({ queryKey: ['my-day'], queryFn: () => api.get<MyDay>('/work/my-day'), enabled: show, refetchInterval: 120_000 });
  // The same counts as the dashboard, for this person only, so both pages agree.
  const dash = useQuery({
    queryKey: ['dashboard', 'mine', me?.user.id],
    queryFn: () => api.get<Dashboard>(`/dashboard?agentId=${me!.user.id}`),
    enabled: !!me && !me.role.isExternal,
    staleTime: 60_000,
  });
  if (!show) return null;
  if (q.isLoading || !q.data) return <div className="card"><Loading /></div>;
  const d = q.data;
  const today = wallYmd(new Date());
  const todays = d.events
    .filter((e) => wallYmd(e.startAt) === today && e.status !== 'cancelled' && (e.userId === me?.user.id || e.attendeeUserIds.includes(me?.user.id ?? '')))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const dueToday = d.today.filter((t) => !d.overdue.some((o) => o.id === t.id));
  const a = dash.data?.attention;
  const soon = (dash.data?.deals?.deadlines ?? []).filter((x) => daysUntil(x.date, today) <= 7);
  const inDays = (n: number) => (n <= 0 ? tx('today', 'hoy') : n === 1 ? tx('tomorrow', 'mañana') : tx(`in ${n} days`, `en ${n} días`));

  const rows: ReactNode[] = [];
  if (d.counts.overdue) {
    rows.push(<AttentionRow key="overdue" tone="danger" to="/tasks?view=overdue" icon={<AlertTriangleIcon className="size-4" />} label={count(d.counts.overdue, ['overdue task', 'overdue tasks'], ['tarea atrasada', 'tareas atrasadas'])} detail={d.overdue.slice(0, 3).map((t) => t.title).join(' · ')} />);
  }
  if (d.pendingReports.length) {
    const first = d.pendingReports[0];
    rows.push(<AttentionRow key="reports" tone="warn" onClick={() => setOpen(first.id)} icon={<FileClockIcon className="size-4" />} label={count(d.pendingReports.length, ['viewing report to write', 'viewing reports to write'], ['informe de visita pendiente', 'informes de visita pendientes'])} detail={`${name(first)} · ${formatDay(first.startAt)}`} />);
  }
  if (a?.uncontactedLeads) {
    rows.push(<AttentionRow key="leads" tone="warn" to="/buyers?needsContact=true" icon={<PhoneMissedIcon className="size-4" />} label={count(a.uncontactedLeads, ['lead nobody has called', 'leads nobody has called'], ['lead sin contactar', 'leads sin contactar'])} />);
  }
  for (const x of soon) {
    rows.push(<AttentionRow key={`${x.dealId}-${x.field}`} tone={daysUntil(x.date, today) <= 1 ? 'danger' : 'warn'} to={`/deals/${x.dealId}`} icon={<ScaleIcon className="size-4" />} label={`${tx(x.label.en, x.label.es)} ${inDays(daysUntil(x.date, today))}`} detail={x.title} />);
  }
  if (a?.expiringDocuments) {
    rows.push(<AttentionRow key="docs" tone="warn" to="/documents?expiring=30" icon={<CalendarClockIcon className="size-4" />} label={count(a.expiringDocuments, ['document expires within 30 days', 'documents expire within 30 days'], ['documento caduca en 30 días', 'documentos caducan en 30 días'])} />);
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="stack">
        {rows.length ? (
          <section className="card overflow-hidden border-l-4 border-l-[var(--danger)]" aria-labelledby="attention-h">
            <h3 id="attention-h" className="px-4 pt-4 pb-1">{tx('Needs attention', 'Necesita atención')}</h3>
            <ul className="divide-y">{rows}</ul>
          </section>
        ) : (
          <div className="card flex items-center gap-3 px-4 py-3 text-sm text-muted-foreground">
            <CheckCircle2Icon className="size-5 text-[var(--success)]" />
            {tx('Nothing late. You are up to date.', 'Nada atrasado. Estás al día.')}
          </div>
        )}

        <section className="card" aria-labelledby="today-h">
          <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
            <h3 id="today-h">{tx('Today', 'Hoy')}</h3>
            <div className="flex gap-1">
              {can('event', 'view') && <Link className="btn ghost small" to="/calendar">{tx('Calendar', 'Agenda')}</Link>}
              {can('task', 'view') && <Link className="btn ghost small" to="/tasks">{tx('Tasks', 'Tareas')}</Link>}
            </div>
          </div>
          {can('event', 'view') && todays.length > 0 && (
            <ul className="divide-y border-t">
              {todays.map((e) => (
                <li key={e.id}>
                  <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/50" onClick={() => setOpen(e.id)}>
                    <span className="w-14 shrink-0 text-sm font-semibold tabular-nums">{e.allDay ? tx('All day', 'Todo el día') : time(e.startAt)}</span>
                    <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: typeColor(e.type) }} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{name(e)}</span>
                      <span className="block truncate text-[13px] text-muted-foreground">{[types.label(e.type), e.buyers.map((b) => b.name).join(', '), e.location].filter(Boolean).join(' · ')}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {can('task', 'view') && dueToday.length > 0 && (
            <div className="border-t">
              <TaskList items={dueToday} />
            </div>
          )}
          {!todays.length && !dueToday.length && (
            <p className="border-t px-4 py-3 text-sm text-muted-foreground">{tx('No appointments or tasks for today.', 'Hoy no hay citas ni tareas.')}</p>
          )}
        </section>
      </div>

      <div className="stack">
        <div className="card grid grid-cols-3 divide-x text-center">
          <Link to="/calendar" className="px-2 py-3 hover:bg-accent/50">
            <span className="block text-xl font-semibold tabular-nums">{todays.length}</span>
            <span className="block text-xs text-muted-foreground">{tx('Appointments', 'Citas')}</span>
          </Link>
          <Link to="/tasks?view=today" className="px-2 py-3 hover:bg-accent/50">
            <span className="block text-xl font-semibold tabular-nums">{d.counts.today}</span>
            <span className="block text-xs text-muted-foreground">{tx('Due today', 'Para hoy')}</span>
          </Link>
          <Link to="/tasks" className="px-2 py-3 hover:bg-accent/50">
            <span className="block text-xl font-semibold tabular-nums">{d.counts.open}</span>
            <span className="block text-xs text-muted-foreground">{tx('Open tasks', 'Abiertas')}</span>
          </Link>
        </div>
        {aside}
      </div>
      {open && <EventDetailModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
