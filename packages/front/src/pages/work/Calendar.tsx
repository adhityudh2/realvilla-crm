import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { useMemo, useState } from 'react';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { Avatar, avatarColor, ErrorAlert, Loading } from '../../ui';
import { useDirectory } from '../properties/shared';
import { fromWallTime, wallHours, wallYmd } from '@/lib/zone';
import { addDays, type CalEvent, EventDetailModal, EventModal, roundedNow, sameDay, startOfWeek, typeColor, useEventName, useEventTypes, useTime, ymd } from './shared';
import { useOpenFromUrl } from '../../hooks/use-open-from-url';

type View = 'day' | 'week' | 'month';

const FIRST_HOUR = 7;
const LAST_HOUR = 22;
const HOUR_PX = 48;

/** The team calendar: a day, a week or a month, for yourself or for several people at once. */
export function CalendarPage() {
  const { tx } = useI18n();
  const { me, can, scope } = useSession();
  const directory = useDirectory();
  const types = useEventTypes();
  const { month, longDay, day } = useTime();
  const [view, setView] = useState<View>('week');
  const [anchor, setAnchor] = useState(() => new Date());
  const [people, setPeople] = useState<string[]>(() => (me ? [me.user.id] : []));
  const [creating, setCreating] = useState<Date | null>(null);
  useOpenFromUrl(() => setCreating(roundedNow()), can('event', 'create'));
  const [open, setOpen] = useState<string | null>(null);
  const seeTeam = scope('event', 'view') === 'all';

  const range = useMemo(() => {
    if (view === 'day') {
      const from = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
      return { from, to: addDays(from, 1) };
    }
    if (view === 'week') {
      const from = startOfWeek(anchor);
      return { from, to: addDays(from, 7) };
    }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const from = startOfWeek(first);
    const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1);
    return { from, to: addDays(startOfWeek(addDays(last, -1)), 7) };
  }, [view, anchor]);

  const users = seeTeam && people.length ? people : me ? [me.user.id] : [];
  // The grid's days are agency days, so the range asked for runs from the agency's midnight.
  const atMidnight = (d: Date) => fromWallTime({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: 0, min: 0 }).toISOString();
  const from = atMidnight(range.from);
  const to = atMidnight(range.to);
  const q = useQuery({
    queryKey: ['calendar', 'range', from, to, users.join(',')],
    queryFn: () => api.get<CalEvent[]>(`/calendar/events?from=${from}&to=${to}&userIds=${users.join(',')}`),
    placeholderData: keepPreviousData,
    enabled: can('event', 'view'),
  });
  const pending = useQuery({ queryKey: ['calendar', 'pending-reports'], queryFn: () => api.get<CalEvent[]>('/calendar/pending-reports'), enabled: can('event', 'view') });

  const colorOf = (userId: string) => avatarColor(directory.data?.find((u) => u.id === userId)?.avatarColor);
  const multi = users.length > 1;

  const step = (n: number) => {
    if (view === 'day') setAnchor(addDays(anchor, n));
    else if (view === 'week') setAnchor(addDays(anchor, 7 * n));
    else setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + n, 1));
  };
  const title =
    view === 'day' ? longDay(anchor) : view === 'week' ? `${day(range.from)} – ${day(addDays(range.to, -1))}` : month(anchor);
  const heading = title.charAt(0).toUpperCase() + title.slice(1);

  if (!can('event', 'view')) {
    return (
      <div className="page">
        <div className="alert error">{tx('Your role cannot see the calendar.', 'Tu rol no puede ver la agenda.')}</div>
      </div>
    );
  }

  return (
    <div className="page wide">
      <PageHeader
        title={tx('Calendar', 'Agenda')}
        description={tx('Viewings, valuations and meetings, with a check for clashes.', 'Visitas, valoraciones y reuniones, con aviso de solapes.')}
        actions={
          can('event', 'create') && (
            <Button onClick={() => setCreating(roundedNow())}>
              <PlusIcon />
              {tx('New appointment', 'Nueva cita')}
            </Button>
          )
        }
      />

      {!!pending.data?.length && (
        <div className="alert warn" style={{ marginBottom: 16 }}>
          {tx(
            `${pending.data.length} viewing${pending.data.length === 1 ? '' : 's'} still need a report.`,
            `${pending.data.length} visita${pending.data.length === 1 ? '' : 's'} sin informe.`,
          )}{' '}
          {pending.data.slice(0, 3).map((e) => (
            <a key={e.id} href="#" style={{ marginLeft: 8 }} onClick={(ev) => (ev.preventDefault(), setOpen(e.id))}>
              {e.property?.reference ?? e.title} · {day(e.startAt)}
            </a>
          ))}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => setAnchor(new Date())}>{tx('Today', 'Hoy')}</Button>
          <Button size="icon" variant="ghost" className="size-8" onClick={() => step(-1)} aria-label={tx('Previous', 'Anterior')}><ChevronLeftIcon /></Button>
          <Button size="icon" variant="ghost" className="size-8" onClick={() => step(1)} aria-label={tx('Next', 'Siguiente')}><ChevronRightIcon /></Button>
          <strong className="ml-1 truncate font-sans text-base font-semibold tabular-nums">{heading}</strong>
        </div>
        <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={(v) => v && setView(v as View)} className="bg-card">
          <ToggleGroupItem value="day">{tx('Day', 'Día')}</ToggleGroupItem>
          <ToggleGroupItem value="week">{tx('Week', 'Semana')}</ToggleGroupItem>
          <ToggleGroupItem value="month">{tx('Month', 'Mes')}</ToggleGroupItem>
        </ToggleGroup>
      </div>

      {/* Whose calendars show: a ticked, filled chip is on; a hollow one is off (audit, "Agenda"). */}
      {seeTeam && directory.data && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label={tx('Whose calendar', 'De quién es la agenda')}>
          <span className="mr-1 text-xs text-muted-foreground tabular-nums">
            {tx(`Showing ${users.length} of ${directory.data.length}`, `Mostrando ${users.length} de ${directory.data.length}`)}
          </span>
          {directory.data.map((u) => {
            const on = users.includes(u.id);
            const color = avatarColor(u.avatarColor);
            return (
              <button
                key={u.id}
                type="button"
                aria-pressed={on}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[13px] transition-colors',
                  on ? 'font-medium text-foreground' : 'border-dashed text-muted-foreground hover:text-foreground',
                )}
                style={on ? { borderColor: color, background: `${color}26` } : undefined}
                onClick={() => setPeople(on ? (users.length > 1 ? users.filter((x) => x !== u.id) : users) : [...users, u.id])}
              >
                <Avatar name={`${u.firstName} ${u.lastName}`} color={color} src={u.avatarUrl} size={20} />
                {on && <CheckIcon className="size-3.5" style={{ color }} />}
                {u.firstName} {u.lastName}
              </button>
            );
          })}
          <span className="ml-1 flex gap-1">
            {users.length < directory.data.length && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setPeople(directory.data!.map((u) => u.id))}>{tx('Everyone', 'Todos')}</Button>}
            {me && (users.length > 1 || users[0] !== me.user.id) && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setPeople([me.user.id])}>{tx('Only me', 'Solo yo')}</Button>}
          </span>
        </div>
      )}

      {q.error && <ErrorAlert error={q.error} />}
      {q.isLoading ? (
        <Loading />
      ) : view === 'month' ? (
        <MonthGrid
          from={range.from}
          to={range.to}
          anchor={anchor}
          events={q.data ?? []}
          color={(e) => (multi ? colorOf(e.userId) : typeColor(e.type))}
          onOpen={setOpen}
          onDay={(d) => (setAnchor(d), setView('day'))}
        />
      ) : (
        <TimeGrid
          days={view === 'day' ? [range.from] : Array.from({ length: 7 }, (_, i) => addDays(range.from, i))}
          events={q.data ?? []}
          color={(e) => (multi ? colorOf(e.userId) : typeColor(e.type))}
          onOpen={setOpen}
          onSlot={can('event', 'create') ? setCreating : undefined}
        />
      )}

      <div className="cal-legend small muted">
        {multi
          ? tx('Colours show whose appointment it is.', 'Los colores indican de quién es la cita.')
          : types.items.map((t) => (
              <span key={t.key}>
                <span className="dot" style={{ background: typeColor(t.key!) }} /> {types.label(t.key!)}
              </span>
            ))}
      </div>

      {creating && <EventModal defaults={{ start: creating }} onClose={() => setCreating(null)} />}
      {open && <EventDetailModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function TimeGrid({ days, events, color, onOpen, onSlot }: { days: Date[]; events: CalEvent[]; color: (e: CalEvent) => string; onOpen: (id: string) => void; onSlot?: (d: Date) => void }) {
  const { tx } = useI18n();
  const { time, weekday } = useTime();
  const name = useEventName();
  // The grid opens at 07:00 but stretches to show an early or late appointment instead of pinning it to the edge.
  const timed = events.filter((e) => !e.allDay);
  const first = Math.min(FIRST_HOUR, ...timed.map((e) => Math.floor(wallHours(e.startAt))));
  const last = Math.max(LAST_HOUR, ...timed.map((e) => (wallYmd(e.endAt) === wallYmd(e.startAt) ? Math.ceil(wallHours(e.endAt)) : 24)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const todayYmd = wallYmd(new Date());
  const isToday = (d: Date) => ymd(d) === todayYmd;
  const now = (wallHours(new Date()) - first) * HOUR_PX;

  return (
    <div className="card cal-grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(110px, 1fr))` }}>
      <div className="cal-corner" />
      {days.map((d) => (
        <div key={ymd(d)} className={`cal-dayhead${isToday(d) ? ' today' : ''}`}>
          <span>{weekday(d)}</span> <strong>{d.getDate()}</strong>
        </div>
      ))}
      <div className="cal-corner small muted">{tx('All day', 'Todo el día')}</div>
      {days.map((d) => (
        <div key={`ad-${ymd(d)}`} className="cal-allday">
          {events
            .filter((e) => e.allDay && new Date(e.startAt) < addDays(d, 1) && new Date(e.endAt) > d)
            .map((e) => (
              <button key={e.id} className="cal-pill" style={{ background: color(e) }} onClick={() => onOpen(e.id)}>
                {name(e)}
              </button>
            ))}
        </div>
      ))}
      <div className="cal-hours">
        {hours.map((h) => (
          <div key={h} style={{ height: HOUR_PX }} className="small muted">{`${String(h).padStart(2, '0')}:00`}</div>
        ))}
      </div>
      {days.map((d) => {
        const dayEvents = timed.filter((e) => wallYmd(e.startAt) === ymd(d));
        const placed = layout(dayEvents);
        return (
          <div key={`col-${ymd(d)}`} className="cal-col" style={{ height: hours.length * HOUR_PX }}>
            {hours.map((h) => (
              <div
                key={h}
                className="cal-slot"
                style={{ height: HOUR_PX }}
                onClick={onSlot ? () => onSlot(fromWallTime({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h, min: 0 })) : undefined}
              />
            ))}
            {isToday(d) && now > 0 && now < hours.length * HOUR_PX && <div className="cal-now" style={{ top: now }} />}
            {placed.map(({ e, col, cols }) => {
              const top = Math.max(0, (wallHours(e.startAt) - first) * HOUR_PX);
              const ends = wallYmd(e.endAt) === ymd(d) ? wallHours(e.endAt) : 24;
              const bottom = Math.min(hours.length * HOUR_PX, (ends - first) * HOUR_PX);
              return (
                <button
                  key={e.id}
                  className={`cal-event${e.status === 'cancelled' ? ' cancelled' : ''}`}
                  style={{ top, height: Math.max(22, bottom - top - 2), left: `${(col / cols) * 100}%`, width: `calc(${100 / cols}% - 4px)`, borderLeftColor: color(e) }}
                  onClick={() => onOpen(e.id)}
                  title={name(e)}
                >
                  <span className="small">{time(e.startAt)}</span> <strong>{name(e)}</strong>
                  {e.buyers.length > 0 && <div className="small muted">{e.buyers.map((b) => b.name).join(', ')}</div>}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/** Whether an appointment falls on this grid day, timed ones read on the agency's clock. */
function fallsOn(e: CalEvent, d: Date) {
  if (e.allDay) return new Date(e.startAt) < addDays(d, 1) && new Date(e.endAt) > d;
  const day = ymd(d);
  return wallYmd(e.startAt) <= day && day <= wallYmd(new Date(new Date(e.endAt).getTime() - 1));
}

/** Puts appointments that overlap side by side. */
function layout(events: CalEvent[]) {
  const sorted = [...events].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const out: { e: CalEvent; col: number; cols: number }[] = [];
  let group: { e: CalEvent; col: number; cols: number }[] = [];
  let groupEnd = '';
  const flush = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1));
    for (const g of group) out.push({ ...g, cols });
    group = [];
    groupEnd = '';
  };
  for (const e of sorted) {
    if (group.length && e.startAt >= groupEnd) flush();
    const used = group.filter((g) => g.e.endAt > e.startAt).map((g) => g.col);
    let col = 0;
    while (used.includes(col)) col++;
    group.push({ e, col, cols: 1 });
    if (e.endAt > groupEnd) groupEnd = e.endAt;
  }
  if (group.length) flush();
  return out;
}

function MonthGrid({ from, to, anchor, events, color, onOpen, onDay }: { from: Date; to: Date; anchor: Date; events: CalEvent[]; color: (e: CalEvent) => string; onOpen: (id: string) => void; onDay: (d: Date) => void }) {
  const { tx } = useI18n();
  const { time, weekday } = useTime();
  const name = useEventName();
  const days: Date[] = [];
  for (let d = from; d < to; d = addDays(d, 1)) days.push(d);
  const today = new Date();
  return (
    <div className="card cal-month">
      {days.slice(0, 7).map((d) => (
        <div key={`h-${ymd(d)}`} className="cal-dayhead">{weekday(d)}</div>
      ))}
      {days.map((d) => {
        const list = events.filter((e) => fallsOn(e, d)).sort((a, b) => a.startAt.localeCompare(b.startAt));
        return (
          <div key={ymd(d)} className={`cal-cell${d.getMonth() !== anchor.getMonth() ? ' other' : ''}${sameDay(d, today) ? ' today' : ''}`}>
            <button className="cal-date" onClick={() => onDay(d)}>{d.getDate()}</button>
            {list.slice(0, 3).map((e) => (
              <button key={e.id} className="cal-line" onClick={() => onOpen(e.id)}>
                <span className="dot" style={{ background: color(e) }} />
                {!e.allDay && <span className="muted">{time(e.startAt)}</span>} {name(e)}
              </button>
            ))}
            {list.length > 3 && (
              <button className="cal-line muted" onClick={() => onDay(d)}>
                {tx(`${list.length - 3} more`, `${list.length - 3} más`)}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
