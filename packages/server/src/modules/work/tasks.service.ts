import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  RecordOwnership,
  TaskPriority,
  TaskRecurrence,
  WorkLinkObject,
  addDaysYmd,
  canDo,
  displayName,
  scopeOf,
  startOfDayInZone,
  weekStartYmd,
  ymdInZone,
} from '@realvilla/shared';
import { Brackets, DataSource, EntityManager, In } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { CalendarEvent, Task, User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactsService } from '../contacts/contacts.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { WorkLinksService } from './work-links.service';

export const TASK_VIEWS = ['today', 'overdue', 'week', 'open', 'done'] as const;
export type TaskView = (typeof TASK_VIEWS)[number];

export interface TaskInput {
  title: string;
  description?: string;
  dueAt?: string | null;
  dueAllDay?: boolean;
  priority?: TaskPriority;
  assigneeId?: string;
  objectKey?: WorkLinkObject | null;
  recordId?: string | null;
  eventId?: string | null;
  recurrence?: TaskRecurrence;
}

export interface TaskQuery {
  view?: TaskView;
  /** A user id, "me" (default) or "all" (needs view on all tasks). */
  assignee?: string;
  objectKey?: WorkLinkObject;
  recordId?: string;
  eventId?: string;
}

/** What the automations hand over to make a follow-up task. */
export interface AutoTaskInput {
  automationKey: string;
  title: string;
  description?: string;
  assigneeId: string;
  dueAt: Date;
  dueAllDay?: boolean;
  priority?: TaskPriority;
  objectKey?: WorkLinkObject | null;
  recordId?: string | null;
  eventId?: string | null;
}

