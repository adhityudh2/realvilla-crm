import { Injectable } from '@nestjs/common';
import { orderByExpression, parseSort } from '../../common/sort';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from '../../entities';
import type { RequestMeta } from '../../common/request-context';

export interface AuditInput {
  userId: string | null;
  action: string;
  objectKey?: string | null;
  recordId?: string | null;
  summary?: string;
  before?: unknown;
  after?: unknown;
  meta?: RequestMeta;
}

const SECRET_KEYS = /password|secret|token|recovery/i;

/** Strip secrets so they never reach the audit log. */
const scrub = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEYS.test(k) ? '[redacted]' : scrub(v)]),
    );
  }
  return value;
};

@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  async log(input: AuditInput): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await this.repo.insert(<any>{
      userId: input.userId,
      action: input.action,
      objectKey: input.objectKey ?? null,
      recordId: input.recordId ?? null,
      summary: input.summary ?? '',
      before: input.before === undefined ? null : (scrub(input.before) as object),
      after: input.after === undefined ? null : (scrub(input.after) as object),
      ip: input.meta?.ip ?? '',
      userAgent: input.meta?.userAgent ?? '',
    });
  }

  async search(q: {
    userId?: string;
    objectKey?: string;
    recordId?: string;
    action?: string;
    from?: string;
    to?: string;
    sort?: string;
    page: number;
    pageSize: number;
  }) {
    const qb = this.repo.createQueryBuilder('a');
    const column = parseSort(q.sort, ['when', 'who', 'what'] as const);
    if (!column || column.key === 'when') qb.orderBy('a.id', column?.dir ?? 'DESC');
    else
      orderByExpression(
        qb,
        column.key === 'what' ? 'a.action' : `(SELECT LOWER(u.first_name || ' ' || u.last_name) FROM "user" u WHERE u.id = a.user_id)`,
        column.dir,
        'a.id',
      );
    if (q.userId) qb.andWhere('a.user_id = :userId', { userId: q.userId });
    if (q.objectKey) qb.andWhere('a.object_key = :objectKey', { objectKey: q.objectKey });
    if (q.recordId) qb.andWhere('a.record_id = :recordId', { recordId: q.recordId });
    if (q.action) qb.andWhere('a.action ILIKE :action', { action: `${q.action}%` });
    if (q.from) qb.andWhere('a.at >= :from', { from: q.from });
    if (q.to) qb.andWhere('a.at < :to', { to: q.to });
    const [items, total] = await qb
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();
    return { items, total, page: q.page, pageSize: q.pageSize };
  }
}
