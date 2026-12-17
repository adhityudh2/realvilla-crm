import { emptyMedia } from '@realvilla/shared';
import type { Property } from '../../entities';
import { blocksToText, mergeImages, textToBlocks } from './portable-text';
import { MapContext, fromSanity, toSanity } from './property-mapper';

const ctx: MapContext = {
  typeByCategory: new Map([['cat-villa', 'villa']]),
  categoryByType: new Map([['villa', 'cat-villa']]),
  municipalityKeyByName: new Map([['Guía de Isora', 'guia_de_isora']]),
  municipalityNameByKey: new Map([['guia_de_isora', 'Guía de Isora']]),
  attributeMap: { bedrooms: 'meta-beds', bathrooms: 'meta-baths', builtArea: 'meta-built' },
};

describe('description text <-> Portable Text', () => {
  const text = [
    '## Sea views',
    '',
    'A **bright** villa with *private* pool and __garden__. See [the plan](https://example.com/plan).',
    '',
    '- Three bedrooms',
    '- Garage',
    '',
    '> Quiet street',
  ].join('\n');

  it('round-trips headings, marks, links, lists and quotes', () => {
    const blocks = textToBlocks(text);
    expect(blocks.map((b) => b.style)).toEqual(['h2', 'normal', 'normal', 'normal', 'blockquote']);
    expect(blocks[2].listItem).toBe('bullet');
    const para = blocks[1];
    expect(para.children.find((c) => c.text === 'bright')?.marks).toEqual(['strong']);
    expect(para.markDefs[0]).toMatchObject({ _type: 'link', href: 'https://example.com/plan' });
    expect(blocksToText(blocks)).toBe(text);
  });

  it('keeps images that sit inside the website description', () => {
    const existing = [...textToBlocks('First\n\nSecond'), { _type: 'image', _key: 'img1', asset: { _ref: 'image-a-1x1-jpg' } }];
    const merged = mergeImages('First changed\n\nSecond\n\nThird', existing);
    expect(merged.map((b) => b._type)).toEqual(['block', 'block', 'image', 'block']);
  });

  it('escapes characters that would read as formatting', () => {
    const blocks = textToBlocks('Price 2*3 \\*not italic\\*');
    expect(blocks[0].children.map((c) => c.text).join('')).toBe('Price 2*3 *not italic*');
  });
});

describe('Sanity listing <-> CRM property', () => {
  const en = {
    _id: 'p-en',
    _type: 'property',
    language: 'en',
    title: 'Villa Sol',
    propertyCode: 'RV0042',
    description: textToBlocks('Lovely villa.'),
    price: 950000,
    status: 'reserved',
    location: { complexName: 'Abama', municipality: 'Guía de Isora', postalCode: '38687', coordinates: { lat: 28.2, lng: -16.8 } },
    category: { _ref: 'cat-villa' },
    image: { _type: 'image', asset: { _ref: 'image-cover-1200x800-jpg' } },
    gallery: [
      {
        _key: 'g1',
        title: 'Photos',
        mediaType: 'regular',
        items: [{ _key: 'i1', _type: 'image', asset: { _ref: 'image-one-800x600-jpg' }, caption: 'Pool' }],
      },
    ],
    meta: [
      { _key: 'm1', metaKey: { _ref: 'meta-beds' }, numberValue: 4 },
      { _key: 'm2', metaKey: { _ref: 'drafts.meta-pool' }, booleanValue: true },
    ],
  };
  const es = {
    ...en,
    _id: 'p-es',
    language: 'es',
    title: 'Villa Sol (ES)',
    description: textToBlocks('Preciosa villa.'),
    gallery: [{ ...en.gallery[0], title: 'Fotos', items: [{ ...en.gallery[0].items[0], caption: 'Piscina' }] }],
  };

  it('merges both languages into one property', () => {
    const p = fromSanity(en, es, ctx);
    expect(p).toMatchObject({
      reference: 'RV0042',
      status: 'reserved',
      titleEn: 'Villa Sol',
      titleEs: 'Villa Sol (ES)',
      descriptionEs: 'Preciosa villa.',
      price: 950000,
      propertyType: 'villa',
      municipality: 'guia_de_isora',
      latitude: 28.2,
      bedrooms: 4,
    });
    expect(p.attributes.find((a) => a.metaId === 'meta-pool')?.boolean).toBe(true);
    expect(p.media.groups[0]).toMatchObject({ titleEn: 'Photos', titleEs: 'Fotos' });
    expect(p.media.groups[0].items[0]).toMatchObject({ kind: 'image', captionEn: 'Pool', captionEs: 'Piscina' });
  });

  it('writes the CRM fields back per language, keeping the CRM numbers', () => {
    const p = { id: 'crm-1', ...fromSanity(en, es, ctx), bedrooms: 5, status: 'available', media: fromSanity(en, es, ctx).media } as Property;
    const out = toSanity(p, 'es', ctx, es, new Date('2026-12-17T10:00:00Z'));
    expect(out.set).toMatchObject({
      language: 'es',
      title: 'Villa Sol (ES)',
      propertyCode: 'RV0042',
      price: 950000,
      status: 'for-sale',
      crmId: 'crm-1',
      category: { _ref: 'cat-villa' },
      location: { municipality: 'Guía de Isora', coordinates: { lat: 28.2, lng: -16.8 } },
    });
    expect(out.set.gallery[0].title).toBe('Fotos');
    expect(out.set.gallery[0].items[0].caption).toBe('Piscina');
    const beds = out.set.meta.find((m: { metaKey: { _ref: string } }) => m.metaKey._ref === 'meta-beds');
    expect(beds).toMatchObject({ _key: 'm1', numberValue: 5 });
    expect(blocksToText(out.set.description)).toBe('Preciosa villa.');
  });

  it('leaves the website status alone for draft statuses and removes empty values', () => {
    const p = { id: 'x', ...fromSanity(en, null, ctx), status: 'draft', price: null, propertyType: null, media: emptyMedia() } as Property;
    const out = toSanity(p, 'en', ctx, { _id: 'p-en', _type: 'property', status: 'sold' }, new Date());
    expect(out.set.status).toBeUndefined();
    expect(out.unset).toEqual(expect.arrayContaining(['price', 'category', 'image']));
  });
});

describe('signWebhook', () => {
  it('produces a header the webhook check accepts', () => {
    const { signWebhook } = require('./website-sync.service');
    const header = signWebhook('{"_id":"x"}', 'secret', 1700000000000);
    expect(header).toMatch(/^t=1700000000000,v1=[A-Za-z0-9_-]+$/);
  });
});
