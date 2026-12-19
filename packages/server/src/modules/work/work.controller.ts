import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  EVENT_STATUSES,
  MATCH_STATES,
  SUPER_ADMIN_ROLE_KEY,
  TASK_PRIORITIES,
  TASK_RECURRENCES,
  VIEWING_OUTCOMES,
  WORK_LINK_OBJECTS,
  WorkLinkObject,
  canDoAny,
} from '@realvilla/shared';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { MatchingService } from '../matching/matching.service';
import { AutomationsService } from './automations.service';
import { CalendarService } from './calendar.service';
import { TASK_VIEWS, TaskView, TasksService } from './tasks.service';

const Id = (name = 'id') => Param(name, ParseUUIDPipe);
const uuid = z.string().uuid();
const iso = z.string().datetime({ offset: true });

const eventSchema = z.object({
  type: z.string().trim().min(1).max(60),
  title: z.string().max(200).optional(),
  startAt: iso,
  endAt: iso,
  allDay: z.boolean().optional(),
  location: z.string().max(300).optional(),
  notes: z.string().max(5000).optional(),
  userId: uuid.optional(),
  attendeeUserIds: z.array(uuid).max(20).optional(),
  propertyId: uuid.nullable().optional(),
  buyerIds: z.array(uuid).max(20).optional(),
  ownerId: uuid.nullable().optional(),
  force: z.boolean().optional(),
});
const eventPatch = eventSchema.partial();
const reportSchema = z.object({
  entries: z
    .array(z.object({ buyerId: uuid, outcome: z.enum(VIEWING_OUTCOMES), rating: z.number().int().min(1).max(5).nullable().optional(), comment: z.string().max(2000).optional() }))
    .min(1)
    .max(20),
  notes: z.string().max(5000).optional(),
});

const due = z.union([iso, z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);
const taskSchema = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(5000).optional(),
  dueAt: due.nullable().optional(),
  dueAllDay: z.boolean().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  assigneeId: uuid.optional(),
  objectKey: z.enum(WORK_LINK_OBJECTS).nullable().optional(),
  recordId: uuid.nullable().optional(),
  eventId: uuid.nullable().optional(),
  recurrence: z.enum(TASK_RECURRENCES).optional(),
});
const taskPatch = taskSchema.partial();

const markSchema = z.object({ propertyId: uuid, state: z.enum(MATCH_STATES).nullable() });
const sendSchema = z.object({ propertyIds: z.array(uuid).min(1).max(20), channel: z.enum(['email', 'whatsapp']), locale: z.enum(['en', 'es']).optional(), text: z.string().max(10_000).optional() });
const previewSchema = z.object({ propertyIds: z.array(uuid).min(1).max(20), locale: z.enum(['en', 'es']).optional() });

const eventLinkObject = (v?: string): 'buyer' | 'owner' | 'property' | undefined => (['buyer', 'owner', 'property'].includes(v ?? '') ? (v as 'buyer' | 'owner' | 'property') : undefined);
const linkObject = (v?: string): WorkLinkObject | undefined => (WORK_LINK_OBJECTS as readonly string[]).includes(v ?? '') ? (v as WorkLinkObject) : undefined;

@Controller()
export class WorkController {
  constructor(
    private readonly calendar: CalendarService,
    private readonly tasks: TasksService,
    private readonly matching: MatchingService,
    private readonly automations: AutomationsService,
  ) {}

  // ---------- calendar ----------

  @Get('calendar/events')
  events(@Auth() auth: AuthState, @Query() q: Record<string, string | undefined>) {
    if (!q.from || !q.to) throw new BadRequestException({ code: 'VALIDATION', message: 'Give from and to.' });
    const userIds = q.userIds ? q.userIds.split(',').filter((u) => uuid.safeParse(u).success).slice(0, 50) : undefined;
    return this.calendar.list(auth, { from: q.from, to: q.to, userIds, objectKey: eventLinkObject(q.objectKey), recordId: q.recordId && uuid.safeParse(q.recordId).success ? q.recordId : undefined });
  }

  @Get('calendar/pending-reports')
  pendingReports(@Auth() auth: AuthState) {
    return this.calendar.pendingReports(auth);
  }

  @Get('calendar/events/:id')
  event(@Auth() auth: AuthState, @Id() id: string) {
    return this.calendar.get(auth, id);
  }

  @Post('calendar/events')
  createEvent(@Auth() auth: AuthState, @Body(new ZodPipe(eventSchema)) body: z.infer<typeof eventSchema>, @Meta() meta: RequestMeta) {
    return this.calendar.create(auth, body, meta);
  }

