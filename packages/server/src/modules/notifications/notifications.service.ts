import { Controller, Get, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { SUPER_ADMIN_ROLE_KEY, notificationGroup } from '@realvilla/shared';
import { In, IsNull, Repository } from 'typeorm';
import { Auth, AuthState } from '../../common/request-context';
import { Notification, Role, User } from '../../entities';

/** Text in both languages; each person gets theirs. */
export type Localized = string | { en: string; es: string };

export interface NotifyInput {
  type: string;
  title: Localized;
  body?: Localized;
  objectKey?: string | null;
  recordId?: string | null;
  /** One notification per user and key, ever. */
  dedupeKey?: string;
}

/** In-app notification centre (brief: "Notifications"). Email and WhatsApp come with the integrations. */
@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification) private readonly repo: Repository<Notification>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  /** Sends to each user once. Returns the users who got it now. */
  async notify(userIds: (string | null | undefined)[], input: NotifyInput): Promise<string[]> {
    const ids = [...new Set(userIds.filter((x): x is string => !!x))];
    const sent: string[] = [];
    const people = ids.length ? await this.users.find({ where: { id: In(ids) }, select: { id: true, locale: true, mutedNotifications: true } }) : [];
    const locales = new Map(people.map((u) => [u.id, u.locale] as const));
    // People can turn off groups of notifications for themselves; a type outside every group always goes.
    const group = notificationGroup(input.type);
    const muted = new Set(group ? people.filter((u) => (u.mutedNotifications ?? []).includes(group)).map((u) => u.id) : []);
    const text = (t: Localized | undefined, userId: string) => (t === undefined ? '' : typeof t === 'string' ? t : t[locales.get(userId) === 'en' ? 'en' : 'es']);
    for (const userId of ids) {
      if (muted.has(userId)) continue;
      const dedupeKey = input.dedupeKey ? `${input.dedupeKey}:${userId}` : null;
      if (dedupeKey && (await this.repo.exist({ where: { dedupeKey } }))) continue;
      await this.repo
        .createQueryBuilder()
        .insert()
        .values({
          userId,
          type: input.type,
          title: text(input.title, userId).slice(0, 250),
          body: text(input.body, userId),
          objectKey: input.objectKey ?? null,
          recordId: input.recordId ?? null,
          dedupeKey,
        })
        .orIgnore()
        .execute();
      sent.push(userId);
    }
    return sent;
  }

  /** Active users with one of these roles. */
  async usersWithRoles(roleKeys: string[]): Promise<string[]> {
    if (!roleKeys.length) return [];
    const rows = await this.users
      .createQueryBuilder('u')
      .innerJoin(Role, 'r', 'r.id = u.role_id')
      .where('r.key IN (:...keys)', { keys: roleKeys })
      .andWhere(`u.status = 'active'`)
      .select('u.id', 'id')
      .getRawMany<{ id: string }>();
    return rows.map((r) => r.id);
  }

  managers() {
    return this.usersWithRoles(['manager', SUPER_ADMIN_ROLE_KEY]);
  }

  async list(userId: string) {
    const [items, unread] = await Promise.all([
      this.repo.find({ where: { userId }, order: { createdAt: 'DESC' }, take: 50 }),
      this.repo.count({ where: { userId, readAt: IsNull() } }),
    ]);
    // Internal deduplication keys can include ids outside the recipient's scope.
    return { items: items.map(({ dedupeKey: _key, ...item }) => item), unread };
  }

  async markRead(userId: string, ids?: string[]) {
    await this.repo.update(ids?.length ? { userId, id: In(ids), readAt: IsNull() } : { userId, readAt: IsNull() }, { readAt: new Date() });
  }
}

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@Auth() a: AuthState) {
    return this.notifications.list(a.user.id);
  }

  @Post('read')
  async readAll(@Auth() a: AuthState) {
    await this.notifications.markRead(a.user.id);
    return { ok: true };
  }

  @Post(':id/read')
  async readOne(@Auth() a: AuthState, @Param('id', ParseUUIDPipe) id: string) {
    await this.notifications.markRead(a.user.id, [id]);
    return { ok: true };
  }
}
