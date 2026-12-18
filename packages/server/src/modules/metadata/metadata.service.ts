import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { CUSTOM_FIELD_TYPES, FieldMetadataType, ObjectKey } from '@realvilla/shared';
import { DataSource, In, Repository } from 'typeorm';
import type { RequestMeta } from '../../common/request-context';
import {
  FieldGroup,
  FieldMetadata,
  ObjectMetadata,
  OptionList,
  OptionListItem,
  Pipeline,
  PipelineStage,
  Role,
  Tag,
} from '../../entities';
import { AuditService } from '../audit/audit.service';

export const toKey = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 50) || 'item';

const toCamel = (s: string) => {
  const k = toKey(s).replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
  return /^[a-z]/.test(k) ? k : `f${k}`;
};

export interface StageInput {
  id?: string;
  key?: string;
  labelEn: string;
  labelEs: string;
  color: string;
  kind: PipelineStage['kind'];
  requiresReason: boolean;
  requiredFields: string[];
  requiredDocuments: string[];
  /** Deal stages only. Left out keeps what is saved; null goes back to the built-in rule. */
  cascade?: { buyer?: string; owner?: string; property?: string } | null;
  isActive: boolean;
}

export interface ItemInput {
  id?: string;
  key?: string;
  labelEn: string;
  labelEs: string;
  isActive: boolean;
}

export interface TagInput extends ItemInput {
  color: string;
}

export interface CustomFieldInput {
  objectKey: ObjectKey;
  labelEn: string;
  labelEs: string;
  descriptionEn?: string;
  descriptionEs?: string;
  type: FieldMetadataType;
  fieldGroupKey: string;
  isRequired?: boolean;
  settings?: Record<string, unknown>;
}

