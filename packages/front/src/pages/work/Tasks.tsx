import { userOption } from '@/components/record-select';
import { UsersIcon } from 'lucide-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PlusIcon } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { SelectField } from '@/components/select-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { wallYmd } from '../../lib/zone';
import { ErrorAlert, Loading } from '../../ui';
import { useDirectory } from '../properties/shared';
import { type TaskItem, TaskList, TaskModal } from './shared';
import { useOpenFromUrl } from '../../hooks/use-open-from-url';

type TaskView = 'open' | 'done';
type Bucket = 'overdue' | 'today' | 'tomorrow' | 'later' | 'none';

const BUCKETS: { key: Bucket; en: string; es: string }[] = [
  { key: 'overdue', en: 'Overdue', es: 'Atrasadas' },
  { key: 'today', en: 'Today', es: 'Hoy' },
  { key: 'tomorrow', en: 'Tomorrow', es: 'Mañana' },
  { key: 'later', en: 'Later', es: 'Más tarde' },
  { key: 'none', en: 'No date', es: 'Sin fecha' },
];

const dayDiff = (iso: string) => Math.round((Date.parse(`${wallYmd(iso)}T12:00:00`) - Date.parse(`${wallYmd(new Date())}T12:00:00`)) / 86_400_000);
const bucketOf = (t: TaskItem): Bucket => {
  if (t.overdue) return 'overdue';
  if (!t.dueAt) return 'none';
  const d = dayDiff(t.dueAt);
  return d <= 0 ? 'today' : d === 1 ? 'tomorrow' : 'later';
};

/** Everyone's to-do list, grouped by when it is due (audit, "Tareas"). */
export function TasksPage() {
  const { tx } = useI18n();
  const { me, can, scope } = useSession();
  const directory = useDirectory();
  const [params, setParams] = useSearchParams();
  // Older links used today, overdue, week and open; all of them now land on the grouped list.
  const view: TaskView = params.get('view') === 'done' ? 'done' : 'open';
  const assignee = params.get('assignee') ?? 'me';
  const [adding, setAdding] = useState(false);
  useOpenFromUrl(() => setAdding(true));
  const seeTeam = scope('task', 'view') === 'all';
  const who = seeTeam ? assignee : 'me';

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    next.set(k, v);
    setParams(next, { replace: true });
  };

  const q = useQuery({
    queryKey: ['tasks', 'page', view, who],
    queryFn: () => api.get<TaskItem[]>(`/tasks?view=${view}&assignee=${who}`),
    placeholderData: keepPreviousData,
    enabled: can('task', 'view'),
  });

  if (!can('task', 'view')) {
    return (
      <div className="page">
        <div className="alert error">{tx('Your role cannot see tasks.', 'Tu rol no puede ver tareas.')}</div>
      </div>
    );
  }

  const items = q.data ?? [];
  const groups = BUCKETS.map((b) => ({ ...b, items: items.filter((t) => bucketOf(t) === b.key) })).filter((g) => g.items.length);
  const overdue = view === 'open' ? (groups.find((g) => g.key === 'overdue')?.items.length ?? 0) : 0;
  const showAssignee = who !== 'me';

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

      {/* Tabs and the person filter on one row (audit, rule 2). */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Tabs value={view} onValueChange={(v) => set('view', v)}>
          <TabsList>
            <TabsTrigger value="open" className="gap-1.5">
              {tx('To do', 'Pendientes')}
              {overdue > 0 && <Badge variant="danger" className="h-5 min-w-5 px-1.5 tabular-nums">{overdue}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="done">{tx('Done', 'Hechas')}</TabsTrigger>
          </TabsList>
        </Tabs>
        {seeTeam && (
          <SelectField
            className="w-full sm:w-56"
            value={assignee}
            onChange={(v) => set('assignee', v || 'me')}
            aria-label={tx('Assigned to', 'Asignada a')}
            options={[
              { ...(me && userOption(me.user)), value: 'me', label: tx('My tasks', 'Mis tareas') },
              { value: 'all', icon: <UsersIcon />, label: tx('Everyone', 'Todo el equipo') },
              ...(directory.data ?? []).map((u, i) => ({ ...userOption(u), separator: i === 0 })),
            ]}
          />
        )}
      </div>

      {q.error ? (
        <ErrorAlert error={q.error} />
      ) : q.isLoading ? (
        <Loading />
      ) : view === 'done' ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          <TaskList items={items} showAssignee={showAssignee} empty={tx('No finished tasks yet.', 'Aún no hay tareas hechas.')} />
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-xl border bg-card">
          <TaskList items={[]} empty={tx('Nothing to do. New tasks and follow-ups show here.', 'Nada pendiente. Aquí aparecen las tareas y seguimientos nuevos.')} />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((g) => (
            <section key={g.key} className="overflow-hidden rounded-xl border bg-card" aria-label={tx(g.en, g.es)}>
              <h2 className={cn('m-0 flex items-center gap-2 border-b px-4 py-2 font-sans text-sm font-semibold normal-case tracking-normal', g.key === 'overdue' ? 'bg-destructive/5 text-destructive' : 'bg-muted/40')}>
                {tx(g.en, g.es)}
                <span className={cn('tabular-nums', g.key === 'overdue' ? '' : 'font-normal text-muted-foreground')}>{g.items.length}</span>
              </h2>
              <TaskList items={g.items} showAssignee={showAssignee} />
            </section>
          ))}
        </div>
      )}

      {adding && <TaskModal onClose={() => setAdding(false)} />}
    </div>
  );
}
