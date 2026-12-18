import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ACTIONS, OBJECT_KEYS, ObjectPermissions, SUPER_ADMIN_ROLE_KEY, noAccess } from '@realvilla/shared';
import { Repository } from 'typeorm';
import type { RequestMeta } from '../../common/request-context';
import { Role, User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';

export type RoleInput = Pick<
  Role,
  'nameEn' | 'nameEs' | 'descriptionEn' | 'descriptionEs' | 'isExternal' | 'requireTwoFactor' | 'colleagueVisibility' | 'publishMode' | 'objects' | 'fieldGroups' | 'flags'
>;

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40) || 'role';

/** Fill in every object and action so stored roles are always complete. */
const normalizeObjects = (objects: RoleInput['objects']): RoleInput['objects'] =>
  Object.fromEntries(
    OBJECT_KEYS.map((o) => [o, { ...noAccess(), ...(objects[o] ?? {}) } as ObjectPermissions]),
  ) as RoleInput['objects'];

@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  async list() {
    const roles = await this.roles.find({ order: { isSystem: 'DESC', createdAt: 'ASC' } });
    const counts = await this.users
      .createQueryBuilder('u')
      .select('u.role_id', 'roleId')
      .addSelect('COUNT(*)::int', 'count')
      .where("u.status <> 'deactivated'")
      .groupBy('u.role_id')
      .getRawMany<{ roleId: string; count: number }>();
    return roles.map((r) => ({ ...r, userCount: counts.find((c) => c.roleId === r.id)?.count ?? 0 }));
  }

  async get(id: string) {
    const role = await this.roles.findOne({ where: { id } });
    if (!role) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Role not found.' });
    return role;
  }

  async create(input: RoleInput, copyFromId: string | undefined, actorId: string, meta: RequestMeta) {
    let base: Partial<RoleInput> = {};
    if (copyFromId) {
      const src = await this.get(copyFromId);
      const { id: _id, key: _key, createdAt: _c, updatedAt: _u, isSystem: _s, ...rest } = src;
      base = rest;
    }
    const defined = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    const merged = { ...base, ...defined } as RoleInput;
    delete (merged as Partial<Role>).id;
    let key = slug(merged.nameEn);
    for (let i = 2; await this.roles.findOne({ where: { key } }); i++) key = `${slug(merged.nameEn)}_${i}`;
    const role = await this.roles.save(
      this.roles.create({ ...merged, requireTwoFactor: true, key, isSystem: false, objects: normalizeObjects(merged.objects ?? {}) }),
    );
    await this.audit.log({ userId: actorId, action: 'role.created', objectKey: 'role', recordId: role.id, summary: role.nameEn, after: role, meta });
    return role;
  }

  async update(id: string, input: Partial<RoleInput>, actorId: string, meta: RequestMeta) {
    const role = await this.get(id);
    if (role.key === SUPER_ADMIN_ROLE_KEY) {
      // The Super Admin keeps every permission so the agency can never lock itself out.
      const allowed = { nameEn: input.nameEn, nameEs: input.nameEs, descriptionEn: input.descriptionEn, descriptionEs: input.descriptionEs };
      input = Object.fromEntries(Object.entries(allowed).filter(([, v]) => v !== undefined));
    }
    const before = { ...role };
    Object.assign(role, input);
    // Two-step sign-in is required for every role and cannot be switched off.
    role.requireTwoFactor = true;
    if (input.objects) role.objects = normalizeObjects({ ...(before.objects ?? {}), ...input.objects });
    if (input.fieldGroups) role.fieldGroups = { ...(before.fieldGroups ?? {}), ...input.fieldGroups };
    const saved = await this.roles.save(role);
    if (input.requireTwoFactor && !before.requireTwoFactor) {
      // Users of this role without two-factor sign in again and set it up.
      const affected = await this.users.find({ where: { roleId: id, totpEnabled: false } });
      for (const u of affected) await this.auth.revokeAllSessions(u.id);
    }
    await this.audit.log({ userId: actorId, action: 'role.updated', objectKey: 'role', recordId: id, summary: saved.nameEn, before, after: saved, meta });
    return saved;
  }

  async remove(id: string, actorId: string, meta: RequestMeta) {
    const role = await this.get(id);
    if (role.isSystem) throw new BadRequestException({ code: 'SYSTEM_ROLE', message: 'Built-in roles cannot be deleted.' });
    const inUse = await this.users.count({ where: { roleId: id } });
    if (inUse) throw new BadRequestException({ code: 'ROLE_IN_USE', message: 'Move its users to another role first.' });
    await this.roles.delete({ id });
    await this.audit.log({ userId: actorId, action: 'role.deleted', objectKey: 'role', recordId: id, summary: role.nameEn, before: role, meta });
    return { ok: true };
  }
}

export const ROLE_ACTIONS = ACTIONS;
