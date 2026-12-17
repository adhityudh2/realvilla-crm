import { Controller, Get, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { SUPER_ADMIN_ROLE_KEY } from '@realvilla/shared';
import { In, IsNull, Repository } from 'typeorm';
import { Auth, AuthState } from '../../common/request-context';
import { Notification, Role, User } from '../../entities';

export interface NotifyInput {
  type: string;
  title: string;
  body?: string;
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
    for (const userId of ids) {
      const dedupeKey = input.dedupeKey ? `${input.dedupeKey}:${userId}` : null;
      if (dedupeKey && (await this.repo.exist({ where: { dedupeKey } }))) continue;
      await this.repo
        .createQueryBuilder()
        .insert()
        .values({
          userId,
          type: input.type,
          title: input.title.slice(0, 250),
          body: input.body ?? '',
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
    return { items, unread };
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
