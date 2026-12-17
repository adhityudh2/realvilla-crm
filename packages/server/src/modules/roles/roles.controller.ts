import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ACTIONS, FIELD_ACCESS, OBJECT_KEYS, PERMISSION_FLAGS, PUBLISH_MODES, SCOPES, VISIBILITY_MODES } from '@realvilla/shared';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta, RequireFlags } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { RoleInput, RolesService } from './roles.service';

const scope = z.enum(SCOPES);
const objectPerms = z.object({ view: scope, create: scope, edit: scope, delete: scope, export: scope, assign: scope });
void ACTIONS;
const roleSchema = z.object({
  nameEn: z.string().trim().min(1).max(60),
  nameEs: z.string().trim().min(1).max(60),
  descriptionEn: z.string().trim().max(400).default(''),
  descriptionEs: z.string().trim().max(400).default(''),
  isExternal: z.boolean().default(false),
  requireTwoFactor: z.boolean().default(false),
  colleagueVisibility: z.enum(VISIBILITY_MODES).nullable().default(null),
  publishMode: z.enum(PUBLISH_MODES).default('none'),
  objects: z.record(z.enum(OBJECT_KEYS), objectPerms.partial()).default({}),
  fieldGroups: z.record(z.enum(OBJECT_KEYS), z.record(z.string().max(60), z.enum(FIELD_ACCESS))).default({}),
  flags: z.array(z.enum(PERMISSION_FLAGS)).default([]),
});
const createSchema = roleSchema.partial().extend({ nameEn: roleSchema.shape.nameEn, nameEs: roleSchema.shape.nameEs, copyFromId: z.string().uuid().optional() });
const updateSchema = roleSchema.partial();

@RequireFlags('roles.manage')
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  list() {
    return this.roles.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.roles.get(id);
  }

  @Post()
  create(@Auth() auth: AuthState, @Body(new ZodPipe(createSchema)) body: z.infer<typeof createSchema>, @Meta() meta: RequestMeta) {
    const { copyFromId, ...input } = body;
    return this.roles.create(input as RoleInput, copyFromId, auth.user.id, meta);
  }

  @Patch(':id')
  update(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateSchema)) body: z.infer<typeof updateSchema>, @Meta() meta: RequestMeta) {
    return this.roles.update(id, body as Partial<RoleInput>, auth.user.id, meta);
  }

  @Delete(':id')
  remove(@Auth() auth: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() meta: RequestMeta) {
    return this.roles.remove(id, auth.user.id, meta);
  }
}