@Injectable()
export class MetadataService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(ObjectMetadata) private readonly objects: Repository<ObjectMetadata>,
    @InjectRepository(FieldGroup) private readonly groups: Repository<FieldGroup>,
    @InjectRepository(FieldMetadata) private readonly fields: Repository<FieldMetadata>,
    @InjectRepository(Pipeline) private readonly pipelines: Repository<Pipeline>,
    @InjectRepository(PipelineStage) private readonly stages: Repository<PipelineStage>,
    @InjectRepository(OptionList) private readonly lists: Repository<OptionList>,
    @InjectRepository(OptionListItem) private readonly items: Repository<OptionListItem>,
    @InjectRepository(Tag) private readonly tags: Repository<Tag>,
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    private readonly audit: AuditService,
  ) {}

  /** Everything the front end needs to render records and settings, in one call. */
  async bootstrap() {
    const [objects, fieldGroups, fields, pipelines, lists, tags] = await Promise.all([
      this.objects.find(),
      this.groups.find({ order: { position: 'ASC' } }),
      this.fields.find({ order: { position: 'ASC' } }),
      this.pipelines.find({ relations: { stages: true } }),
      this.lists.find({ relations: { items: true }, order: { labelEn: 'ASC' } }),
      this.tags.find({ order: { position: 'ASC' } }),
    ]);
    for (const p of pipelines) p.stages.sort((a, b) => a.position - b.position);
    for (const l of lists) l.items.sort((a, b) => a.position - b.position);
    return { objects, fieldGroups, fields, pipelines, lists, tags };
  }

  // ---------- pipelines ----------

  /** Replaces a pipeline's stages in the given order. Stages left out are deactivated, never deleted. */
  async saveStages(pipelineId: string, input: StageInput[], actorId: string, meta: RequestMeta) {
    const pipeline = await this.pipelines.findOne({ where: { id: pipelineId }, relations: { stages: true } });
    if (!pipeline) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Pipeline not found.' });
    if (!input.some((s) => s.isActive)) throw new BadRequestException({ code: 'NO_STAGES', message: 'Keep at least one active stage.' });
    const before = pipeline.stages.map((s) => ({ ...s }));
    const fieldNames = new Set((await this.fields.find({ where: { objectKey: pipeline.objectKey } })).map((f) => f.name));
    const cascadeFor = await this.cascadeChecker(pipeline.objectKey);

    await this.db.transaction(async (tx) => {
      const repo = tx.getRepository(PipelineStage);
      const keep = new Set<string>();
      const usedKeys = new Set(pipeline.stages.map((s) => s.key));
      for (const [position, s] of input.entries()) {
        const requiredFields = s.requiredFields.filter((f) => fieldNames.has(f));
        const existing = s.id ? pipeline.stages.find((x) => x.id === s.id) : undefined;
        if (existing) {
          keep.add(existing.id);
          const cascade = s.cascade === undefined ? existing.cascade : cascadeFor(s.cascade);
          await repo.update({ id: existing.id }, { labelEn: s.labelEn, labelEs: s.labelEs, color: s.color, kind: s.kind, requiresReason: s.requiresReason, requiredFields, requiredDocuments: s.requiredDocuments, cascade, isActive: s.isActive, position });
        } else {
          let key = toKey(s.key || s.labelEn);
          for (let i = 2; usedKeys.has(key); i++) key = `${toKey(s.key || s.labelEn)}_${i}`;
          usedKeys.add(key);
          const saved = await repo.save(repo.create({ pipelineId, key, labelEn: s.labelEn, labelEs: s.labelEs, color: s.color, kind: s.kind, requiresReason: s.requiresReason, requiredFields, requiredDocuments: s.requiredDocuments, cascade: cascadeFor(s.cascade ?? null), isActive: s.isActive, position }));
          keep.add(saved.id);
        }
      }
      // Removed stages are kept inactive so records that used them keep their history.
      for (const old of pipeline.stages) {
        if (!keep.has(old.id)) await repo.update({ id: old.id }, { isActive: false, position: 1000 + old.position });
      }
    });

    const after = await this.stages.find({ where: { pipelineId }, order: { position: 'ASC' } });
    await this.audit.log({ userId: actorId, action: 'pipeline.updated', objectKey: 'pipeline', recordId: pipelineId, summary: pipeline.nameEn, before, after, meta });
    return after;
  }

  /**
   * Checks a deal stage's cascade against the buyer, owner and property pipelines. Other pipelines
   * never cascade, so they always store null. An unknown stage key is refused rather than dropped.
   */
  private async cascadeChecker(objectKey: string) {
    if (objectKey !== 'deal') return () => null;
    const pipes = await this.pipelines.find({ where: { objectKey: In(['buyer', 'owner', 'property']) }, relations: { stages: true } });
    const keys: Record<string, Set<string>> = {};
    for (const p of pipes) keys[p.objectKey] = new Set(p.stages.filter((s) => s.isActive).map((s) => s.key));
    return (c: StageInput['cascade'] | null | undefined) => {
      if (!c) return null;
      const out: { buyer?: string; owner?: string; property?: string } = {};
      for (const object of ['buyer', 'owner', 'property'] as const) {
        const to = c[object];
        if (!to) continue;
        if (!keys[object]?.has(to)) throw new BadRequestException({ code: 'BAD_CASCADE', message: `${to} is not an active ${object} stage.` });
        out[object] = to;
      }
      return out;
    };
  }

  // ---------- lists ----------

  async createList(labelEn: string, labelEs: string, actorId: string, meta: RequestMeta) {
    let key = toKey(labelEn);
    for (let i = 2; await this.lists.findOne({ where: { key } }); i++) key = `${toKey(labelEn)}_${i}`;
    const list = await this.lists.save(this.lists.create({ key, labelEn, labelEs, isSystem: false }));
    await this.audit.log({ userId: actorId, action: 'list.created', objectKey: 'list', recordId: list.id, summary: labelEn, meta });
    return { ...list, items: [] };
  }

  async updateList(id: string, patch: { labelEn?: string; labelEs?: string }, actorId: string, meta: RequestMeta) {
    const list = await this.lists.findOne({ where: { id } });
    if (!list) throw new NotFoundException({ code: 'NOT_FOUND', message: 'List not found.' });
    await this.lists.update({ id }, patch);
    await this.audit.log({ userId: actorId, action: 'list.renamed', objectKey: 'list', recordId: id, before: list, after: patch, meta });
    return this.lists.findOne({ where: { id }, relations: { items: true } });
  }

  async deleteList(id: string, actorId: string, meta: RequestMeta) {
    const list = await this.lists.findOne({ where: { id } });
    if (!list) throw new NotFoundException({ code: 'NOT_FOUND', message: 'List not found.' });
    if (list.isSystem) throw new BadRequestException({ code: 'SYSTEM_LIST', message: 'Built-in lists cannot be deleted. You can edit their values.' });
    const used = await this.fields.createQueryBuilder('f').where(`f.settings->>'listKey' = :key`, { key: list.key }).getCount();
    if (used) throw new BadRequestException({ code: 'LIST_IN_USE', message: 'A field uses this list. Change that field first.' });
    await this.lists.delete({ id });
    await this.audit.log({ userId: actorId, action: 'list.deleted', objectKey: 'list', recordId: id, summary: list.labelEn, meta });
    return { ok: true };
  }

  /** Replaces a list's values in order. Values left out are deactivated so old records keep them. */
  async saveItems(listId: string, input: ItemInput[], actorId: string, meta: RequestMeta) {
    const list = await this.lists.findOne({ where: { id: listId }, relations: { items: true } });
    if (!list) throw new NotFoundException({ code: 'NOT_FOUND', message: 'List not found.' });
    const before = list.items.map((i) => ({ ...i }));
    await this.db.transaction(async (tx) => {
      const repo = tx.getRepository(OptionListItem);
      const keep = new Set<string>();
      const used = new Set(list.items.map((i) => i.key));
      for (const [position, it] of input.entries()) {
        const existing = it.id ? list.items.find((x) => x.id === it.id) : undefined;
        if (existing) {
          keep.add(existing.id);
          await repo.update({ id: existing.id }, { labelEn: it.labelEn, labelEs: it.labelEs, isActive: it.isActive, position });
        } else {
          let key = toKey(it.key || it.labelEn);
          for (let i = 2; used.has(key); i++) key = `${toKey(it.key || it.labelEn)}_${i}`;
          used.add(key);
          const saved = await repo.save(repo.create({ listId, key, labelEn: it.labelEn, labelEs: it.labelEs, isActive: it.isActive, position }));
          keep.add(saved.id);
        }
      }
      for (const old of list.items) if (!keep.has(old.id)) await repo.update({ id: old.id }, { isActive: false, position: 1000 + old.position });
    });
    const after = await this.items.find({ where: { listId }, order: { position: 'ASC' } });
    await this.audit.log({ userId: actorId, action: 'list.values_updated', objectKey: 'list', recordId: listId, summary: list.labelEn, before, after, meta });
    return after;
  }

  // ---------- tags ----------

  async saveTags(input: TagInput[], actorId: string, meta: RequestMeta) {
    const existing = await this.tags.find();
    const before = existing.map((t) => ({ ...t }));
    await this.db.transaction(async (tx) => {
      const repo = tx.getRepository(Tag);
      const keep = new Set<string>();
      const used = new Set(existing.map((t) => t.key));
      for (const [position, t] of input.entries()) {
        const old = t.id ? existing.find((x) => x.id === t.id) : undefined;
        if (old) {
          keep.add(old.id);
          await repo.update({ id: old.id }, { labelEn: t.labelEn, labelEs: t.labelEs, color: t.color, isActive: t.isActive, position });
        } else {
          let key = toKey(t.key || t.labelEn);
          for (let i = 2; used.has(key); i++) key = `${toKey(t.key || t.labelEn)}_${i}`;
          used.add(key);
          const saved = await repo.save(repo.create({ key, labelEn: t.labelEn, labelEs: t.labelEs, color: t.color, isActive: t.isActive, position }));
          keep.add(saved.id);
        }
      }
      for (const old of existing) if (!keep.has(old.id)) await repo.update({ id: old.id }, { isActive: false, position: 1000 + old.position });
    });
    const after = await this.tags.find({ order: { position: 'ASC' } });
    await this.audit.log({ userId: actorId, action: 'tags.updated', objectKey: 'tag', before, after, meta });
    return after;
  }

  // ---------- fields ----------

  private async assertCustomizable(objectKey: ObjectKey) {
    const obj = await this.objects.findOne({ where: { key: objectKey } });
    if (!obj?.customizable) throw new BadRequestException({ code: 'NOT_CUSTOMIZABLE', message: 'Custom fields cannot be added to this object.' });
  }

  private async assertGroup(objectKey: ObjectKey, groupKey: string) {
    if (!(await this.groups.findOne({ where: { objectKey, key: groupKey } }))) {
      throw new BadRequestException({ code: 'GROUP_NOT_FOUND', message: 'Field group not found.' });
    }
  }

  private async validateSettings(type: FieldMetadataType, settings: Record<string, unknown> = {}) {
    if (type === FieldMetadataType.SELECT || type === FieldMetadataType.MULTI_SELECT) {
      const listKey = settings.listKey;
      if (typeof listKey !== 'string' || !(await this.lists.findOne({ where: { key: listKey } }))) {
        throw new BadRequestException({ code: 'LIST_REQUIRED', message: 'Choose the list that holds this field’s options.' });
      }
      return { listKey };
    }
    return {};
  }

  async createField(input: CustomFieldInput, actorId: string, meta: RequestMeta) {
    if (!CUSTOM_FIELD_TYPES.includes(input.type)) throw new BadRequestException({ code: 'BAD_TYPE', message: 'This field type cannot be used for custom fields.' });
    await this.assertCustomizable(input.objectKey);
    await this.assertGroup(input.objectKey, input.fieldGroupKey);
    const settings = await this.validateSettings(input.type, input.settings);
    const base = toCamel(input.labelEn);
    let name = base;
    for (let i = 2; await this.fields.findOne({ where: { objectKey: input.objectKey, name } }); i++) name = `${base}${i}`;
    const position = (await this.fields.count({ where: { objectKey: input.objectKey } })) + 1;
    const field = await this.fields.save(
      this.fields.create({
        objectKey: input.objectKey,
        name,
        type: input.type,
        labelEn: input.labelEn,
        labelEs: input.labelEs,
        descriptionEn: input.descriptionEn ?? '',
        descriptionEs: input.descriptionEs ?? '',
        fieldGroupKey: input.fieldGroupKey,
        isCustom: true,
        isRequired: input.isRequired ?? false,
        settings,
        position: 1000 + position,
      }),
    );
    await this.audit.log({ userId: actorId, action: 'field.created', objectKey: input.objectKey, recordId: field.id, summary: field.labelEn, after: field, meta });
    return field;
  }

  async updateField(
    id: string,
    patch: Partial<Pick<FieldMetadata, 'labelEn' | 'labelEs' | 'descriptionEn' | 'descriptionEs' | 'fieldGroupKey' | 'isRequired' | 'isActive' | 'settings'>>,
    actorId: string,
    meta: RequestMeta,
  ) {
    const field = await this.fields.findOne({ where: { id } });
    if (!field) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Field not found.' });
    const update: typeof patch = { ...patch };
    if (!field.isCustom) {
      // Standard fields can be relabelled and hidden, but their storage and group stay fixed.
      delete update.fieldGroupKey;
      delete update.settings;
      delete update.isRequired;
      if (update.isActive === false && ['firstName', 'stage', 'status', 'responsibleUserId', 'reference', 'title'].includes(field.name)) {
        throw new BadRequestException({ code: 'CORE_FIELD', message: 'This field is needed by the CRM and cannot be hidden.' });
      }
    } else {
      if (update.fieldGroupKey) await this.assertGroup(field.objectKey, update.fieldGroupKey);
      if (update.settings) update.settings = await this.validateSettings(field.type as FieldMetadataType, update.settings);
    }
    await this.fields.update({ id }, update);
    const after = await this.fields.findOneByOrFail({ id });
    await this.audit.log({ userId: actorId, action: 'field.updated', objectKey: field.objectKey, recordId: id, summary: field.labelEn, before: field, after, meta });
    return after;
  }

  async reorderFields(objectKey: ObjectKey, ids: string[], actorId: string, meta: RequestMeta) {
    await this.db.transaction(async (tx) => {
      for (const [i, id] of ids.entries()) await tx.getRepository(FieldMetadata).update({ id, objectKey }, { position: i });
    });
    await this.audit.log({ userId: actorId, action: 'field.reordered', objectKey, meta });
    return this.fields.find({ where: { objectKey }, order: { position: 'ASC' } });
  }

  async createGroup(objectKey: ObjectKey, labelEn: string, labelEs: string, isSensitive: boolean, actorId: string, meta: RequestMeta) {
    await this.assertCustomizable(objectKey);
    let key = toKey(labelEn);
    for (let i = 2; await this.groups.findOne({ where: { objectKey, key } }); i++) key = `${toKey(labelEn)}_${i}`;
    const position = await this.groups.count();
    const group = await this.groups.save(this.groups.create({ objectKey, key, labelEn, labelEs, isSensitive, isSystem: false, position: 1000 + position }));
    if (isSensitive) {
      // New sensitive groups start hidden from everyone except admins and managers; grant others in the role editor.
      const managers = await this.roles.find({ where: { key: In(['super_admin', 'manager']) } });
      for (const r of managers) {
        r.fieldGroups = { ...r.fieldGroups, [objectKey]: { ...(r.fieldGroups[objectKey] ?? {}), [key]: 'edit' } };
        await this.roles.save(r);
      }
    }
    await this.audit.log({ userId: actorId, action: 'field_group.created', objectKey, recordId: group.id, summary: labelEn, after: group, meta });
    return group;
  }

  async updateGroup(id: string, patch: { labelEn?: string; labelEs?: string; isSensitive?: boolean }, actorId: string, meta: RequestMeta) {
    const group = await this.groups.findOne({ where: { id } });
    if (!group) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Field group not found.' });
    const update = { ...patch };
    // Built-in groups keep their sensitivity so the default permission matrix stays meaningful.
    if (group.isSystem) delete update.isSensitive;
    await this.groups.update({ id }, update);
    const after = await this.groups.findOneByOrFail({ id });
    await this.audit.log({ userId: actorId, action: 'field_group.updated', objectKey: group.objectKey, recordId: id, before: group, after, meta });
    return after;
  }
}
