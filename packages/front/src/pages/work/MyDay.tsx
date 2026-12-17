import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { Loading } from '../../ui';
import { type CalEvent, EventDetailModal, sameDay, type TaskItem, TaskList, typeColor, useEventName, useEventTypes, useTime } from './shared';

interface MyDay {
  events: CalEvent[];
  today: TaskItem[];
  overdue: TaskItem[];
  counts: { overdue: number; today: number; open: number };
  pendingReports: CalEvent[];
}

/** The top of the home page: today's appointments, tasks due and viewings to report on. */
export function MyDayPanel() {
  const { tx } = useI18n();
  const { me, can } = useSession();
  const types = useEventTypes();
  const name = useEventName();
  const { time, day } = useTime();
  const [open, setOpen] = useState<string | null>(null);
  const show = can('event', 'view') || can('task', 'view');
  const q = useQuery({ queryKey: ['my-day'], queryFn: () => api.get<MyDay>('/work/my-day'), enabled: show, refetchInterval: 120_000 });
  if (!show) return null;
  if (q.isLoading || !q.data) return <div className="card"><Loading /></div>;
  const d = q.data;
  const now = new Date();
  const todays = d.events
    .filter((e) => sameDay(new Date(e.startAt), now) && e.status !== 'cancelled' && (e.userId === me?.user.id || e.attendeeUserIds.includes(me?.user.id ?? '')))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const tasks = [...d.overdue, ...d.today.filter((t) => !d.overdue.some((o) => o.id === t.id))];

  return (
    <div className="stack">
      <div className="kpis">
        <Link to="/calendar" className="card kpi">
          <span className="small muted">{tx('Appointments today', 'Citas hoy')}</span>
          <strong>{todays.length}</strong>
        </Link>
        <Link to="/tasks?view=today" className="card kpi">
          <span className="small muted">{tx('Tasks due today', 'Tareas para hoy')}</span>
          <strong>{d.counts.today}</strong>
        </Link>
        <Link to="/tasks?view=overdue" className={`card kpi${d.counts.overdue ? ' alarm' : ''}`}>
          <span className="small muted">{tx('Overdue tasks', 'Tareas atrasadas')}</span>
          <strong>{d.counts.overdue}</strong>
        </Link>
        <Link to="/calendar" className={`card kpi${d.pendingReports.length ? ' alarm' : ''}`}>
          <span className="small muted">{tx('Viewing reports to write', 'Informes de visita pendientes')}</span>
          <strong>{d.pendingReports.length}</strong>
        </Link>
      </div>

      <div className="grid-2">
        {can('event', 'view') && (
          <div className="card">
            <div className="card-pad row between" style={{ paddingBottom: 8 }}>
              <h3>{tx('Today', 'Hoy')}</h3>
              <Link className="btn ghost small" to="/calendar">{tx('Open calendar', 'Abrir agenda')}</Link>
            </div>
            {todays.length || d.pendingReports.length ? (
              <table className="table">
                <tbody>
                  {todays.map((e) => (
                    <tr key={e.id} className="clickable" onClick={() => setOpen(e.id)}>
                      <td style={{ width: 8, padding: 0, background: typeColor(e.type) }} />
                      <td style={{ width: 60, whiteSpace: 'nowrap' }} className="small">{e.allDay ? tx('All day', 'Todo el día') : time(e.startAt)}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{name(e)}</div>
                        <div className="small muted">
                          {[types.label(e.type), e.buyers.map((b) => b.name).join(', '), e.location].filter(Boolean).join(' · ')}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {d.pendingReports.map((e) => (
                    <tr key={`r-${e.id}`} className="clickable" onClick={() => setOpen(e.id)}>
                      <td style={{ width: 8, padding: 0, background: typeColor(e.type) }} />
                      <td style={{ width: 60 }} className="small muted">{day(e.startAt)}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{name(e)}</div>
                        <span className="badge warn">{tx('Report missing', 'Falta informe')}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="empty">{tx('No appointments today.', 'Hoy no hay citas.')}</div>
            )}
          </div>
        )}
        {can('task', 'view') && (
          <div className="card">
            <div className="card-pad row between" style={{ paddingBottom: 8 }}>
              <h3>{tx('Tasks for today', 'Tareas de hoy')}</h3>
              <Link className="btn ghost small" to="/tasks">{tx('All tasks', 'Todas las tareas')}</Link>
            </div>
            <TaskList items={tasks} empty={tx('Nothing due today.', 'Nada para hoy.')} />
          </div>
        )}
      </div>
      {open && <EventDetailModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
