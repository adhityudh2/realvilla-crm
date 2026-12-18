import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { allImages, municipalityName, PORTAL_KEYS, sanityImageUrl, websitePath } from '@realvilla/shared';
import { DataSource, In } from 'typeorm';
import { safeEqual } from '../../common/crypto';
import { env, websiteBase } from '../../config/env';
import { OptionListItem, Property, WebsiteAttribute } from '../../entities';
import { IntegrationsService } from './integrations.service';

const esc = (v: unknown): string =>
  String(v ?? '')
    // Characters XML 1.0 does not allow.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const tag = (name: string, value: unknown) => (value === null || value === undefined || value === '' ? '' : `<${name}>${esc(value)}</${name}>`);
const int = (v: number | null) => (v === null || v === undefined ? null : Math.round(v));

/** Listings shown in the feeds: on the market, chosen for the portal, with a price. */
const FEED_STATUSES = ['available', 'reserved'];

/**
 * Listing feeds for the property portals (brief: "Property portals: listing feed export … with a per-property
 * choice of portals"). Each portal reads its own address with the agency's feed key. The format is Kyero's v3 XML,
 * a format many portals read; a portal that needs another format gets its own writer here.
 */
@Injectable()
export class FeedsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly integrations: IntegrationsService,
  ) {}

  async xml(portal: string, key: string): Promise<string> {
    const portals = await this.integrations.enabledPortals();
    const secrets = await this.integrations.secrets('portal_feeds');
    // One answer for every refusal, so the address tells nothing about what is switched on.
    if (!(PORTAL_KEYS as string[]).includes(portal) || !portals.includes(portal) || !secrets.feedToken || !key || !safeEqual(key, secrets.feedToken)) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'No feed here.' });
    }
    const active = await this.integrations.active('portal_feeds');
    const province = String(active?.config.province ?? '');
    const props = await this.db
      .getRepository(Property)
      .createQueryBuilder('p')
      .where('p.status IN (:...s)', { s: FEED_STATUSES })
      .andWhere('p.price IS NOT NULL')
      .andWhere(`p.portals @> :portal::jsonb`, { portal: JSON.stringify([portal]) })
      .orderBy('p.reference', 'ASC')
      .getMany();
    const typeKeys = [...new Set(props.map((p) => p.propertyType).filter(Boolean) as string[])];
    const types = typeKeys.length
      ? await this.db.getRepository(OptionListItem).createQueryBuilder('i').innerJoin('option_list', 'l', 'l.id = i.list_id').where(`l.key = 'property_types'`).andWhere('i.key IN (:...k)', { k: typeKeys }).getMany()
      : [];
    const metaIds = [...new Set(props.flatMap((p) => p.attributes.filter((a) => a.boolean === true).map((a) => a.metaId)))];
    const attributes = metaIds.length ? await this.db.getRepository(WebsiteAttribute).findBy({ sanityId: In(metaIds) }) : [];
    const typeLabel = (k: string | null) => types.find((t) => t.key === k)?.labelEn ?? k ?? '';
    const featureLabel = (id: string) => attributes.find((a) => a.sanityId === id)?.labelEn ?? '';

    const items = props.map((p) => {
      const images = allImages(p.media)
        .map((img) => (img.assetId ? sanityImageUrl(env.SANITY_PROJECT_ID, env.SANITY_DATASET, img.assetId, 1600) : null))
        .filter((u): u is string => !!u)
        .slice(0, 50);
      const features = p.attributes.filter((a) => a.boolean === true).map((a) => featureLabel(a.metaId)).filter(Boolean);
      const live = p.websiteState === 'published';
      return [
        '<property>',
        tag('id', p.id),
        tag('date', p.updatedAt.toISOString().slice(0, 19).replace('T', ' ')),
        tag('ref', p.reference),
        tag('price', int(p.price)),
        '<currency>EUR</currency>',
        tag('price_freq', p.operation === 'rent' || p.operation === 'rental' ? 'month' : 'sale'),
        '<part_ownership>0</part_ownership><leasehold>0</leasehold><new_build>0</new_build>',
        tag('type', typeLabel(p.propertyType)),
        tag('town', municipalityName(p.municipality)),
        tag('province', province),
        tag('location_detail', p.complexName),
        tag('beds', int(p.bedrooms)),
        tag('baths', int(p.bathrooms)),
        `<pool>${features.some((f) => /pool|piscina/i.test(f)) ? 1 : 0}</pool>`,
        p.latitude !== null && p.longitude !== null ? `<location>${tag('latitude', p.latitude)}${tag('longitude', p.longitude)}</location>` : '',
        `<surface_area>${tag('built', int(p.builtArea))}${tag('plot', int(p.plotArea))}</surface_area>`,
        p.energyRating ? `<energy_rating>${tag('consumption', p.energyRating)}</energy_rating>` : '',
        live && websiteBase() ? `<url>${tag('en', `${websiteBase()}${websitePath(p.reference, 'en')}`)}${tag('es', `${websiteBase()}${websitePath(p.reference, 'es')}`)}</url>` : '',
        `<title>${tag('en', p.titleEn)}${tag('es', p.titleEs)}</title>`,
        `<desc>${tag('en', p.descriptionEn)}${tag('es', p.descriptionEs)}</desc>`,
        features.length ? `<features>${features.map((f) => tag('feature', f)).join('')}</features>` : '',
        images.length ? `<images>${images.map((u, i) => `<image id="${i + 1}">${tag('url', u)}</image>`).join('')}</images>` : '',
        '</property>',
      ].join('');
    });
    await this.integrations.markRun('portal_feeds', null);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<root><kyero><feed_version>3</feed_version></kyero>${items.join('\n')}</root>\n`;
  }
}
