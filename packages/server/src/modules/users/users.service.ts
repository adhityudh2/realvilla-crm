import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { SUPER_ADMIN_ROLE_KEY } from '@realvilla/shared';
import { Repository } from 'typeorm';
import { env } from '../../config/env';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { Role, User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { FileStore } from '../files/file-store.service';
import { MailService } from '../mail/mail.service';
import { SettingsService } from '../settings/settings.service';

const AVATAR_COLORS = ['gold', 'teal', 'blue', 'violet', 'orange', 'green', 'pink', 'gray'];

export const publicUser = (u: User) => ({
  id: u.id,
  email: u.email,
  firstName: u.firstName,
  lastName: u.lastName,
  phone: u.phone,
  locale: u.locale,
  status: u.status,
  roleId: u.roleId,
  totpEnabled: u.totpEnabled,
  twoFactorMethod: u.twoFactorMethod,
  lastLoginAt: u.lastLoginAt,
  deactivatedAt: u.deactivatedAt,
  avatarColor: u.avatarColor,
  avatarUrl: avatarUrl(u),
  mutedNotifications: u.mutedNotifications ?? [],
  savedViews: u.savedViews ?? [],
  createdAt: u.createdAt,
});

/** The photo's address; the file name changes with each new photo, so browsers never show an old one. */
export const avatarUrl = (u: { id: string; avatarPath?: string | null }) =>
  u.avatarPath ? `/api/users/${u.id}/avatar/${u.avatarPath.split('/').pop()}` : null;

export interface InviteInput {
  email: string;
  firstName: string;
  lastName?: string;
  phone?: string;
  roleId: string;
  locale: 'en' | 'es';
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
    private readonly files: FileStore,
  ) {}

  /**
   * Which "Getting started" steps are already done, read from what happened rather than from clicks,
   * so the home page crosses off a step once it is really finished (audit B33).
   */
  async gettingStarted(auth: AuthState) {
    const one = async (sql: string, params: unknown[] = []) => Number((await this.users.query(sql, params))[0]?.n ?? 0) > 0;
    const audited = (pattern: string) => one(`SELECT 1 AS n FROM audit_log WHERE action LIKE $1 LIMIT 1`, [pattern]);
    const [team, roles, pipelines, lists, website, contacts, agency] = await Promise.all([
      one(`SELECT COUNT(*) - 1 AS n FROM "user"`),
      audited('role.%'),
      audited('pipeline.%'),
      audited('list.%'),
      one(`SELECT 1 AS n FROM property WHERE sanity_id_es IS NOT NULL OR sanity_id_en IS NOT NULL LIMIT 1`),
      one(`SELECT 1 AS n FROM import_job LIMIT 1`),
      audited('settings.updated'),
    ]);
    return {
      '/settings/users': team,
      '/settings/roles': roles,
      '/settings/pipelines': pipelines || lists,
      '/settings/website': website,
      '/settings/import': contacts,
      '/settings/agency': agency,
      '/settings/profile': auth.user.totpEnabled,
    } as Record<string, boolean>;
  }

  async describeMe(auth: AuthState) {
    const agency = await this.settings.getAgency();
    const r = auth.role;
    return {
      user: publicUser(auth.user),
      role: {
        id: r.id,
        key: r.key,
        nameEn: r.nameEn,
        nameEs: r.nameEs,
        isExternal: r.isExternal,
        requireTwoFactor: r.requireTwoFactor,
        publishMode: r.publishMode,
        colleagueVisibility: r.colleagueVisibility,
        objects: r.objects,
        fieldGroups: r.fieldGroups,
        flags: r.flags,
      },
      mustSetUpTwoFactor: r.requireTwoFactor && !auth.user.totpEnabled,
      agency: {
        agencyName: agency.agencyName,
        colleagueVisibility: agency.colleagueVisibility,
        defaultLocale: agency.defaultLocale,
        timeZone: agency.timeZone,
        currency: agency.currency,
      },
    };
  }

  async list() {
    const rows = await this.users.find({ order: { status: 'ASC', firstName: 'ASC' } });
    return rows.map(publicUser);
  }

  /** Minimal list for assignment pickers, available to every signed-in user. */
  async directory() {
    const rows = await this.users.find({ where: { status: 'active' }, order: { firstName: 'ASC' }, relations: { role: true } });
    return rows
      .filter((u) => !u.role.isExternal)
      .map((u) => ({ id: u.id, firstName: u.firstName, lastName: u.lastName, avatarColor: u.avatarColor, avatarUrl: avatarUrl(u), roleKey: u.role.key }));
  }

  private async getUser(id: string) {
    const user = await this.users.findOne({ where: { id }, relations: { role: true } });
    if (!user) throw new NotFoundException({ code: 'NOT_FOUND', message: 'User not found.' });
    return user;
  }

  private async getRole(id: string) {
    const role = await this.roles.findOne({ where: { id } });
    if (!role) throw new BadRequestException({ code: 'ROLE_NOT_FOUND', message: 'Role not found.' });
    return role;
  }

  /** At least one active Super Admin must always exist. */
  private async assertKeepsSuperAdmin(changingUserId: string) {
    const count = await this.users
      .createQueryBuilder('u')
      .innerJoin('u.role', 'r')
      .where('r.key = :key AND u.status = :status AND u.id <> :id', { key: SUPER_ADMIN_ROLE_KEY, status: 'active', id: changingUserId })
      .getCount();
    if (count === 0) {
      throw new BadRequestException({ code: 'LAST_SUPER_ADMIN', message: 'At least one active Super Admin must remain.' });
    }
  }

  private async sendInvite(user: User, role: Role, inviter: User | null) {
    const token = await this.auth.issueToken(user.id, 'invite');
    const link = `${env.FRONT_URL}/invite?token=${token}`;
    const es = user.locale === 'es';
    const roleName = es ? role.nameEs : role.nameEn;
    const by = inviter ? `${inviter.firstName} ${inviter.lastName}`.trim() : 'REALVILLA';
    await this.mail.send({
      to: user.email,
      subject: es ? 'Tu acceso a REALVILLA CRM' : 'Your access to REALVILLA CRM',
      text: es
        ? `Hola ${user.firstName}:\n\n${by} te ha dado acceso a REALVILLA CRM como ${roleName}.\nPara crear tu contraseña, abre este enlace (caduca en 7 días):\n${link}`
        : `Hi ${user.firstName},\n\n${by} has given you access to REALVILLA CRM as ${roleName}.\nTo set your password, open this link (it expires in 7 days):\n${link}`,
    });
    return link;
  }

  async invite(input: InviteInput, actor: User | null, meta?: RequestMeta) {
    const email = input.email.trim().toLowerCase();
    if (await this.users.findOne({ where: { email } })) {
      throw new ConflictException({ code: 'EMAIL_TAKEN', message: 'A user with this email already exists.' });
    }
    const role = await this.getRole(input.roleId);
    const count = await this.users.count();
    const user = await this.users.save(
      this.users.create({
        email,
        firstName: input.firstName.trim(),
        lastName: (input.lastName ?? '').trim(),
        phone: (input.phone ?? '').trim(),
        roleId: role.id,
        locale: input.locale,
        status: 'invited',
        avatarColor: AVATAR_COLORS[count % AVATAR_COLORS.length],
      }),
    );
    const link = await this.sendInvite(user, role, actor);
    await this.audit.log({
      userId: actor?.id ?? null,
      action: 'user.invited',
      objectKey: 'user',
      recordId: user.id,
      summary: `${email} as ${role.nameEn}`,
      after: publicUser(user),
      meta,
    });
    return { user: publicUser(user), inviteLink: link };
  }

  async resendInvite(id: string, actor: User, meta: RequestMeta) {
    const user = await this.getUser(id);
    if (user.status !== 'invited') throw new BadRequestException({ code: 'NOT_INVITED', message: 'This user has already joined.' });
    const link = await this.sendInvite(user, user.role, actor);
    await this.audit.log({ userId: actor.id, action: 'user.invite_resent', objectKey: 'user', recordId: id, meta });
    return { inviteLink: link };
  }

  async update(
    id: string,
    patch: Partial<Pick<User, 'firstName' | 'lastName' | 'phone' | 'locale' | 'roleId'>>,
    actor: User,
    meta: RequestMeta,
  ) {
    const user = await this.getUser(id);
    const before = publicUser(user);
    if (patch.roleId && patch.roleId !== user.roleId) {
      const role = await this.getRole(patch.roleId);
      if (user.role.key === SUPER_ADMIN_ROLE_KEY && role.key !== SUPER_ADMIN_ROLE_KEY) await this.assertKeepsSuperAdmin(id);
      // A new role takes effect at once: end their sessions so they sign in under it.
      await this.auth.revokeAllSessions(id);
    }
    await this.users.update({ id }, patch);
    const after = publicUser(await this.getUser(id));
    await this.audit.log({ userId: actor.id, action: patch.roleId ? 'user.role_changed' : 'user.updated', objectKey: 'user', recordId: id, before, after, meta });
    return after;
  }

  /** Saves a new profile photo (already a small square picture from the browser). */
  async setAvatar(auth: AuthState, data: Buffer, ext: string, meta: RequestMeta) {
    const name = `${createHash('sha256').update(data).digest('hex').slice(0, 16)}.${ext}`;
    const path = `avatars/${auth.user.id}/${name}`;
    await this.files.write(path, data);
    await this.users.update({ id: auth.user.id }, { avatarPath: path });
    await this.audit.log({ userId: auth.user.id, action: 'user.avatar_changed', objectKey: 'user', recordId: auth.user.id, meta });
    return publicUser(await this.getUser(auth.user.id));
  }

  async removeAvatar(auth: AuthState, meta: RequestMeta) {
    await this.users.update({ id: auth.user.id }, { avatarPath: null });
    await this.audit.log({ userId: auth.user.id, action: 'user.avatar_removed', objectKey: 'user', recordId: auth.user.id, meta });
    return publicUser(await this.getUser(auth.user.id));
  }

  /** A colleague's photo; only the current one is served. */
  async avatar(id: string, file: string) {
    const user = await this.users.findOne({ where: { id }, select: { id: true, avatarPath: true } });
    if (!user?.avatarPath || user.avatarPath.split('/').pop() !== file) throw new NotFoundException({ code: 'NOT_FOUND', message: 'No photo.' });
    return { data: await this.files.read(user.avatarPath), ext: file.split('.').pop() ?? 'jpg' };
  }

  async updateProfile(
    auth: AuthState,
    patch: Partial<Pick<User, 'firstName' | 'lastName' | 'phone' | 'locale' | 'mutedNotifications' | 'savedViews'>>,
    meta: RequestMeta,
  ) {
    await this.users.update({ id: auth.user.id }, patch);
    await this.audit.log({ userId: auth.user.id, action: 'user.profile_updated', objectKey: 'user', recordId: auth.user.id, after: patch, meta });
    return publicUser(await this.getUser(auth.user.id));
  }

  /** Deactivate, never delete: sessions end at once and history stays. */
  async deactivate(id: string, actor: User, meta: RequestMeta) {
    const user = await this.getUser(id);
    if (user.role.key === SUPER_ADMIN_ROLE_KEY) await this.assertKeepsSuperAdmin(id);
    await this.users.update({ id }, { status: 'deactivated', deactivatedAt: new Date() });
    await this.auth.revokeAllSessions(id);
    await this.audit.log({ userId: actor.id, action: 'user.deactivated', objectKey: 'user', recordId: id, summary: user.email, meta });
    return publicUser(await this.getUser(id));
  }

  async reactivate(id: string, actor: User, meta: RequestMeta) {
    const user = await this.getUser(id);
    await this.users.update({ id }, { status: user.passwordHash ? 'active' : 'invited', deactivatedAt: null });
    await this.audit.log({ userId: actor.id, action: 'user.reactivated', objectKey: 'user', recordId: id, summary: user.email, meta });
    return publicUser(await this.getUser(id));
  }

  /** For a user who lost their phone: they set up two-factor again at next sign-in. */
  async resetTwoFactor(id: string, actor: User, meta: RequestMeta) {
    await this.getUser(id);
    await this.users.update({ id }, { totpEnabled: false, totpSecretEnc: null, recoveryCodeHashes: [], emailCodeHash: null, emailCodeExpiresAt: null });
    await this.auth.revokeAllSessions(id);
    await this.audit.log({ userId: actor.id, action: 'user.two_factor_reset', objectKey: 'user', recordId: id, meta });
    return { ok: true };
  }
}
