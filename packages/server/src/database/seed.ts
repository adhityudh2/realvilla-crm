import 'reflect-metadata';
import {
  DEFAULT_LISTS,
  DEFAULT_PIPELINES,
  DEFAULT_ROLES,
  DEFAULT_TAGS,
  FIELD_GROUPS,
  OBJECTS,
  STANDARD_FIELDS,
  SUPER_ADMIN_ROLE_KEY,
} from '@realvilla/shared';
import { DataSource } from 'typeorm';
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
} from '../entities';

/**
 * Inserts the default objects, fields, pipelines, lists, tags and roles.
 * Idempotent: anything that already exists is left as the admin configured it.
 */
export async function seedDefaults(db: DataSource) {
  await db.transaction(async (tx) => {
    for (const o of OBJECTS) {
      if (await tx.getRepository(ObjectMetadata).findOne({ where: { key: o.key } })) continue;
      await tx.getRepository(ObjectMetadata).insert({
        key: o.key,
        labelSingularEn: o.labelSingular.en,
        labelSingularEs: o.labelSingular.es,
        labelPluralEn: o.labelPlural.en,
        labelPluralEs: o.labelPlural.es,
        icon: o.icon,
        customizable: o.customizable,
        hasPipeline: o.hasPipeline,
      });
    }

    for (const g of FIELD_GROUPS) {
      const repo = tx.getRepository(FieldGroup);
      if (await repo.findOne({ where: { objectKey: g.object, key: g.key } })) continue;
      await repo.insert({ objectKey: g.object, key: g.key, labelEn: g.label.en, labelEs: g.label.es, isSensitive: g.isSensitive, isSystem: true, position: g.position });
    }

    for (const [i, f] of STANDARD_FIELDS.entries()) {
      const repo = tx.getRepository(FieldMetadata);
      if (await repo.findOne({ where: { objectKey: f.object, name: f.name } })) continue;
      await repo.insert({
        objectKey: f.object,
        name: f.name,
        type: f.type,
        labelEn: f.label.en,
        labelEs: f.label.es,
        fieldGroupKey: f.group,
        isCustom: false,
        isRequired: f.required ?? false,
        settings: (f.settings ?? {}) as object,
        position: i,
      });
    }

    for (const [objectKey, stages] of Object.entries(DEFAULT_PIPELINES)) {
      const pipelines = tx.getRepository(Pipeline);
      let pipeline = await pipelines.findOne({ where: { objectKey: objectKey as Pipeline['objectKey'] } });
      if (pipeline) continue;
      const obj = OBJECTS.find((o) => o.key === objectKey)!;
      pipeline = await pipelines.save(pipelines.create({ objectKey: obj.key, nameEn: obj.labelSingular.en, nameEs: obj.labelSingular.es }));
      await tx.getRepository(PipelineStage).insert(
        stages.map((s, position) => ({
          pipelineId: pipeline!.id,
          key: s.key,
          labelEn: s.label.en,
          labelEs: s.label.es,
          color: s.color,
          kind: s.kind,
          position,
          requiresReason: s.requiresReason ?? false,
          requiredFields: s.requiredFields ?? [],
          requiredDocuments: s.requiredDocuments ?? [],
        })),
      );
    }

    for (const l of DEFAULT_LISTS) {
      const lists = tx.getRepository(OptionList);
      if (await lists.findOne({ where: { key: l.key } })) continue;
      const list = await lists.save(lists.create({ key: l.key, labelEn: l.label.en, labelEs: l.label.es, isSystem: true }));
      await tx.getRepository(OptionListItem).insert(
        l.items.map((it, position) => ({ listId: list.id, key: it.key, labelEn: it.label.en, labelEs: it.label.es, position })),
      );
    }

    if ((await tx.getRepository(Tag).count()) === 0) {
      await tx.getRepository(Tag).insert(DEFAULT_TAGS.map((t, position) => ({ key: t.key, labelEn: t.label.en, labelEs: t.label.es, color: t.color, position })));
    }

    for (const r of DEFAULT_ROLES) {
      const roles = tx.getRepository(Role);
      if (await roles.findOne({ where: { key: r.key } })) continue;
      await roles.insert({
        key: r.key,
        nameEn: r.name.en,
        nameEs: r.name.es,
        descriptionEn: r.description.en,
        descriptionEs: r.description.es,
        isSystem: r.isSystem,
        isExternal: r.isExternal,
        requireTwoFactor: r.requireTwoFactor,
        colleagueVisibility: r.colleagueVisibility,
        publishMode: r.publishMode,
        objects: r.objects,
        fieldGroups: r.fieldGroups,
        flags: r.flags,
      });
    }
  });
}

export async function superAdminRole(db: DataSource) {
  return db.getRepository(Role).findOneOrFail({ where: { key: SUPER_ADMIN_ROLE_KEY } });
}

if (require.main === module) {
  void (async () => {
    const { default: dataSource } = await import('./data-source');
    await dataSource.initialize();
    await seedDefaults(dataSource);
    // eslint-disable-next-line no-console
    console.log('Defaults are in place.');
    await dataSource.destroy();
  })();
}
