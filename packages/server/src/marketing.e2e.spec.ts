import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DEFAULT_TEMPLATES } from '@realvilla/shared';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { seedDefaults } from './database/seed';
import { SettingsService } from './modules/settings/settings.service';
import { MarketingTemplate, Notification, Property, Role, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { MarketingService } from './modules/marketing/marketing.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';
import { WebsiteSyncService } from './modules/website/website-sync.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const PNG2 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 9)]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(64, 32)]);

describe('Phase 5: marketing studio', () => {
  let app: INestApplication;
  let db: DataSource;
  const cookie: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const http = () => request(app.getHttpServer());

  const signIn = async (key: string, roleKey: string) => {
    const role = await db.getRepository(Role).findOneByOrFail({ key: roleKey });
    const user = await db.getRepository(User).save(db.getRepository(User).create({ email: `${key}@example.com`, firstName: key, lastName: 'Test', phone: '+34 600 000 000', roleId: role.id, status: 'active' } as any) as any);
    userId[key] = (user as any).id;
    const session = await app.get(AuthService).createSession(user as any, { ip: '', userAgent: 'test' });
    cookie[key] = `rv_session=${(session as { sessionToken: string }).sessionToken}`;
  };
  const as = (who: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie[who]),
    post: (url: string, body?: object) => http().post(url).set(H).set('Cookie', cookie[who]).send(body),
    patch: (url: string, body: object) => http().patch(url).set(H).set('Cookie', cookie[who]).send(body),
    del: (url: string) => http().delete(url).set(H).set('Cookie', cookie[who]),
    assets: (meta: object, files: { data: Buffer; name: string }[]) => {
      let r = http().post('/api/marketing/assets').set(H).set('Cookie', cookie[who]).field('meta', JSON.stringify(meta));
      for (const f of files) r = r.attach('files', f.data, f.name);
      return r;
    },
    image: (url: string, data: Buffer, name: string) => http().post(url).set(H).set('Cookie', cookie[who]).attach('file', data, name),
  });

  let villa: Property;
  let flat: Property;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(SANITY_API).useValue(new FakeSanity()).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] }));
    await app.init();
    db = app.get<DataSource>(getDataSourceToken());
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.runMigrations();
    await seedDefaults(db);
    // The app may have read settings from the old schema while starting up.
    app.get(SettingsService).forget();
    await app.get(MarketingService).seedTemplates();
    await signIn('admin', 'super_admin');
    await signIn('manager', 'manager');
    await signIn('agent', 'agent');
    await signIn('agent2', 'agent');
    await signIn('marketing', 'marketing_assistant');
    await signIn('advisor', 'financial_advisor');
    const props = db.getRepository(Property);
    const base = { status: 'available', statusChangedAt: new Date(), propertyType: 'villa', operation: 'sale' };
    villa = await props.save(props.create({ ...base, reference: 'RV0801', titleEs: 'Villa marketing', titleEn: 'Marketing villa', responsibleUserId: userId.agent, municipality: 'adeje', price: 600_000, builtArea: 200, bedrooms: 4, bathrooms: 3, energyRating: 'B' } as any) as any);
    flat = await props.save(props.create({ ...base, reference: 'RV0802', titleEs: 'Otra villa', responsibleUserId: userId.agent2, municipality: 'adeje', price: 450_000, builtArea: 180 } as any) as any);
    await props.save(props.create({ ...base, reference: 'RV0803', titleEs: 'Villa lejos', responsibleUserId: userId.agent2, municipality: 'arona', price: 300_000, builtArea: 150 } as any) as any);
    await props.save(props.create({ ...base, reference: 'RV0804', titleEs: 'Piso', propertyType: 'apartment', responsibleUserId: userId.agent2, municipality: 'adeje', price: 200_000, builtArea: 80 } as any) as any);
  });

  afterAll(async () => {
    await app.get(WebsiteSyncService).drain();
    await app.close();
  });

  it('starts with the agency templates, and keeps out roles without the studio', async () => {
    expect(await db.getRepository(MarketingTemplate).count()).toBe(DEFAULT_TEMPLATES.length);
    // Seeding twice adds nothing.
    await app.get(MarketingService).seedTemplates();
    expect(await db.getRepository(MarketingTemplate).count()).toBe(DEFAULT_TEMPLATES.length);
    const res = await as('agent').get('/api/marketing/templates').expect(200);
    expect(res.body).toHaveLength(DEFAULT_TEMPLATES.length);
    expect(res.body.every((t: any) => t.scope === 'agency' && t.canEdit === false)).toBe(true);
    const social = await as('agent').get('/api/marketing/templates?kind=social').expect(200);
    expect(social.body.every((t: any) => t.kind === 'social')).toBe(true);
    await as('advisor').get('/api/marketing/templates').expect(403);
    await as('advisor').get('/api/marketing/settings').expect(403);
  });

  let personalId: string;

  it('lets agents copy agency templates as their own, and only brand editors change agency ones', async () => {
    const list = await as('agent').get('/api/marketing/templates').expect(200);
    const brochure = list.body.find((t: any) => t.kind === 'brochure');
    await as('agent').patch(`/api/marketing/templates/${brochure.id}`, { name: 'Mine now' }).expect(403);
    await as('agent').post('/api/marketing/templates', { name: 'Agency try', scope: 'agency', kind: 'social', theme: 'just_listed', layout: 'classic', formats: ['ig_square'] }).expect(403);
    const copy = await as('agent').post(`/api/marketing/templates/${brochure.id}/copy`).expect(201);
    expect(copy.body).toMatchObject({ scope: 'personal', ownerUserId: userId.agent, copiedFromId: brochure.id, canEdit: true, kind: 'brochure' });
    personalId = copy.body.id;
    const edited = await as('agent').patch(`/api/marketing/templates/${personalId}`, { name: 'My brochure', options: { showAgent: false } }).expect(200);
    expect(edited.body).toMatchObject({ name: 'My brochure', options: expect.objectContaining({ showAgent: false, showPrice: true }) });
    // A size that kind cannot make is refused.
    await as('agent').patch(`/api/marketing/templates/${personalId}`, { formats: ['story'] }).expect(400);
    // Another agent does not see it; the marketing assistant does and may edit it.
    const other = await as('agent2').get('/api/marketing/templates').expect(200);
    expect(other.body.some((t: any) => t.id === personalId)).toBe(false);
    await as('agent2').patch(`/api/marketing/templates/${personalId}`, { name: 'x' }).expect(404);
    const mkt = await as('marketing').get('/api/marketing/templates').expect(200);
    expect(mkt.body.find((t: any) => t.id === personalId)).toMatchObject({ ownerName: 'agent Test', canEdit: true });
    // Brand editors make agency templates.
    const agency = await as('marketing').post('/api/marketing/templates', { name: 'Open house gold', scope: 'agency', kind: 'social', theme: 'open_house', layout: 'framed', formats: ['ig_square', 'story', 'brochure'], captionEs: 'Jornada de puertas abiertas {title}' }).expect(201);
    expect(agency.body.formats).toEqual(['ig_square', 'story']);
    // Deleting archives it: it leaves the list.
    await as('marketing').del(`/api/marketing/templates/${agency.body.id}`).expect(204);
    const after = await as('marketing').get('/api/marketing/templates').expect(200);
    expect(after.body.some((t: any) => t.id === agency.body.id)).toBe(false);
  });

  it('keeps the brand kit to brand editors and the approval switch to the admin', async () => {
    const s = await as('agent').get('/api/marketing/settings').expect(200);
    expect(s.body).toMatchObject({ approvalRequired: false, canEditBrand: false, brand: expect.objectContaining({ accentColor: '#BCAF8B' }) });
    await as('agent').patch('/api/marketing/settings', { brand: { accentColor: '#000000' } }).expect(403);
    await as('marketing').patch('/api/marketing/settings', { brand: { accentColor: 'gold' } }).expect(400);
    const ok = await as('marketing').patch('/api/marketing/settings', { brand: { accentColor: '#C8B48A', phone: '+34 922 000 000' } }).expect(200);
    expect(ok.body.brand).toMatchObject({ accentColor: '#C8B48A', phone: '+34 922 000 000', primaryColor: '#111111' });
    await as('marketing').patch('/api/marketing/settings', { approvalRequired: true }).expect(403);
    // The logo is an uploaded picture.
    const logo = await as('marketing').image('/api/marketing/logo', PNG, 'logo.png').expect(201);
    await as('marketing').patch('/api/marketing/settings', { brand: { logoFileId: logo.body.id } }).expect(200);
    await as('marketing').patch('/api/marketing/settings', { brand: { logoFileId: '00000000-0000-4000-8000-000000000000' } }).expect(400);
    const on = await as('admin').patch('/api/marketing/settings', { approvalRequired: true }).expect(200);
    expect(on.body.approvalRequired).toBe(true);
  });

  it('gives the studio the property in both languages, its photos and the agent', async () => {
    const photo = await as('agent').image('/api/media/images', PNG2, 'front.png').expect(201);
    await db.getRepository(Property).update(villa.id, { media: { cover: { key: 'cover1', fileId: photo.body.id }, groups: [] } } as any);
    const res = await as('agent').get(`/api/marketing/properties/${villa.id}/context`).expect(200);
    expect(res.body.property).toMatchObject({ reference: 'RV0801', price: 600_000, title: { en: 'Marketing villa', es: 'Villa marketing' }, bedrooms: 4, energyRating: 'B', websiteUrl: null });
    expect(res.body.agent).toMatchObject({ name: 'agent Test', phone: '+34 600 000 000' });
    expect(res.body.photos).toEqual([expect.objectContaining({ key: 'cover1', url: `/api/marketing/photos/${villa.id}/cover1` })]);
    const img = await as('agent').get(res.body.photos[0].url).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(Buffer.from(img.body).equals(PNG2)).toBe(true);
    await as('agent').get(`/api/marketing/photos/${villa.id}/nothing`).expect(404);
    // Another agent sees only part of colleagues' records, the advisor nothing.
    await as('advisor').get(`/api/marketing/properties/${villa.id}/context`).expect(403);
  });

  it('finds comparables of the same type, the same town first', async () => {
    const res = await as('manager').get(`/api/marketing/properties/${villa.id}/comparables`).expect(200);
    expect(res.body.comparables.map((c: any) => c.reference)).toEqual(['RV0802', 'RV0803']);
    expect(res.body.comparables[0]).toMatchObject({ pricePerM2: 2500 });
    expect(res.body.averagePricePerM2).toBe(2250);
    expect(res.body.suggestedPrice).toBe(450_000);
  });

  let setAsset: any;

  it('sends material for approval when the switch is on, and blocks the download until then', async () => {
    const meta = { propertyId: villa.id, templateId: personalId, format: 'brochure', locale: 'es', title: 'Folleto RV0801', caption: '' };
    // Wrong kind of file for the size.
    await as('agent').assets(meta, [{ data: PNG, name: 'x.png' }]).expect(400);
    await as('agent').assets({ ...meta, format: 'ig_square' }, [{ data: PDF, name: 'x.pdf' }]).expect(400);
    await as('agent').assets({ ...meta, format: 'ig_square' }, [{ data: PNG, name: 'a.png' }, { data: PNG2, name: 'b.png' }]).expect(400);
    await as('advisor').assets(meta, [{ data: PDF, name: 'x.pdf' }]).expect(403);
    const res = await as('agent').assets(meta, [{ data: PDF, name: 'folleto.pdf' }]).expect(201);
    expect(res.body).toHaveLength(1);
    setAsset = res.body[0];
    expect(setAsset).toMatchObject({ status: 'pending', kind: 'brochure', templateName: 'My brochure', fileName: 'RV0801-brochure-es.pdf', canDownload: false });
    await as('agent').get(`/api/marketing/assets/${setAsset.id}/file`).expect(403);
    // Approvers are told.
    const told = await db.getRepository(Notification).find({ where: { type: 'marketing_approval' } as any });
    expect(told.map((n: any) => n.userId).sort()).toEqual(expect.arrayContaining([userId.admin, userId.manager, userId.marketing]));
    // Another agent does not see it while it waits.
    const other = await as('agent2').get('/api/marketing/assets').expect(200);
    expect(other.body.some((a: any) => a.id === setAsset.id)).toBe(false);
    await as('agent2').get(`/api/marketing/assets/${setAsset.id}/file`).expect(404);
  });

  it('lets an approver reject with a note, then approve, and the file opens', async () => {
    await as('agent').post(`/api/marketing/assets/${setAsset.id}/review`, { approve: true }).expect(403);
    await as('marketing').post(`/api/marketing/assets/${setAsset.id}/review`, { approve: false }).expect(400);
    const rejected = await as('marketing').post(`/api/marketing/assets/${setAsset.id}/review`, { approve: false, note: 'Use the sea view photo first' }).expect(201);
    expect(rejected.body[0]).toMatchObject({ status: 'rejected', reviewNote: 'Use the sea view photo first', reviewedByName: 'marketing Test' });
    const back = await db.getRepository(Notification).find({ where: { userId: userId.agent, type: 'marketing_review' } as any });
    expect(back).toHaveLength(1);
    const approved = await as('marketing').post(`/api/marketing/assets/${setAsset.id}/review`, { approve: true }).expect(201);
    expect(approved.body[0].status).toBe('ready');
    const file = await as('agent').get(`/api/marketing/assets/${setAsset.id}/file?download=1`).expect(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toContain('attachment; filename="RV0801-brochure-es.pdf"');
    const other = await as('agent2').get('/api/marketing/assets').expect(200);
    expect(other.body.some((a: any) => a.id === setAsset.id)).toBe(true);
  });

  it('keeps a carousel as one set, made by an approver without waiting', async () => {
    const res = await as('marketing')
      .assets({ propertyId: flat.id, templateId: null, format: 'ig_carousel', locale: 'en', title: 'Carousel RV0802', caption: 'Just listed' }, [
        { data: PNG, name: '1.png' },
        { data: PNG2, name: '2.png' },
      ])
      .expect(201);
    expect(res.body.map((a: any) => [a.position, a.status, a.fileName])).toEqual([
      [1, 'ready', 'RV0802-ig_carousel-en-1.png'],
      [2, 'ready', 'RV0802-ig_carousel-en-2.png'],
    ]);
    expect(res.body[0].setId).toBe(res.body[1].setId);
    const filtered = await as('marketing').get(`/api/marketing/assets?propertyId=${flat.id}&kind=social`).expect(200);
    expect(filtered.body).toHaveLength(2);
    // The agent who looks after neither may still see the villa's brochure? Only for properties they may view.
    await as('agent').del(`/api/marketing/assets/${res.body[0].id}`).expect((r) => expect([403, 404]).toContain(r.status));
    await as('marketing').del(`/api/marketing/assets/${res.body[0].id}`).expect(204);
    const left = await as('marketing').get(`/api/marketing/assets?propertyId=${flat.id}`).expect(200);
    expect(left.body).toHaveLength(0);
  });
});