/** Tasks and delegation (brief: "Tasks"). */
@Injectable()
export class TasksService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly links: WorkLinksService,
    private readonly contacts: ContactsService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  ownership(t: Pick<Task, 'createdById' | 'assigneeId'>): RecordOwnership {
    return { responsibleUserId: t.createdById, assignedUserIds: [t.assigneeId] };
  }

  async findOrFail(id: string) {
    const t = await this.db.getRepository(Task).findOne({ where: { id } });
    if (!t) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Task not found.' });
    return t;
  }

  async authorize(auth: AuthState, id: string, action: 'view' | 'edit' | 'delete' | 'assign') {
    const t = await this.findOrFail(id);
    if (!canDo(auth.access, 'task', action, this.ownership(t))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: action === 'view' ? 'You cannot open this task.' : 'You cannot change this task.' });
    }
    return t;
  }

  /** Start of today, start of tomorrow and the week, in the agency's time zone. */
  private async days(now = new Date()) {
    const { timeZone } = await this.settings.getAgency();
    const today = ymdInZone(now, timeZone);
    const week = weekStartYmd(today);
    return {
      timeZone,
      startToday: startOfDayInZone(today, timeZone),
      startTomorrow: startOfDayInZone(addDaysYmd(today, 1), timeZone),
      startWeek: startOfDayInZone(week, timeZone),
      startNextWeek: startOfDayInZone(addDaysYmd(week, 7), timeZone),
    };
  }

  // ---------- reading ----------

  async list(auth: AuthState, q: TaskQuery) {
    const scope = scopeOf(auth.access, 'task', 'view');
    if (scope === 'none') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot see tasks.' });
    const view = q.view ?? 'open';
    const now = new Date();
    const d = await this.days(now);
    const qb = this.db.getRepository(Task).createQueryBuilder('t');

    if (q.objectKey && q.recordId) {
      await this.links.check(auth, q.objectKey, q.recordId);
      qb.andWhere('t.object_key = :ok AND t.record_id = :rid', { ok: q.objectKey, rid: q.recordId });
    } else if (q.eventId) {
      qb.andWhere('t.event_id = :eid', { eid: q.eventId });
    } else {
      const assignee = !q.assignee || q.assignee === 'me' ? auth.user.id : q.assignee;
      if (assignee !== 'all') qb.andWhere('t.assignee_id = :assignee', { assignee });
    }
    // What the role may see.
    if (scope === 'own') qb.andWhere('t.created_by_id = :me', { me: auth.user.id });
    else if (scope === 'assigned') qb.andWhere('(t.created_by_id = :me OR t.assignee_id = :me)', { me: auth.user.id });

    const overdue = new Brackets((w) => {
      w.where('(t.due_all_day = true AND t.due_at < :startToday)', { startToday: d.startToday }).orWhere('(t.due_all_day = false AND t.due_at < :now)', { now });
    });
    switch (view) {
      case 'today':
        qb.andWhere(`t.status = 'open' AND t.due_at >= :startToday AND t.due_at < :startTomorrow`, d);
        if (!(q.objectKey && q.recordId)) {
          // A timed task due earlier today that has passed counts as overdue, not today.
          qb.andWhere('NOT (t.due_all_day = false AND t.due_at < :now)', { now });
        }
        break;
      case 'overdue':
        qb.andWhere(`t.status = 'open'`).andWhere(overdue);
        break;
      case 'week':
        qb.andWhere(`t.status = 'open' AND t.due_at >= :startWeek AND t.due_at < :startNextWeek`, d);
        break;
      case 'done':
        qb.andWhere(`t.status = 'done'`).orderBy('t.completed_at', 'DESC');
        break;
      default:
        qb.andWhere(`t.status = 'open'`);
    }
    if (view !== 'done') qb.orderBy('t.due_at', 'ASC', 'NULLS LAST').addOrderBy('t.created_at', 'ASC');
    const rows = await qb.take(view === 'done' ? 200 : 500).getMany();
    return this.present(rows, now, d.startToday);
  }

  async get(auth: AuthState, id: string) {
    const t = await this.authorize(auth, id, 'view');
    const d = await this.days();
    return (await this.present([t], new Date(), d.startToday))[0];
  }

  /** Counts for the menu and "my day". */
  async counts(auth: AuthState) {
    const now = new Date();
    const d = await this.days(now);
    const row = await this.db
      .getRepository(Task)
      .createQueryBuilder('t')
      .select(`count(*) FILTER (WHERE (t.due_all_day AND t.due_at < :startToday) OR (NOT t.due_all_day AND t.due_at < :now))`, 'overdue')
      .addSelect(`count(*) FILTER (WHERE t.due_at >= :startToday AND t.due_at < :startTomorrow AND NOT (NOT t.due_all_day AND t.due_at < :now))`, 'today')
      .addSelect('count(*)', 'open')
      .where(`t.status = 'open' AND t.assignee_id = :me`, { me: auth.user.id, now, ...d })
      .getRawOne<{ overdue: string; today: string; open: string }>();
    return { overdue: Number(row?.overdue ?? 0), today: Number(row?.today ?? 0), open: Number(row?.open ?? 0) };
  }

  async present(rows: Task[], now: Date, startToday: Date) {
    const userIds = [...new Set(rows.flatMap((t) => [t.assigneeId, t.createdById, t.completedById].filter(Boolean) as string[]))];
    const users = userIds.length ? await this.db.getRepository(User).find({ where: { id: In(userIds) } }) : [];
    const nameOf = new Map(users.map((u) => [u.id, displayName(u)]));
    const labels = await this.links.labels({
      buyer: rows.filter((t) => t.objectKey === 'buyer').map((t) => t.recordId!),
      owner: rows.filter((t) => t.objectKey === 'owner').map((t) => t.recordId!),
      property: rows.filter((t) => t.objectKey === 'property').map((t) => t.recordId!),
      deal: rows.filter((t) => t.objectKey === 'deal').map((t) => t.recordId!),
    });
    return rows.map((t) => ({
      ...t,
      assigneeName: nameOf.get(t.assigneeId) ?? '',
      createdByName: t.createdById ? (nameOf.get(t.createdById) ?? '') : '',
      completedByName: t.completedById ? (nameOf.get(t.completedById) ?? '') : '',
      record: t.objectKey && t.recordId ? (labels[t.objectKey].get(t.recordId) ?? { id: t.recordId, name: '' }) : null,
      overdue: t.status === 'open' && !!t.dueAt && (t.dueAllDay ? t.dueAt < startToday : t.dueAt < now),
    }));
  }

  // ---------- writing ----------

  private async parseDue(input: { dueAt?: string | null; dueAllDay?: boolean }) {
    if (!input.dueAt) return null;
    const allDay = input.dueAllDay ?? true;
    if (allDay && /^\d{4}-\d{2}-\d{2}$/.test(input.dueAt)) {
      const { timeZone } = await this.settings.getAgency();
      return startOfDayInZone(input.dueAt, timeZone);
    }
    const d = new Date(input.dueAt);
    if (Number.isNaN(d.getTime())) throw new BadRequestException({ code: 'VALIDATION', message: 'Give a valid due date.' });
    return d;
  }

  /** Giving a task to someone else is delegation: it needs "assign" on all tasks. */
  private async checkAssignee(auth: AuthState, assigneeId: string) {
    if (assigneeId !== auth.user.id && scopeOf(auth.access, 'task', 'assign') !== 'all') {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot give tasks to other people.' });
    }
    const u = await this.db.getRepository(User).findOne({ where: { id: assigneeId } });
    if (!u || u.status === 'deactivated') throw new BadRequestException({ code: 'VALIDATION', message: 'Choose an active user.' });
    return u;
  }

  private async checkLinks(auth: AuthState, input: Pick<TaskInput, 'objectKey' | 'recordId' | 'eventId'>) {
    if (!!input.objectKey !== !!input.recordId) throw new BadRequestException({ code: 'VALIDATION', message: 'Link a task to a record with both its type and its id.' });
    if (input.objectKey && input.recordId) await this.links.check(auth, input.objectKey, input.recordId);
    if (input.eventId) {
      const e = await this.db.getRepository(CalendarEvent).findOne({ where: { id: input.eventId } });
      if (!e) throw new BadRequestException({ code: 'VALIDATION', message: 'That appointment does not exist.' });
    }
  }

  async create(auth: AuthState, input: TaskInput, meta: RequestMeta) {
    const assigneeId = input.assigneeId ?? auth.user.id;
    if (!canDo(auth.access, 'task', 'create', { responsibleUserId: auth.user.id })) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot add tasks.' });
    }
    await this.checkAssignee(auth, assigneeId);
    await this.checkLinks(auth, input);
    const repo = this.db.getRepository(Task);
    const saved = await repo.save(
      repo.create({
        title: input.title.trim().slice(0, 300),
        description: (input.description ?? '').slice(0, 5000),
        dueAt: await this.parseDue(input),
        dueAllDay: input.dueAllDay ?? true,
        priority: input.priority ?? 'normal',
        status: 'open',
        assigneeId,
        createdById: auth.user.id,
        objectKey: input.objectKey ?? null,
        recordId: input.recordId ?? null,
        eventId: input.eventId ?? null,
        recurrence: input.recurrence ?? 'none',
      }),
    );
    await this.audit.log({ userId: auth.user.id, action: 'task.created', objectKey: 'task', recordId: saved.id, after: saved, meta });
    if (assigneeId !== auth.user.id) await this.tellAssignee(auth, saved);
    return this.get(auth, saved.id);
  }

  async update(auth: AuthState, id: string, input: Partial<TaskInput>, meta: RequestMeta) {
    const before = await this.authorize(auth, id, 'edit');
    const reassigned = input.assigneeId !== undefined && input.assigneeId !== before.assigneeId;
    if (reassigned) {
      await this.authorize(auth, id, 'assign');
      await this.checkAssignee(auth, input.assigneeId!);
    }
    const links = {
      objectKey: input.objectKey === undefined ? before.objectKey : input.objectKey,
      recordId: input.recordId === undefined ? before.recordId : input.recordId,
      eventId: input.eventId === undefined ? before.eventId : input.eventId,
    };
    if (links.objectKey !== before.objectKey || links.recordId !== before.recordId || links.eventId !== before.eventId) await this.checkLinks(auth, links);
    const next: Task = {
      ...before,
      ...links,
      title: input.title !== undefined ? input.title.trim().slice(0, 300) : before.title,
      description: input.description !== undefined ? input.description.slice(0, 5000) : before.description,
      dueAllDay: input.dueAllDay ?? before.dueAllDay,
      dueAt: input.dueAt !== undefined ? await this.parseDue({ dueAt: input.dueAt, dueAllDay: input.dueAllDay ?? before.dueAllDay }) : before.dueAt,
      priority: input.priority ?? before.priority,
      recurrence: input.recurrence ?? before.recurrence,
      assigneeId: input.assigneeId ?? before.assigneeId,
    };
    const saved = await this.db.getRepository(Task).save(next);
    await this.audit.log({ userId: auth.user.id, action: reassigned ? 'task.reassigned' : 'task.updated', objectKey: 'task', recordId: id, before, after: saved, meta });
    if (reassigned && saved.assigneeId !== auth.user.id) await this.tellAssignee(auth, saved);
    return this.get(auth, id);
  }

  async complete(auth: AuthState, id: string, meta: RequestMeta) {
    const t = await this.authorize(auth, id, 'edit');
    if (t.status === 'done') return this.get(auth, id);
    await this.db.transaction(async (tx) => {
      await tx.getRepository(Task).update({ id }, { status: 'done', completedAt: new Date(), completedById: auth.user.id });
      if (t.objectKey && t.recordId) {
        await this.contacts.addActivity(tx, t.objectKey, t.recordId, 'task_done', auth.user.id, t.title, { taskId: t.id });
      }
      if (t.recurrence !== 'none' && t.dueAt) await this.spawnNext(tx, t);
    });
    await this.audit.log({ userId: auth.user.id, action: 'task.completed', objectKey: 'task', recordId: id, meta });
    // Delegation: the person who asked for it hears that it is done.
    if (t.createdById && t.createdById !== auth.user.id) {
      await this.notifications.notify([t.createdById], {
        type: 'task_done',
        title: { en: `Task done: ${t.title}`, es: `Tarea hecha: ${t.title}` },
        body: { en: `By ${displayName(auth.user)}`, es: `Por ${displayName(auth.user)}` },
        objectKey: 'task',
        recordId: t.id,
      });
    }
    return this.get(auth, id);
  }

  async reopen(auth: AuthState, id: string, meta: RequestMeta) {
    const t = await this.authorize(auth, id, 'edit');
    if (t.status === 'open') return this.get(auth, id);
    await this.db.getRepository(Task).update({ id }, { status: 'open', completedAt: null, completedById: null });
    await this.audit.log({ userId: auth.user.id, action: 'task.reopened', objectKey: 'task', recordId: id, meta });
    return this.get(auth, id);
  }

  async remove(auth: AuthState, id: string, meta: RequestMeta) {
    const t = await this.authorize(auth, id, 'delete');
    await this.db.getRepository(Task).delete({ id });
    await this.audit.log({ userId: auth.user.id, action: 'task.deleted', objectKey: 'task', recordId: id, before: t, meta });
  }

  /** The next occurrence of a recurring task, from its due date (not from today), skipping past dates. */
  private async spawnNext(tx: EntityManager, t: Task) {
    const step = (d: Date) => {
      const n = new Date(d);
      if (t.recurrence === 'daily') n.setUTCDate(n.getUTCDate() + 1);
      else if (t.recurrence === 'weekly') n.setUTCDate(n.getUTCDate() + 7);
      else n.setUTCMonth(n.getUTCMonth() + 1);
      return n;
    };
    let due = step(t.dueAt!);
    const now = new Date();
    for (let i = 0; i < 400 && due < now; i++) due = step(due);
    const repo = tx.getRepository(Task);
    await repo.save(
      repo.create({
        title: t.title,
        description: t.description,
        dueAt: due,
        dueAllDay: t.dueAllDay,
        priority: t.priority,
        status: 'open',
        assigneeId: t.assigneeId,
        createdById: t.createdById,
        objectKey: t.objectKey,
        recordId: t.recordId,
        recurrence: t.recurrence,
      }),
    );
  }

  private async tellAssignee(auth: AuthState, t: Task) {
    await this.notifications.notify([t.assigneeId], {
      type: 'task_assigned',
      title: { en: `New task: ${t.title}`, es: `Nueva tarea: ${t.title}` },
      body: { en: `From ${displayName(auth.user)}`, es: `De ${displayName(auth.user)}` },
      objectKey: 'task',
      recordId: t.id,
    });
  }

  // ---------- for the automations ----------

  /** Makes a follow-up task once per automation key. Returns null when it already exists. */
  async createAuto(input: AutoTaskInput) {
    const repo = this.db.getRepository(Task);
    const exists = await repo.findOne({ where: { automationKey: input.automationKey } });
    if (exists) return null;
    try {
      return await repo.save(
        repo.create({
          title: input.title.slice(0, 300),
          description: input.description ?? '',
          dueAt: input.dueAt,
          dueAllDay: input.dueAllDay ?? true,
          priority: input.priority ?? 'normal',
          status: 'open',
          assigneeId: input.assigneeId,
          createdById: null,
          objectKey: input.objectKey ?? null,
          recordId: input.recordId ?? null,
          eventId: input.eventId ?? null,
          recurrence: 'none',
          automationKey: input.automationKey,
        }),
      );
    } catch (e) {
      // Another run made it first (unique key).
      if ((e as { code?: string }).code === '23505') return null;
      throw e;
    }
  }
}
