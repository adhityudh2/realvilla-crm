import { useActivityActor } from '@/components/activity-actor';
import { StatusIcon } from '@/components/status-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type BuyerSearchCriteria, type ContactObject } from '@realvilla/shared';
import { CheckIcon, ChevronDownIcon, MailIcon, MessageCircleIcon, PhoneIcon, PlusIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { api } from '../../api';
import { useSession } from '../../auth';
import { FieldValue } from '../../FieldInput';
import { useI18n } from '../../i18n';
import { wallYmd } from '../../lib/zone';
import type { FieldMeta } from '../../types';
import { formatPrice } from '../properties/shared';
import { TaskModal, type TaskItem } from '../work/shared';
import { ACTIVITY_LABELS, OBJECTS, useStages, waNumber, type Activity, type ContactDetail } from './shared';

/**
 * The pipeline as steps. Done steps are filled, the current one stands out, and stages off the main path
 * (lost, on hold) sit in a small menu at the end, so the path reads left to right (audit, "Buyer detail").
 */
export function StageStepper({ object, current, onPick, disabled }: { object: ContactObject; current: string; onPick?: (key: string) => void; disabled?: boolean }) {
  const { tx, pick } = useI18n();
  const { stages, stage } = useStages(object);
  const active = stages.filter((s) => s.isActive || s.key === current);
  const path = active.filter((s) => s.kind === 'open' || s.kind === 'won');
  const off = active.filter((s) => s.kind !== 'open' && s.kind !== 'won');
  const at = path.findIndex((s) => s.key === current);
  const now = stage(current);
  const offNow = at < 0 && now;
  // On a phone the steps scroll sideways, so bring the current one into view.
  const hereRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    hereRef.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [current]);
  return (
    <div className="flex items-stretch gap-1">
      <ol className="m-0 flex min-w-0 flex-1 list-none gap-1 overflow-x-auto p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label={tx('Stage', 'Etapa')}>
        {path.map((s, i) => {
          const done = at >= 0 && i < at;
          const here = i === at;
          return (
            <li key={s.key} className="min-w-fit flex-1 sm:min-w-0" ref={here ? hereRef : undefined}>
              <button
                type="button"
                disabled={disabled || !onPick || here}
                onClick={() => onPick?.(s.key!)}
                title={pick(s.labelEn, s.labelEs)}
                aria-current={here ? 'step' : undefined}
                className={cn(
                  'flex h-8 w-full items-center justify-center gap-1 rounded-md border px-3 text-xs whitespace-nowrap transition-colors',
                  done && 'border-transparent bg-[var(--gold-soft)] text-[var(--gold-dark)]',
                  here && 'border-transparent bg-primary font-semibold text-primary-foreground disabled:opacity-100',
                  !done && !here && 'bg-card text-muted-foreground',
                  onPick && !disabled && !here && 'hover:border-brand hover:text-foreground',
                  'disabled:cursor-default',
                )}
              >
                <StatusIcon value={s.key!} stage={s} inherit={here} />
                <span className="sm:truncate">{pick(s.labelEn, s.labelEs)}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {off.length > 0 && (onPick || offNow) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={disabled || !onPick}>
            <Button variant="outline" size="sm" className={cn('h-8 shrink-0 bg-card text-xs', offNow && 'border-destructive/50 text-destructive')}>
              {offNow && <StatusIcon value={current} stage={now} />}
              {offNow ? pick(now.labelEn, now.labelEs) : tx('Other', 'Otro estado')}
              <ChevronDownIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {off.filter((s) => s.key !== current).map((s) => (
              <DropdownMenuItem key={s.key} onSelect={() => onPick?.(s.key!)}><StatusIcon value={s.key!} stage={s} />{pick(s.labelEn, s.labelEs)}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function SectionCard({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={cn('gap-0 py-0', className)}>
      <CardHeader className="px-4 pt-4 pb-2">
        <CardTitle className="text-sm font-semibold">{title}</CardTitle>
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent className="px-4 pb-4">{children}</CardContent>
    </Card>
  );
}

/** The record's next open task, ready to tick off, with the others counted below it. */
export function NextStepCard({ object, recordId, recordName }: { object: ContactObject; recordId: string; recordName: string }) {
  const { tx, formatDate } = useI18n();
  const { can } = useSession();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const params = new URLSearchParams({ view: 'open', assignee: 'all', objectKey: object, recordId });
  const q = useQuery({ queryKey: ['tasks', 'record', params.toString()], queryFn: () => api.get<TaskItem[]>(`/tasks?${params}`), enabled: can('task', 'view') });
  const done = useMutation({
    mutationFn: (id: string) => api.post(`/tasks/${id}/complete`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['my-day'] });
      qc.invalidateQueries({ queryKey: ['contact'] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    },
  });
  if (!can('task', 'view')) return null;
  const open = [...(q.data ?? [])].sort((a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999'));
  const next = open[0];
  const now = new Date();
  const late = next?.dueAt && (next.dueAllDay ? wallYmd(new Date(next.dueAt)) < wallYmd(now) : new Date(next.dueAt) < now);
  return (
    <SectionCard
      title={tx('Next step', 'Próximo paso')}
      className={late ? 'border-l-4 border-l-destructive' : undefined}
      action={can('task', 'create') && <Button variant="ghost" size="sm" onClick={() => setAdding(true)}><PlusIcon />{tx('Task', 'Tarea')}</Button>}
    >
      {q.isLoading ? (
        <div className="h-10" />
      ) : next ? (
        <div className="flex items-start gap-3">
          <button
            type="button"
            className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border border-border hover:border-brand hover:bg-accent"
            disabled={done.isPending}
            onClick={() => done.mutate(next.id)}
            aria-label={tx(`Mark "${next.title}" done`, `Marcar "${next.title}" como hecha`)}
          >
            <CheckIcon className="size-3 opacity-0 hover:opacity-100" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-sm font-medium">{next.title}</p>
            <p className={cn('m-0 text-xs tabular-nums', late ? 'font-medium text-destructive' : 'text-muted-foreground')}>
              {next.dueAt ? `${late ? `${tx('Late', 'Atrasada')} · ` : ''}${formatDate(next.dueAt, !next.dueAllDay)}` : tx('No date', 'Sin fecha')}
              {next.assigneeName && ` · ${next.assigneeName}`}
            </p>
            {open.length > 1 && <p className="m-0 mt-1 text-xs text-muted-foreground">{tx(`${open.length - 1} more open`, `${open.length - 1} más pendientes`)}</p>}
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <p className="m-0 text-sm text-muted-foreground">{tx('Nothing planned. Plan the next contact.', 'Nada previsto. Planifica el próximo contacto.')}</p>
          {can('task', 'create') && <Button size="sm" variant="outline" onClick={() => setAdding(true)}>{tx('Plan', 'Planificar')}</Button>}
        </div>
      )}
      {adding && <TaskModal defaults={{ objectKey: object, record: { id: recordId, name: recordName }, eventId: null }} onClose={() => setAdding(false)} />}
    </SectionCard>
  );
}

/** What the buyer is looking for, in one or two lines, with a link to change it. */
export function SearchSummary({ criteria, maxBudget, onEdit }: { criteria: BuyerSearchCriteria; maxBudget?: number | null; onEdit: () => void }) {
  const { tx, pick, locale } = useI18n();
  const labels = useStages('buyer');
  const item = (list: string, k: string) => {
    const i = labels.list(list).find((x) => x.key === k);
    return i ? pick(i.labelEn, i.labelEs) : k;
  };
  const parts = [
    criteria.propertyTypes.map((k) => item('property_types', k)).join(', '),
    criteria.locations.map((k) => item('municipalities', k)).join(', '),
    criteria.minBedrooms ? tx(`${criteria.minBedrooms}+ bedrooms`, `${criteria.minBedrooms}+ dormitorios`) : '',
    criteria.minPrice || criteria.maxPrice
      ? [criteria.minPrice ? formatPrice(criteria.minPrice, locale) : '', criteria.maxPrice ? formatPrice(criteria.maxPrice, locale) : ''].filter(Boolean).join(' – ')
      : maxBudget
        ? tx(`Up to ${formatPrice(maxBudget, locale)}`, `Hasta ${formatPrice(maxBudget, locale)}`)
        : '',
  ].filter(Boolean);
  return (
    <SectionCard title={tx('Looking for', 'Busca')} action={parts.length > 0 && <Button variant="ghost" size="sm" onClick={onEdit}>{tx('Change', 'Cambiar')}</Button>}>
      {parts.length ? (
        <p className="m-0 text-sm tabular-nums">{parts.join(' · ')}</p>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <p className="m-0 text-sm text-muted-foreground">{tx('No search yet, so no matches.', 'Aún sin búsqueda, así que sin coincidencias.')}</p>
          <Button size="sm" variant="outline" onClick={onEdit}>{tx('Add search', 'Añadir búsqueda')}</Button>
        </div>
      )}
    </SectionCard>
  );
}

type MatchRow = { score: number | null; state: string | null; property: { id: string; reference: string; title: string; price: number | null; municipality: string | null } };

/** The three best matches; the full list is on the Search tab. */
export function TopMatches({ buyerId, onMore }: { buyerId: string; onMore: () => void }) {
  const { tx, locale } = useI18n();
  const { can } = useSession();
  const q = useQuery({
    queryKey: ['matches', 'buyer', buyerId, false],
    queryFn: () => api.get<{ hasSearch: boolean; items: MatchRow[] }>(`/matching/buyers/${buyerId}?includeRejected=false`),
    enabled: can('property', 'view'),
  });
  if (!can('property', 'view') || !q.data?.hasSearch) return null;
  const top = q.data.items.slice(0, 3);
  return (
    <SectionCard title={tx('Best matches', 'Mejores coincidencias')} action={q.data.items.length > 3 && <Button variant="ghost" size="sm" onClick={onMore}>{tx(`See all ${q.data.items.length}`, `Ver las ${q.data.items.length}`)}</Button>}>
      {top.length ? (
        <ul className="m-0 -mx-4 list-none p-0">
          {top.map((m) => (
            <li key={m.property.id} className="border-t first:border-t-0">
              <Link to={`/properties/${m.property.id}`} className="flex items-center gap-3 px-4 py-2 no-underline hover:bg-accent/50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{m.property.title}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">{m.property.reference}</span>
                </span>
                <span className="shrink-0 text-right text-sm tabular-nums">
                  <span className="block font-medium text-foreground">{m.property.price ? formatPrice(m.property.price, locale) : '—'}</span>
                  {m.score !== null && <span className="block text-xs text-muted-foreground">{m.score}%</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{tx('No available property fits yet.', 'Aún no encaja ningún inmueble disponible.')}</p>
      )}
    </SectionCard>
  );
}

/** The last few timeline entries; the full timeline and the log form are on the Activity tab. */
export function RecentActivity({ object, c, onMore }: { object: ContactObject; c: ContactDetail; onMore: () => void }) {
  const { tx, formatDate } = useI18n();
  const actorFor = useActivityActor();
  const base = `${OBJECTS[object].api}/${c.id}`;
  const list = useQuery({ queryKey: ['contact', object, c.id, 'timeline'], queryFn: () => api.get<Activity[]>(`${base}/timeline`) });
  const label = (t: string) => (ACTIVITY_LABELS[t] ? tx(ACTIVITY_LABELS[t][0], ACTIVITY_LABELS[t][1]) : t.replace(/_/g, ' '));
  const items = (list.data ?? []).slice(0, 4);
  return (
    <SectionCard title={tx('Latest activity', 'Última actividad')} action={<Button variant="ghost" size="sm" onClick={onMore}>{tx('All activity', 'Toda la actividad')}</Button>}>
      {items.length ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {items.map((a) => {
            const actor = actorFor(a.userId);
            return (
              <li key={a.id} className="flex gap-3">
                {actor.avatar}
                <div className="min-w-0">
                  <p className="m-0 text-sm">
                    <span className="font-medium">{label(a.type)}</span>
                    <span className="text-xs text-muted-foreground tabular-nums"> · {formatDate(a.occurredAt, true)} · {actor.name}</span>
                  </p>
                  {a.body && <p className="m-0 line-clamp-2 text-sm text-muted-foreground">{a.body}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{list.isLoading ? ' ' : tx('Nothing logged yet.', 'Aún no hay nada registrado.')}</p>
      )}
    </SectionCard>
  );
}

/**
 * How to reach the person. Their preferred channel is the one big button, the others are icons beside it
 * (audit, rule 3).
 */
export function ContactActions({ c }: { c: ContactDetail }) {
  const { tx } = useI18n();
  const wa = waNumber((c.whatsapp as string | null) || c.phone);
  const channels = [
    c.phone && { key: 'phone', href: `tel:${c.phone}`, label: tx('Call', 'Llamar'), icon: <PhoneIcon /> },
    wa && { key: 'whatsapp', href: `https://wa.me/${wa}`, label: 'WhatsApp', icon: <MessageCircleIcon />, external: true },
    c.email && { key: 'email', href: `mailto:${c.email}`, label: 'Email', icon: <MailIcon /> },
  ].filter(Boolean) as { key: string; href: string; label: string; icon: ReactNode; external?: boolean }[];
  if (!channels.length) return null;
  const preferred = channels.find((x) => x.key === c.preferredChannel) ?? channels.find((x) => x.key === 'whatsapp') ?? channels[0]!;
  const rest = channels.filter((x) => x !== preferred);
  const ext = (x: { external?: boolean }) => (x.external ? { target: '_blank', rel: 'noreferrer noopener' } : {});
  return (
    <div className="flex items-center gap-1.5">
      <Button asChild>
        <a href={preferred.href} {...ext(preferred)}>{preferred.icon}{preferred.label}</a>
      </Button>
      {rest.map((x) => (
        <Button key={x.key} asChild variant="outline" size="icon" className="bg-card">
          <a href={x.href} aria-label={x.label} title={x.label} {...ext(x)}>{x.icon}</a>
        </Button>
      ))}
    </div>
  );
}

/** Contact details and the key facts, read-only. Editing happens in the drawer. */
export function FactsCard({ c, facts, onEdit }: { c: ContactDetail; facts: { field: FieldMeta; value: unknown }[]; onEdit?: () => void }) {
  const { tx, pick } = useI18n();
  const shown = facts.filter((f) => f.value !== null && f.value !== undefined && f.value !== '' && !(Array.isArray(f.value) && !f.value.length));
  return (
    <SectionCard title={tx('Details', 'Datos')} action={onEdit && <Button variant="ghost" size="sm" onClick={onEdit}>{tx('Edit', 'Editar')}</Button>}>
      <dl className="m-0 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-1 text-sm">
        {c.phone && (
          <>
            <dt className="py-1 text-muted-foreground">{tx('Phone', 'Teléfono')}</dt>
            <dd className="m-0 py-1 tabular-nums"><a href={`tel:${c.phone}`}>{c.phone}</a></dd>
          </>
        )}
        {c.email && (
          <>
            <dt className="py-1 text-muted-foreground">Email</dt>
            <dd className="m-0 truncate py-1"><a href={`mailto:${c.email}`}>{c.email}</a></dd>
          </>
        )}
        {shown.map(({ field, value }) => (
          <div key={field.name} className="contents">
            <dt className="py-1 text-muted-foreground">{pick(field.labelEn, field.labelEs)}</dt>
            <dd className="m-0 min-w-0 [&>div]:min-h-0 [&>div]:py-1">
              <FieldValue field={field} value={value} />
            </dd>
          </div>
        ))}
      </dl>
      {!c.phone && !c.email && !shown.length && <p className="m-0 text-sm text-muted-foreground">{tx('No details yet.', 'Aún sin datos.')}</p>}
    </SectionCard>
  );
}
