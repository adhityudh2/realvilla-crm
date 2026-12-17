import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading } from '../../ui';
import { useDirectory } from '../properties/shared';
import { type TaskItem, TaskList, TaskModal } from './shared';

type TaskView = 'today' | 'overdue' | 'week' | 'open' | 'done';

const VIEWS: { key: TaskView; en: string; es: string }[] = [
  { key: 'today', en: 'Today', es: 'Hoy' },
  { key: 'overdue', en: 'Overdue', es: 'Atrasadas' },
  { key: 'week', en: 'This week', es: 'Esta semana' },
  { key: 'open', en: 'All open', es: 'Todas pendientes' },
  { key: 'done', en: 'Done', es: 'Hechas' },
];

/** Everyone's to-do list: what is due today, what is late, and what was done. */
export function TasksPage() {
  const { tx } = useI18n();
  const { can, scope } = useSession();
  const directory = useDirectory();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.find((v) => v.key === params.get('view'))?.key ?? 'today') as TaskView;
  const assignee = params.get('assignee') ?? 'me';
  const [adding, setAdding] = useState(false);
  const seeTeam = scope('task', 'view') === 'all';

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    next.set(k, v);
    setParams(next, { replace: true });
  };

  const q = useQuery({
    queryKey: ['tasks', 'page', view, assignee],
    queryFn: () => api.get<TaskItem[]>(`/tasks?view=${view}&assignee=${seeTeam ? assignee : 'me'}`),
    placeholderData: keepPreviousData,
    enabled: can('task', 'view'),
  });
  const counts = useQuery({ queryKey: ['tasks', 'counts'], queryFn: () => api.get<{ overdue: number; today: number; open: number }>('/tasks/counts'), enabled: can('task', 'view') });

  if (!can('task', 'view')) {
    return (
      <div className="page">
        <div className="alert error">{tx('Your role cannot see tasks.', 'Tu rol no puede ver tareas.')}</div>
      </div>
    );
  }

  // The counts are the user's own, so they show only on their own list.
  const count = (k: TaskView) => (seeTeam && assignee !== 'me' ? undefined : k === 'today' ? counts.data?.today : k === 'overdue' ? counts.data?.overdue : k === 'open' ? counts.data?.open : undefined);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{tx('Tasks', 'Tareas')}</h1>
          <p>{tx('Calls to make, documents to chase and follow-ups, with who does each.', 'Llamadas, documentos pendientes y seguimientos, con quién se encarga de cada uno.')}</p>
        </div>
        {can('task', 'create') && <button className="btn primary" onClick={() => setAdding(true)}>{tx('New task', 'Nueva tarea')}</button>}
      </div>

      <div className="tabs">
        {VIEWS.map((v) => {
          const n = count(v.key);
          return (
            <button key={v.key} className={view === v.key ? 'active' : ''} onClick={() => set('view', v.key)}>
              {tx(v.en, v.es)}
              {!!n && (
                <span className={`badge${v.key === 'overdue' ? ' danger' : ''}`} style={{ marginLeft: 6 }}>
                  {n}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {seeTeam && (
        <div className="card filters">
          <select className="input" value={assignee} onChange={(e) => set('assignee', e.target.value)} aria-label={tx('Assigned to', 'Asignada a')}>
            <option value="me">{tx('My tasks', 'Mis tareas')}</option>
            <option value="all">{tx('Everyone', 'Todo el equipo')}</option>
            {directory.data?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.firstName} {u.lastName}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="card">
        {q.error ? (
          <div className="card-pad"><ErrorAlert error={q.error} /></div>
        ) : q.isLoading ? (
          <Loading />
        ) : (
          <TaskList
            items={q.data ?? []}
            empty={
              view === 'overdue'
                ? tx('Nothing is late.', 'No hay nada atrasado.')
                : view === 'done'
                  ? tx('No finished tasks yet.', 'Aún no hay tareas hechas.')
                  : tx('Nothing due here.', 'No hay nada pendiente aquí.')
            }
          />
        )}
      </div>

      {adding && <TaskModal onClose={() => setAdding(false)} />}
    </div>
  );
}
