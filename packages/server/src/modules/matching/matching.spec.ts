import { emptySearchCriteria, migrateFeatures } from '@realvilla/shared';
import { scoreMatch } from './matching.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
const property = (attributes: any[]) => ({ id: 'p', reference: 'RV1', status: 'available', operation: 'sale', propertyType: null, price: 300000, bedrooms: 3, bathrooms: 2, builtArea: 120, municipality: null, attributes, responsibleUserId: null }) as any;
const types = new Map([
  ['pool', 'boolean'],
  ['parking', 'number'],
  ['views', 'select'],
]);

describe('Website attributes as search criteria', () => {
  it('excludes a property without a must-have attribute and scores a nice-to-have one', () => {
    const c = { ...emptySearchCriteria(), attributes: { pool: { importance: 'required' as const }, parking: { importance: 'preferred' as const, min: 2 } } };
    expect(scoreMatch(c, property([]), new Set(), 10, null, types)).toBeNull();
    const withPool = scoreMatch(c, property([{ metaId: 'pool', boolean: true }, { metaId: 'parking', number: 1 }]), new Set(), 10, null, types)!;
    expect(withPool.matched).toContain('attr:pool');
    expect(withPool.missed).toEqual(['attr:parking']);
    const both = scoreMatch(c, property([{ metaId: 'pool', boolean: true }, { metaId: 'parking', number: 2 }]), new Set(), 10, null, types)!;
    expect(both.score).toBe(100);
  });

  it('checks a choice against the options the buyer picked, and ignores an attribute the website dropped', () => {
    const c = { ...emptySearchCriteria(), attributes: { views: { importance: 'required' as const, values: ['Sea'] }, gone: { importance: 'required' as const } } };
    expect(scoreMatch(c, property([{ metaId: 'views', select: 'Mountain' }]), new Set(), 10, null, types)).toBeNull();
    expect(scoreMatch(c, property([{ metaId: 'views', selectArray: ['Mountain', 'sea'] }]), new Set(), 10, null, types)).not.toBeNull();
  });

  it('moves old fixed features to the attribute that stands for them', () => {
    const attrs = [
      { sanityId: 'pool', valueType: 'boolean', labelEn: 'Swimming pool', labelEs: 'Piscina', shortLabelEn: 'Pool', shortLabelEs: 'Piscina' },
      { sanityId: 'parking', valueType: 'number', labelEn: 'Garage spaces', labelEs: 'Plazas de garaje', shortLabelEn: 'Garage', shortLabelEs: 'Garaje' },
    ];
    const moved = migrateFeatures({ ...emptySearchCriteria(), features: { pool: 'required', garage: 'preferred', seaView: 'preferred' } }, attrs);
    expect(moved.attributes).toEqual({ pool: { importance: 'required' }, parking: { importance: 'preferred' } });
    expect(moved.features).toEqual({ seaView: 'preferred' });
  });
});
