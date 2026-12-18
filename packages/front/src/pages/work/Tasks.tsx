import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PlusIcon } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { SelectField } from '@/components/select-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
      <PageHeader
        title={tx('Tasks', 'Tareas')}
        description={tx('Calls to make, documents to chase and follow-ups, with who does each.', 'Llamadas, documentos pendientes y seguimientos, con quién se encarga de cada uno.')}
        actions={
          can('task', 'create') && (
            <Button onClick={() => setAdding(true)}>
              <PlusIcon />
              {tx('New task', 'Nueva tarea')}
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={view} onValueChange={(v) => set('view', v)} className="min-w-0">
          <TabsList className="h-auto w-full justify-start overflow-x-auto bg-muted/70 sm:w-auto">
            {VIEWS.map((v) => {
              const n = count(v.key);
              return (
                <TabsTrigger key={v.key} value={v.key} className="flex-none gap-1.5">
                  {tx(v.en, v.es)}
                  {!!n && <Badge variant={v.key === 'overdue' ? 'danger' : 'muted'} className="h-5 min-w-5 px-1.5 tabular-nums">{n}</Badge>}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>
        {seeTeam && (
          <SelectField
            className="sm:w-56"
            value={assignee}
            onChange={(v) => set('assignee', v || 'me')}
            aria-label={tx('Assigned to', 'Asignada a')}
            options={[
              { value: 'me', label: tx('My tasks', 'Mis tareas') },
              { value: 'all', label: tx('Everyone', 'Todo el equipo') },
              ...(directory.data ?? []).map((u, i) => ({ value: u.id, label: `${u.firstName} ${u.lastName}`.trim(), separator: i === 0 })),
            ]}
          />
        )}
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        {q.error ? (
          <div className="p-4"><ErrorAlert error={q.error} /></div>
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