  @Patch('calendar/events/:id')
  updateEvent(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(eventPatch)) body: z.infer<typeof eventPatch>, @Meta() meta: RequestMeta) {
    return this.calendar.update(auth, id, body, meta);
  }

  @Put('calendar/events/:id/status')
  eventStatus(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(z.object({ status: z.enum(EVENT_STATUSES) }))) body: { status: (typeof EVENT_STATUSES)[number] }, @Meta() meta: RequestMeta) {
    return this.calendar.setStatus(auth, id, body.status, meta);
  }

  @Post('calendar/events/:id/report')
  report(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(reportSchema)) body: z.infer<typeof reportSchema>, @Meta() meta: RequestMeta) {
    return this.calendar.report(auth, id, body, meta);
  }

  @Get('calendar/events/:id/confirmation/:buyerId')
  confirmation(@Auth() auth: AuthState, @Id() id: string, @Id('buyerId') buyerId: string) {
    return this.calendar.confirmation(auth, id, buyerId);
  }

  @Delete('calendar/events/:id')
  @HttpCode(204)
  async removeEvent(@Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    await this.calendar.remove(auth, id, meta);
  }

  // ---------- tasks ----------

  @Get('tasks')
  listTasks(@Auth() auth: AuthState, @Query() q: Record<string, string | undefined>) {
    const view = (TASK_VIEWS as readonly string[]).includes(q.view ?? '') ? (q.view as TaskView) : undefined;
    const assignee = q.assignee === 'all' || q.assignee === 'me' || (q.assignee && uuid.safeParse(q.assignee).success) ? q.assignee : undefined;
    return this.tasks.list(auth, {
      view,
      assignee,
      objectKey: linkObject(q.objectKey),
      recordId: q.recordId && uuid.safeParse(q.recordId).success ? q.recordId : undefined,
      eventId: q.eventId && uuid.safeParse(q.eventId).success ? q.eventId : undefined,
    });
  }

  @Get('tasks/counts')
  taskCounts(@Auth() auth: AuthState) {
    return this.tasks.counts(auth);
  }

  @Get('tasks/:id')
  task(@Auth() auth: AuthState, @Id() id: string) {
    return this.tasks.get(auth, id);
  }

  @Post('tasks')
  createTask(@Auth() auth: AuthState, @Body(new ZodPipe(taskSchema)) body: z.infer<typeof taskSchema>, @Meta() meta: RequestMeta) {
    return this.tasks.create(auth, body, meta);
  }

  @Patch('tasks/:id')
  updateTask(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(taskPatch)) body: z.infer<typeof taskPatch>, @Meta() meta: RequestMeta) {
    return this.tasks.update(auth, id, body, meta);
  }

  @Post('tasks/:id/complete')
  complete(@Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    return this.tasks.complete(auth, id, meta);
  }

  @Post('tasks/:id/reopen')
  reopen(@Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    return this.tasks.reopen(auth, id, meta);
  }

  @Delete('tasks/:id')
  @HttpCode(204)
  async removeTask(@Auth() auth: AuthState, @Id() id: string, @Meta() meta: RequestMeta) {
    await this.tasks.remove(auth, id, meta);
  }

  // ---------- my day ----------

  /** The home page: today's appointments, tasks due, viewing reports to write. */
  @Get('work/my-day')
  async myDay(@Auth() auth: AuthState) {
    const now = new Date();
    const start = new Date(now);
    start.setUTCHours(0, 0, 0, 0);
    const canCalendar = canDoAny(auth.access, 'event', 'view');
    const canTasks = canDoAny(auth.access, 'task', 'view');
    const [events, today, overdue, counts, reports] = await Promise.all([
      canCalendar ? this.calendar.list(auth, { from: new Date(start.getTime() - 86_400_000).toISOString(), to: new Date(start.getTime() + 2 * 86_400_000).toISOString() }) : [],
      canTasks ? this.tasks.list(auth, { view: 'today' }) : [],
      canTasks ? this.tasks.list(auth, { view: 'overdue' }) : [],
      canTasks ? this.tasks.counts(auth) : { overdue: 0, today: 0, open: 0 },
      canCalendar ? this.calendar.pendingReports(auth) : [],
    ]);
    return { events, today, overdue, counts, pendingReports: reports };
  }

  // ---------- matching ----------

  @Get('matching/buyers/:id')
  buyerMatches(@Auth() auth: AuthState, @Id() id: string, @Query('includeRejected') includeRejected?: string) {
    return this.matching.forBuyer(auth, id, { includeRejected: includeRejected === 'true' });
  }

  @Put('matching/buyers/:id')
  mark(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(markSchema)) body: z.infer<typeof markSchema>, @Meta() meta: RequestMeta) {
    return this.matching.mark(auth, id, body.propertyId, body.state, meta);
  }

  /** The message that would go to the buyer, to read before sending. */
  @Post('matching/buyers/:id/preview')
  async preview(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(previewSchema)) body: z.infer<typeof previewSchema>) {
    return this.matching.preview(auth, id, body.propertyIds, body.locale);
  }

  @Post('matching/buyers/:id/send')
  send(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(sendSchema)) body: z.infer<typeof sendSchema>, @Meta() meta: RequestMeta) {
    return this.matching.send(auth, id, body, meta);
  }

  @Post('matching/properties/:id/request')
  requestMatches(@Auth() auth: AuthState, @Id() id: string, @Body(new ZodPipe(z.object({ agentId: uuid }))) body: { agentId: string }, @Meta() meta: RequestMeta) {
    return this.matching.requestMatches(auth, id, body.agentId, meta);
  }

  @Get('matching/properties/:id')
  propertyMatches(@Auth() auth: AuthState, @Id() id: string) {
    return this.matching.forProperty(auth, id);
  }

  // ---------- automations ----------

  /** Runs the follow-up rules now (admin), e.g. after changing their settings. */
  @Post('settings/automations/run')
  @HttpCode(200)
  async runAutomations(@Auth() auth: AuthState) {
    if (auth.access.role.key !== SUPER_ADMIN_ROLE_KEY) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the main admin can run the automations by hand.' });
    return this.automations.runAll();
  }
}
