import { createHash, randomBytes } from 'node:crypto';
import type { ListenEvent, MutateResult, Mutation, SanityApi, SanityDoc } from './sanity.client';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * In-memory stand-in for Sanity, for tests. It understands only the queries the CRM sends.
 * Nothing here talks to the network.
 */
export class FakeSanity implements SanityApi {
  configured = true;
  canWrite = true;
  docs = new Map<string, SanityDoc>();
  mutations: Mutation[][] = [];
  uploads: string[] = [];

  seed(...docs: SanityDoc[]) {
    for (const d of docs) this.docs.set(d._id, { _rev: rev(), _updatedAt: new Date().toISOString(), ...d });
  }

  private all(type?: string) {
    return [...this.docs.values()].filter((d) => !type || d._type === type);
  }

  async query<T>(groq: string, params: Record<string, any> = {}): Promise<T> {
    const q = groq.replace(/\s+/g, ' ');
    const published = (d: SanityDoc) => !d._id.startsWith('drafts.');
    if (q.includes('_id == $draft || references($id)')) {
      return this.all().filter((d) => d._id === params.id || d._id === params.draft ||
        d.meta?.some((m: any) => m.metaKey?._ref === params.id)) as T;
    }
    if (q.includes('"categories":')) {
      const cats = this.all('propertyCategory').filter(published);
      const metaCats = this.all('propertyMetaCategory');
      const metas = this.all('propertyMeta')
        .filter(published)
        .map((m) => ({ ...m, category: m.category?._ref ? { title: metaCats.find((c) => c._id === m.category._ref)?.title } : null }));
      return { categories: cats.map((c) => ({ ...c, slug: c.slug?.current })), metas } as T;
    }
    if (q.startsWith('*[_type == "propertyMetaCategory"')) {
      return this.all('propertyMetaCategory').filter(published) as T;
    }
    if (q.includes('"docs": *[_type == "property"]')) {
      return { docs: this.all('property'), meta: this.translationMeta() } as T;
    }
    if (q.includes('translation.metadata') && q.includes('references($id)')) {
      return this.translationMeta().filter((m) => m.translations.some((t: any) => t.ref === params.id)) as T;
    }
    if (q.includes('propertyCode == *[_id == $id][0].propertyCode')) {
      const code = this.docs.get(params.id)?.propertyCode;
      return this.all('property').filter((d) => params.ids.includes(d._id) || (code && d.propertyCode === code)) as T;
    }
    if (q.includes('_id in $ids')) {
      return this.all().filter((d) => params.ids.includes(d._id)) as T;
    }
    throw new Error(`FakeSanity does not understand: ${q.slice(0, 120)}`);
  }

  private translationMeta() {
    return this.all('translation.metadata').map((m) => ({
      _id: m._id,
      translations: (m.translations ?? []).map((t: any) => ({ lang: t._key, ref: t.value?._ref })),
    }));
  }

  async mutate(mutations: Mutation[]): Promise<MutateResult> {
    this.mutations.push(mutations);
    const touched: SanityDoc[] = [];
    for (const m of mutations) {
      if ('createOrReplace' in m) touched.push(this.put(m.createOrReplace));
      else if ('create' in m) {
        if (this.docs.has(m.create._id)) throw new Error('exists');
        touched.push(this.put(m.create));
      } else if ('createIfNotExists' in m) {
        if (!this.docs.has(m.createIfNotExists._id)) touched.push(this.put(m.createIfNotExists));
      } else if ('delete' in m) this.docs.delete(m.delete.id);
      else if ('patch' in m) {
        const d = this.docs.get(m.patch.id);
        if (!d) throw new Error('missing');
        touched.push(this.put({ ...d, ...(m.patch.set ?? {}) }));
      }
    }
    return { transactionId: rev(), documents: touched };
  }

  private put(doc: SanityDoc) {
    const d = { ...JSON.parse(JSON.stringify(doc)), _rev: rev(), _updatedAt: new Date().toISOString() };
    this.docs.set(d._id, d);
    return d;
  }

  async uploadImage(data: Buffer) {
    const id = `image-${createHash('sha1').update(data).digest('hex').slice(0, 20)}-100x100-jpg`;
    this.uploads.push(id);
    this.docs.set(id, { _id: id, _type: 'sanity.imageAsset' });
    return { _id: id };
  }

  listen(_groq: string, _onEvent: (e: ListenEvent) => void) {
    return () => undefined;
  }
}

const rev = () => randomBytes(8).toString('hex');
