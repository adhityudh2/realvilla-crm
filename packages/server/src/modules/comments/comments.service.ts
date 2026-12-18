import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, PipeTransform, Post } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  COMMENT_MAX_LENGTH,
  COMMENT_MAX_MENTIONS,
  COMMENT_OBJECTS,
  CommentObject,
  RecordOwnership,
  SUPER_ADMIN_ROLE_KEY,
  canDo,
  displayName,
} from '@realvilla/shared';
import { DataSource, In } from 'typeorm';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { RecordComment, User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { ContactsService } from '../contacts/contacts.service';
import { DealAccessService } from '../deals/deal-access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PropertiesService } from '../properties/properties.service';
import { SettingsService } from '../settings/settings.service';

interface Target {
  own: RecordOwnership;
  /** What the record is called in a notification. */
  label: string;
}

const snippet = (s: string) => (s.length > 160 ? `${s.slice(0, 157).trimEnd()}…` : s);

/**
 * Team comments on buyers, owners, properties and deals, with @mentions.
 * Reading and writing need the right to open the record. Only people who may open it hear about a mention,
 * so a comment never reaches someone the record is hidden from.
 */
@Injectable()
export class CommentsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly contacts: ContactsService,
    private readonly properties: PropertiesService,
    private readonly deals: DealAccessService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly authService: AuthService,
    private readonly settings: SettingsService,
  ) {}

  private async target(object: CommentObject, id: string): Promise<Target> {
    if (object === 'buyer' || object === 'owner') {
      const r = await this.contacts.findOrFail(object, id);
      return { own: await this.contacts.ownership(object, r), label: displayName(r) };
    }
    if (object === 'property') {
      const p = await this.properties.findOrFail(id);
      return { own: await this.properties.ownership(p), label: p.reference };
    }
    const d = await this.deals.findOrFail(id);
    const ref = d.propertyId ? (await this.properties.findOrFail(d.propertyId).catch(() => null))?.reference : null;
    return { own: await this.deals.ownership(d), label: d.title || ref || 'deal' };
  }

  private async open(object: CommentObject, auth: AuthState, id: string) {
    const t = await this.target(object, id);
    if (!canDo(auth.access, object, 'view', t.own)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot open this record.' });
    return t;
  }

  /** Active colleagues among `ids` who may open the record. */
  private async readers(object: CommentObject, own: RecordOwnership, ids: string[]) {
    if (!ids.length) return { can: [] as string[], cannot: [] as string[] };
    const [users, agency] = await Promise.all([
      this.db.getRepository(User).find({ where: { id: In(ids) }, relations: { role: true } }),
      this.settings.getAgency(),
    ]);
    const can: string[] = [];
    const cannot: string[] = [];
    for (const u of users) {
      if (u.status !== 'active') continue;
      const ctx = this.authService.accessContext(u, u.role, agency.colleagueVisibility);
      (canDo(ctx, object, 'view', own) ? can : cannot).push(u.id);
    }
    return { can, cannot };
  }

  async list(object: CommentObject, auth: AuthState, id: string) {
    await this.open(object, auth, id);
    return this.db.getRepository(RecordComment).find({ where: { objectKey: object, recordId: id }, order: { createdAt: 'ASC' }, take: 500 });
  }

  async add(object: CommentObject, auth: AuthState, id: string, input: { body: string; mentions: string[] }, meta: RequestMeta) {
    const t = await this.open(object, auth, id);
    const body = input.body.trim();
    if (!body) throw new BadRequestException({ code: 'VALIDATION', message: 'Write something first.' });
    const mentioned = [...new Set(input.mentions)].filter((u) => u !== auth.user.id);
    const { can, cannot } = await this.readers(object, t.own, mentioned);
    const row = await this.db.getRepository(RecordComment).save(
      this.db.getRepository(RecordComment).create({ objectKey: object, recordId: id, authorId: auth.user.id, body, mentions: can }),
    );
    const author = `${auth.user.firstName} ${auth.user.lastName}`.trim();
    await this.notifications.notify(can, {
      type: 'mention',
      title: { en: `${author} mentioned you on ${t.label}`, es: `${author} te ha mencionado en ${t.label}` },
      body: snippet(body),
      objectKey: object,
      recordId: id,
    });
    // The record's agent hears about comments from colleagues, unless already mentioned.
    const owner = t.own.responsibleUserId;
    if (owner && owner !== auth.user.id && !can.includes(owner)) {
      const { can: ownerCan } = await this.readers(object, t.own, [owner]);
      await this.notifications.notify(ownerCan, {
        type: 'comment',
        title: { en: `${author} commented on ${t.label}`, es: `${author} ha comentado en ${t.label}` },
        body: snippet(body),
        objectKey: object,
        recordId: id,
      });
    }
    await this.audit.log({ userId: auth.user.id, action: `${object}.comment_added`, objectKey: object, recordId: id, summary: snippet(body), meta });
    return { comment: row, notNotified: cannot };
  }

  private async own(auth: AuthState, commentId: string) {
    const c = await this.db.getRepository(RecordComment).findOne({ where: { id: commentId } });
    if (!c || !(COMMENT_OBJECTS as readonly string[]).includes(c.objectKey)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Comment not found.' });
    await this.open(c.objectKey as CommentObject, auth, c.recordId);
    return c;
  }

  async edit(auth: AuthState, commentId: string, body: string, meta: RequestMeta) {
    const c = await this.own(auth, commentId);
    if (c.authorId !== auth.user.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the author can change a comment.' });
    const text = body.trim();
    if (!text) throw new BadRequestException({ code: 'VALIDATION', message: 'Write something first.' });
    c.body = text;
    c.editedAt = new Date();
    await this.db.getRepository(RecordComment).save(c);
    await this.audit.log({ userId: auth.user.id, action: `${c.objectKey}.comment_edited`, objectKey: c.objectKey, recordId: c.recordId, summary: snippet(text), meta });
    return c;
  }

  async remove(auth: AuthState, commentId: string, meta: RequestMeta) {
    const c = await this.own(auth, commentId);
    if (c.authorId !== auth.user.id && auth.access.role.key !== SUPER_ADMIN_ROLE_KEY) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the author or an administrator can remove a comment.' });
    }
    await this.db.getRepository(RecordComment).delete({ id: c.id });
    await this.audit.log({ userId: auth.user.id, action: `${c.objectKey}.comment_deleted`, objectKey: c.objectKey, recordId: c.recordId, summary: snippet(c.body), before: c, meta });
  }
}

class ObjectPipe implements PipeTransform<string, CommentObject> {
  transform(v: string): CommentObject {
    if ((COMMENT_OBJECTS as readonly string[]).includes(v)) return v as CommentObject;
    throw new BadRequestException({ code: 'NOT_FOUND', message: 'Unknown record type.' });
  }
}

const bodySchema = z.string().max(COMMENT_MAX_LENGTH);
const addSchema = z.object({ body: bodySchema, mentions: z.array(z.string().uuid()).max(COMMENT_MAX_MENTIONS).default([]) });
const editSchema = z.object({ body: bodySchema });

@Controller('comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get(':object/:id')
  list(@Param('object', new ObjectPipe()) object: CommentObject, @Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string) {
    return this.comments.list(object, auth, id);
  }

  @Post(':object/:id')
  add(
    @Param('object', new ObjectPipe()) object: CommentObject,
    @Auth() auth: AuthState,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(addSchema)) b: z.infer<typeof addSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.comments.add(object, auth, id, b, meta);
  }

  @Patch('item/:commentId')
  edit(@Auth() auth: AuthState, @Param('commentId', ParseUUIDPipe) commentId: string, @Body(new ZodPipe(editSchema)) b: z.infer<typeof editSchema>, @Meta() meta: RequestMeta) {
    return this.comments.edit(auth, commentId, b.body, meta);
  }

  @Delete('item/:commentId')
  @HttpCode(204)
  remove(@Auth() auth: AuthState, @Param('commentId', ParseUUIDPipe) commentId: string, @Meta() meta: RequestMeta) {
    return this.comments.remove(auth, commentId, meta);
  }
}
