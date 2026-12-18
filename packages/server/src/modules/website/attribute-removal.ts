import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { AttributeRemovalReview, WebsiteSettings } from '@realvilla/shared';
import { createHash } from 'node:crypto';
import { In, type EntityManager } from 'typeorm';
import { env } from '../../config/env';
import { AuditLog, Buyer, FieldMetadata, Property, WebsiteAttribute } from '../../entities';
import type { Mutation, SanityApi, SanityDoc } from './sanity.client';

// A property or buyer search opened before deletion must not reintroduce the removed criterion.
export async function requireActiveAttributes(manager: EntityManager, ids: string[]) {
  const custom = [...new Set(ids.filter((id) => id.startsWith('crm-meta-')))];
  if (custom.length && await manager.countBy(WebsiteAttribute, { sanityId: In(custom), isActive: true }) !== custom.length) {
    throw new ConflictException('An attribute was removed. Reload the record before saving.');
  }
}

const protectedAttribute = () => new ForbiddenException('Only unmapped CRM custom attributes can be deleted.');

/** Read current usage again inside the delete transaction so a newly affected property
 * cannot be silently added to a previous confirmation. */
export async function reviewRemoval(
  manager: EntityManager, sanity: SanityApi, settings: WebsiteSettings, id: string, lock = false,
) {
  const plot = id === 'plotArea';
  const options = lock ? { lock: { mode: 'pessimistic_write' as const } } : {};
  let docs: SanityDoc[] = [];
  let definition: SanityDoc | undefined;
  if (plot) {
    const field = await manager.findOne(FieldMetadata, { where: { objectKey: 'property', name: id, isActive: true }, ...options });
    if (!field || settings.attributeMap.plotArea) throw protectedAttribute();
  } else {
    const attr = await manager.findOne(WebsiteAttribute, { where: { sanityId: id, isActive: true }, ...options });
    if (!id.startsWith('crm-meta-') || !attr || attr.categoryEn || attr.categoryEs || Object.values(settings.attributeMap).includes(id)) {
      throw protectedAttribute();
    }
    if (!sanity.canWrite || env.SANITY_WRITES === 'off') throw new ServiceUnavailableException('Website writes are disabled.');
    const linked = await sanity.query<SanityDoc[]>(
      '*[_id == $id || _id == $draft || references($id)] | order(_id asc){_id,_type,_rev,category,propertyCode,title,language,meta}',
      { id, draft: 'drafts.' + id },
    );
    definition = linked.find((d) => d._id === id);
    if (!definition || definition._type !== 'propertyMeta' || definition.category?._ref) throw protectedAttribute();
    docs = linked.filter((d) => d !== definition);
    for (const doc of docs) {
      if (doc._type !== 'property' || doc._id.startsWith('versions.') || !Array.isArray(doc.meta) ||
          !doc.meta.some((m) => m.metaKey?._ref === id)) {
        throw new ConflictException('This attribute has other references or pending changes in Sanity. Review them in Studio first.');
      }
      if (env.SANITY_WRITES === 'test-only' && !(doc._id.replace(/^drafts\./, '').startsWith('crm-') && String(doc.title).startsWith('[TEST]'))) {
        throw new ForbiddenException('Test mode cannot change these website listings.');
      }
    }
  }

  const query = manager.createQueryBuilder(Property, 'p')
    .select(['p.id', 'p.reference', 'p.titleEn', 'p.titleEs', 'p.updatedAt', 'p.sanityIdEn', 'p.sanityIdEs'])
    .orderBy('p.reference');
  if (plot) query.where('p.plotArea IS NOT NULL');
  else query.where('p.attributes @> CAST(:match AS jsonb)', { match: JSON.stringify([{ metaId: id }]) });
  const buyers = manager.createQueryBuilder(Buyer, 'b').select('b.id')
    .where("jsonb_exists(b.searchCriteria -> 'attributes', :id)", { id }).orderBy('b.id');
  if (lock) {
    query.setLock('pessimistic_write');
    buyers.setLock('pessimistic_write');
  }
  const rows = await query.getMany();
  const buyerIds = plot ? [] : (await buyers.getMany()).map((b) => b.id);
  const properties = rows.map(({ reference, titleEn, titleEs }) => ({ reference, titleEn, titleEs }));
  const ids = new Set(rows.flatMap((p) => [p.sanityIdEn, p.sanityIdEs]));
  for (const doc of docs) {
    if (ids.has(doc._id.replace(/^drafts\./, ''))) continue;
    const reference = doc.propertyCode || doc._id;
    const item = properties.find((p) => p.reference === reference);
    if (!item) properties.push({ reference, titleEn: doc.title || '', titleEs: doc.title || '' });
  }
  const revision = createHash('sha256').update(JSON.stringify([id, rows, buyerIds, definition?._rev, docs.map((d) => [d._id, d._rev])])).digest('hex');
  const review: AttributeRemovalReview = { revision, properties, buyerSearches: buyerIds.length, websiteDocuments: docs.length };
  return { review, rows, buyerIds, docs, definition };
}

export async function removeAttribute(
  tx: EntityManager, sanity: SanityApi, settings: WebsiteSettings, id: string, revision: string, userId: string,
) {
  const { review, rows, buyerIds, docs, definition } = await reviewRemoval(tx, sanity, settings, id, true);
  if (review.revision !== revision) throw new ConflictException('Usage changed. Close this window and review the affected properties again.');
  const propertyIds = rows.map((p) => p.id);
  if (id === 'plotArea') {
    await tx.update(FieldMetadata, { objectKey: 'property', name: id }, { isActive: false });
    if (propertyIds.length) await tx.update(Property, propertyIds, { plotArea: null });
  } else {
    await tx.update(WebsiteAttribute, { sanityId: id }, { isActive: false });
    if (propertyIds.length) await tx.query(
      `UPDATE property SET attributes = COALESCE((
        SELECT jsonb_agg(a ORDER BY n) FROM jsonb_array_elements(attributes) WITH ORDINALITY AS items(a,n)
        WHERE a->>'metaId' IS DISTINCT FROM $1
      ), '[]'::jsonb), updated_at = now() WHERE id = ANY($2::uuid[])`, [id, propertyIds],
    );
    if (buyerIds.length) await tx.query(
      "UPDATE buyer SET search_criteria = search_criteria #- ARRAY['attributes', $1::text], updated_at = now() WHERE id = ANY($2::uuid[])", [id, buyerIds],
    );
  }
  await tx.save(AuditLog, {
    userId, action: 'website.attribute_deleted', summary: id,
    before: { propertyIds, buyerSearches: buyerIds.length, websiteDocuments: docs.length },
  });
  // One revision-checked Sanity transaction. Any failure rolls back the CRM edits.
  if (definition) {
    const changes: Mutation[] = docs.map((doc) => {
      const meta = doc.meta.filter((m: { metaKey?: { _ref?: string } }) => m.metaKey?._ref !== id);
      return { patch: { id: doc._id, ifRevisionID: doc._rev, set: { meta } } };
    });
    changes.push({ patch: { id, ifRevisionID: definition._rev, unset: ['showOnSearchModal'] } }, { delete: { id } });
    await sanity.mutate(changes);
  }
  return { removed: id };
}
