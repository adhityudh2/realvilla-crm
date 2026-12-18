import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { CUSTOM_FIELD_TYPES, OBJECT_KEYS, STAGE_COLORS } from '@realvilla/shared';
import { z } from 'zod';
import { Auth, AuthState, Meta, RequestMeta, RequireFlags } from '../../common/request-context';
import { ZodPipe } from '../../common/zod.pipe';
import { CustomFieldInput, MetadataService } from './metadata.service';

const label = z.string().trim().min(1).max(80);
const color = z.enum(STAGE_COLORS);
const stagesSchema = z
  .array(
    z.object({
      id: z.string().uuid().optional(),
      key: z.string().max(50).optional(),
      labelEn: label,
      labelEs: label,
      color,
      kind: z.enum(['open', 'won', 'lost', 'paused']),
      requiresReason: z.boolean().default(false),
      requiredFields: z.array(z.string().max(60)).max(30).default([]),
      requiredDocuments: z.array(z.string().max(60)).max(30).default([]),
      cascade: z
        .object({ buyer: z.string().max(50).optional(), owner: z.string().max(50).optional(), property: z.string().max(50).optional() })
        .strict()
        .nullable()
        .optional(),
      isActive: z.boolean().default(true),
    }),
  )
  .min(1)
  .max(40);
const itemsSchema = z
  .array(z.object({ id: z.string().uuid().optional(), key: z.string().max(50).optional(), labelEn: label, labelEs: label, isActive: z.boolean().default(true) }))
  .max(300);
const tagsSchema = z
  .array(z.object({ id: z.string().uuid().optional(), key: z.string().max(50).optional(), labelEn: label, labelEs: label, color, isActive: z.boolean().default(true) }))
  .max(200);
const listSchema = z.object({ labelEn: label, labelEs: label });
const fieldSchema = z.object({
  objectKey: z.enum(OBJECT_KEYS),
  labelEn: label,
  labelEs: label,
  descriptionEn: z.string().max(300).optional(),
  descriptionEs: z.string().max(300).optional(),
  type: z.enum(CUSTOM_FIELD_TYPES as [string, ...string[]]),
  fieldGroupKey: z.string().max(60),
  isRequired: z.boolean().optional(),
  settings: z.record(z.unknown()).optional(),
});
const fieldPatchSchema = z
  .object({
    labelEn: label,
    labelEs: label,
    descriptionEn: z.string().max(300),
    descriptionEs: z.string().max(300),
    fieldGroupKey: z.string().max(60),
    isRequired: z.boolean(),
    isActive: z.boolean(),
    settings: z.record(z.unknown()),
  })
  .partial();
const reorderSchema = z.object({ objectKey: z.enum(OBJECT_KEYS), ids: z.array(z.string().uuid()).max(500) });
const groupSchema = z.object({ objectKey: z.enum(OBJECT_KEYS), labelEn: label, labelEs: label, isSensitive: z.boolean().default(false) });
const groupPatchSchema = z.object({ labelEn: label, labelEs: label, isSensitive: z.boolean() }).partial();

@Controller()
export class MetadataController {
  constructor(private readonly metadata: MetadataService) {}

  @Get('metadata')
  bootstrap() {
    return this.metadata.bootstrap();
  }

  @RequireFlags('settings.manage')
  @Put('pipelines/:id/stages')
  stages(@Auth() a: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(stagesSchema)) body: z.infer<typeof stagesSchema>, @Meta() m: RequestMeta) {
    return this.metadata.saveStages(id, body, a.user.id, m);
  }

  @RequireFlags('settings.manage')
  @Post('lists')
  createList(@Auth() a: AuthState, @Body(new ZodPipe(listSchema)) body: z.infer<typeof listSchema>, @Meta() m: RequestMeta) {
    return this.metadata.createList(body.labelEn, body.labelEs, a.user.id, m);
  }

  @RequireFlags('settings.manage')
  @Patch('lists/:id')
  updateList(@Auth() a: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(listSchema.partial())) body: Partial<z.infer<typeof listSchema>>, @Meta() m: RequestMeta) {
    return this.metadata.updateList(id, body, a.user.id, m);
  }

  @RequireFlags('settings.manage')
  @Delete('lists/:id')
  deleteList(@Auth() a: AuthState, @Param('id', ParseUUIDPipe) id: string, @Meta() m: RequestMeta) {
    return this.metadata.deleteList(id, a.user.id, m);
  }

  @RequireFlags('settings.manage')
  @Put('lists/:id/items')
  items(@Auth() a: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(itemsSchema)) body: z.infer<typeof itemsSchema>, @Meta() m: RequestMeta) {
    return this.metadata.saveItems(id, body, a.user.id, m);
  }

  @RequireFlags('settings.manage')
  @Put('tags')
  tags(@Auth() a: AuthState, @Body(new ZodPipe(tagsSchema)) body: z.infer<typeof tagsSchema>, @Meta() m: RequestMeta) {
    return this.metadata.saveTags(body, a.user.id, m);
  }

  @RequireFlags('settings.manage')
  @Post('fields')
  createField(@Auth() a: AuthState, @Body(new ZodPipe(fieldSchema)) body: z.infer<typeof fieldSchema>, @Meta() m: RequestMeta) {
    return this.metadata.createField(body as CustomFieldInput, a.user.id, m);
  }

  @RequireFlags('settings.manage')
  @Patch('fields/:id')
  updateField(@Auth() a: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(fieldPatchSchema)) body: z.infer<typeof fieldPatchSchema>, @Meta() m: RequestMeta) {
    return this.metadata.updateField(id, body, a.user.id, m);
  }

  @RequireFlags('settings.manage')
  @Put('fields/order')
  reorder(@Auth() a: AuthState, @Body(new ZodPipe(reorderSchema)) body: z.infer<typeof reorderSchema>, @Meta() m: RequestMeta) {
    return this.metadata.reorderFields(body.objectKey, body.ids, a.user.id, m);
  }

  @RequireFlags('settings.manage')
  @Post('field-groups')
  createGroup(@Auth() a: AuthState, @Body(new ZodPipe(groupSchema)) body: z.infer<typeof groupSchema>, @Meta() m: RequestMeta) {
    return this.metadata.createGroup(body.objectKey, body.labelEn, body.labelEs, body.isSensitive, a.user.id, m);
  }

  @RequireFlags('settings.manage')
  @Patch('field-groups/:id')
  updateGroup(@Auth() a: AuthState, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(groupPatchSchema)) body: z.infer<typeof groupPatchSchema>, @Meta() m: RequestMeta) {
    return this.metadata.updateGroup(id, body, a.user.id, m);
  }
}
