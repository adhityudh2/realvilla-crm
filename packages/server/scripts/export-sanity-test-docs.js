/**
 * Writes the exact Sanity mutations the CRM's website sync makes for one [TEST] listing, without touching Sanity:
 *   1-create-live.json    new listing, status available: published in English and Spanish, plus the translation link
 *   2-update-price.json   the price changes: both languages replaced, translation link already there
 *   3-unpublish.json      status withdrawn: listing moved back to a Sanity draft, live version deleted
 * Uses the local database (for the website catalog ids) and an in-memory Sanity that records the mutations.
 * The test property is removed from the local database at the end.
 *
 * Usage: node scripts/export-sanity-test-docs.js <output folder>   (after `nest build`)
 */
/* eslint-disable */
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
process.env.BACKGROUND_JOBS = '';
process.env.SANITY_WRITES = 'test-only';
const { Test } = require('@nestjs/testing');
const { getDataSourceToken } = require('@nestjs/typeorm');
const dist = path.join(__dirname, '..', 'dist');
const { AppModule } = require(path.join(dist, 'app.module'));
const { Property } = require(path.join(dist, 'entities'));
const { FakeSanity } = require(path.join(dist, 'modules/website/fake-sanity'));
const { SANITY_API } = require(path.join(dist, 'modules/website/sanity.client'));
const { WebsiteSyncService } = require(path.join(dist, 'modules/website/website-sync.service'));

(async () => {
  const out = process.argv[2];
  if (!out) throw new Error('Give an output folder');
  fs.mkdirSync(out, { recursive: true });
  const fake = new FakeSanity();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(SANITY_API).useValue(fake).compile();
  const app = mod.createNestApplication({ logger: ['error'] });
  await app.init();
  const db = app.get(getDataSourceToken());
  const sync = app.get(WebsiteSyncService);
  const repo = db.getRepository(Property);
  const sample = await repo.findOne({ where: { reference: 'RV0006' } });
  let p;
  try {
    p = await repo.save(
      repo.create({
        reference: 'RVTEST01',
        status: 'available',
        statusChangedAt: new Date(),
        operation: 'sale',
        propertyType: 'villa',
        price: 123456,
        titleEn: '[TEST] CRM sync check, please ignore',
        titleEs: '[TEST] Prueba de sincronización del CRM, ignorar',
        descriptionEn: 'Test listing written by the REALVILLA CRM to check the website sync.\n\nIt is not a real property.',
        descriptionEs: 'Anuncio de prueba escrito por el CRM de REALVILLA para comprobar la sincronización.\n\nNo es un inmueble real.',
        bedrooms: 3,
        bathrooms: 2,
        builtArea: 150,
        plotArea: 400,
        municipality: 'adeje',
        postalCode: '38670',
        energyRating: 'E',
        attributes: sample ? sample.attributes : [],
      }),
    );
    const step = async (file, change, mode = 'live') => {
      if (change) await repo.update({ id: p.id }, change);
      const before = fake.mutations.length;
      await sync.push(p.id, mode, null);
      const muts = fake.mutations.slice(before).flat();
      fs.writeFileSync(path.join(out, file), JSON.stringify({ mutations: muts }, null, 2) + '\n');
      console.log(`${file}: ${muts.length} mutation(s)`);
    };
    await step('1-create-live.json');
    await step('2-update-price.json', { price: 119000 });
    await step('3-unpublish.json', { status: 'withdrawn', statusChangedAt: new Date() });
  } finally {
    if (p) await repo.delete({ id: p.id });
    await sync.drain();
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
