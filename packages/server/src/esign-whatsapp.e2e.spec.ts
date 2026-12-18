import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { createHmac } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { seedDefaults } from './database/seed';
import { SettingsService } from './modules/settings/settings.service';
import { Buyer, CalendarEvent, Activity, Integration, Notification, Property, RecordDocument, Role, SignatureRequest, User, WhatsappChatMessage, WhatsappMessage } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { EsignatureService } from './modules/esignature/esignature.service';
import type { ProviderStatus, SendInput, SignatureProvider } from './modules/esignature/providers';
import { WhatsappService } from './modules/whatsapp/whatsapp.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(64, 32)]);
const SIGNED = Buffer.concat([Buffer.from('%PDF-1.4\n% signed\n'), Buffer.alloc(64, 32)]);

/** Stands in for Signaturit or DocuSign. */
class FakeProvider implements SignatureProvider {
  sent: SendInput[] = [];
  cancelled: string[] = [];
  state: ProviderStatus['status'] = 'sent';
  async send(input: SendInput) {
    this.sent.push(input);
    return { externalId: `ext-${this.sent.length}`, signers: input.signers.map((s) => ({ ...s, status: 'pending' as const })) };
  }
  async status(): Promise<ProviderStatus> {
    const s = this.sent[this.sent.length - 1].signers;
    return { status: this.state, signers: s.map((x) => ({ ...x, status: this.state === 'completed' ? 'signed' : this.state === 'declined' ? 'declined' : 'pending' })) };
  }
  async signedFile() {
    return SIGNED;
  }
  async cancel(id: string) {
    this.cancelled.push(id);
  }
}

describe('Phase 7: e-signature and WhatsApp Business', () => {
  let app: INestApplication;
  let db: DataSource;
  const cookie: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const fake = new FakeProvider();

  const signIn = async (key: string, roleKey: string) => {
    const role = await db.getRepository(Role).findOneByOrFail({ key: roleKey });
    const user = await db.getRepository(User).save(db.getRepository(User).create({ email: `${key}@example.com`, firstName: key, lastName: 'Test', roleId: role.id, status: 'active' } as any) as any);
    userId[key] = (user as any).id;
    const session = await app.get(AuthService).createSession(user as any, { ip: '', userAgent: 'test' });
    cookie[key] = `rv_session=${(session as { sessionToken: string }).sessionToken}`;
  };
  const as = (who: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie[who]),
    post: (url: string, body?: object) => http().post(url).set(H).set('Cookie', cookie[who]).send(body),
    put: (url: string, body: object) => http().put(url).set(H).set('Cookie', cookie[who]).send(body),
    upload: (url: string, fields: Record<string, string>, file: Buffer, name: string) => {
      let r = http().post(url).set(H).set('Cookie', cookie[who]);
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      return r.attach('file', file, name);
    },
  });

  let villa: Property;
  let anna: Buyer;
  let ben: Buyer;
  let carla: Buyer;
  let dora: Buyer;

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
    app.get(EsignatureService).providerFactory = () => fake;
    await signIn('admin', 'super_admin');
    await signIn('agent', 'agent');
    await signIn('agent2', 'agent');

    villa = await db.getRepository(Property).save(
      db.getRepository(Property).create({ reference: 'RV0001', operation: 'sale', propertyType: 'villa', municipality: 'Marbella', status: 'available', price: 1_250_000, titleEn: 'Sea view villa', titleEs: 'Villa con vistas', responsibleUserId: userId.agent } as any) as any,
    );
    const buyer = (b: object) => db.getRepository(Buyer).save(db.getRepository(Buyer).create({ stage: 'new', stageChangedAt: new Date(), responsibleUserId: userId.agent, custom: {}, ...b } as any) as any) as Promise<Buyer>;
    const now = new Date();
    anna = await buyer({ firstName: 'Anna', lastName: 'Berg', email: 'anna@example.com', phoneNormalized: '+34600111222', marketingConsent: true, privacyAcceptedAt: now, preferredLanguage: 'en' });
    ben = await buyer({ firstName: 'Ben', lastName: 'Cole', phoneNormalized: '+34600333444', marketingConsent: false, privacyAcceptedAt: now });
    carla = await buyer({ firstName: 'Carla', lastName: 'Diaz', phoneNormalized: '+34600555666', marketingConsent: true, privacyAcceptedAt: now, whatsappOptOutAt: now });
    dora = await buyer({ firstName: 'Dora', lastName: 'Ems', marketingConsent: true, privacyAcceptedAt: now, responsibleUserId: userId.agent2 });
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });

  it('sends a document for signature and saves the signed copy as a new version', async () => {
    const up = await as('agent').upload('/api/documents', { objectKey: 'buyer', recordId: anna.id, category: 'other', title: 'Hoja de visita' }, PDF, 'visita.pdf').expect(201);
    const docId = up.body.id;
    // Closed until the admin switches it on.
    expect((await as('agent').get('/api/integrations/available').expect(200)).body.esignature).toBe(false);
    await as('agent').post(`/api/documents/${docId}/signatures`, { signers: [{ name: 'Anna Berg', email: 'anna@example.com' }] }).expect(400);

    const on = await as('admin').put('/api/integrations/esignature', { enabled: true, config: { provider: 'signaturit', environment: 'sandbox' }, secrets: { apiKey: 'sk_test_abc' } }).expect(200);
    expect(on.body.secretsSet).toEqual(['apiKey']);
    expect((await as('agent').get('/api/integrations/available').expect(200)).body.esignature).toBe(true);

    // Two signers with one email is refused; then a proper send.
    await as('agent').post(`/api/documents/${docId}/signatures`, { signers: [{ name: 'A', email: 'a@example.com' }, { name: 'B', email: 'A@example.com' }] }).expect(400);
    const sent = await as('agent').post(`/api/documents/${docId}/signatures`, { signers: [{ name: 'Anna Berg', email: 'anna@example.com' }], message: 'Gracias' }).expect(201);
    expect(sent.body).toMatchObject({ status: 'sent', documentVersion: 1, signers: [{ email: 'anna@example.com', status: 'pending' }] });
    expect(fake.sent[0].file.mimeType).toBe('application/pdf');
    expect(fake.sent[0].webhookUrl).toMatch(/\/api\/webhooks\/esignature\/signaturit\?key=.{20,}/);
    expect((await as('agent').get(`/api/documents/${docId}`).expect(200)).body.status).toBe('sent_for_signature');
    // Only one open request at a time.
    await as('agent').post(`/api/documents/${docId}/signatures`, { signers: [{ name: 'Anna Berg', email: 'anna@example.com' }] }).expect(409);
    // Another agent cannot see it or send it.
    expect([403, 404]).toContain((await as('agent2').get(`/api/documents/${docId}/signatures`)).status);

    // A webhook with the wrong key is turned away and changes nothing.
    fake.state = 'completed';
    await http().post('/api/webhooks/esignature/signaturit?key=wrong').send({ id: 'ext-1' }).expect(404);
    expect((await db.getRepository(SignatureRequest).findOneByOrFail({ externalId: 'ext-1' })).status).toBe('sent');

    // With the right key, the CRM asks the service itself, then saves the signed copy.
    const key = new URL(fake.sent[0].webhookUrl).searchParams.get('key');
    await http().post(`/api/webhooks/esignature/signaturit?key=${key}`).send({ document: { id: 'other' }, signature: { id: 'ext-1' } }).expect(200);
    const list = await as('agent').get(`/api/documents/${docId}/signatures`).expect(200);
    expect(list.body[0]).toMatchObject({ status: 'completed', signedVersion: 2, signers: [{ status: 'signed' }] });
    const doc = await as('agent').get(`/api/documents/${docId}`).expect(200);
    expect(doc.body).toMatchObject({ status: 'signed', currentVersion: 2, signedBy: 'Anna Berg' });
    expect(doc.body.signedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const file = await as('agent').get(`/api/documents/${docId}/file?version=2`).expect(200);
    expect(Buffer.from(file.body).toString()).toContain('% signed');
  });

  it('cancels an open request and puts the document back to draft', async () => {
    fake.state = 'sent';
    const up = await as('agent').upload('/api/documents', { objectKey: 'buyer', recordId: anna.id, category: 'other', title: 'Reserva' }, PDF, 'reserva.pdf').expect(201);
    const sent = await as('agent').post(`/api/documents/${up.body.id}/signatures`, { signers: [{ name: 'Anna Berg', email: 'anna@example.com' }] }).expect(201);
    const checked = await as('agent').post(`/api/signatures/${sent.body.id}/check`).expect(200);
    expect(checked.body.status).toBe('sent');
    const cancelled = await as('agent').post(`/api/signatures/${sent.body.id}/cancel`).expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    expect(fake.cancelled).toContain(sent.body.externalId ?? 'ext-2');
    expect((await db.getRepository(RecordDocument).findOneByOrFail({ id: up.body.id })).status).toBe('draft');
    // Only PDF and Word files can be signed.
    const img = await as('agent').upload('/api/documents', { objectKey: 'buyer', recordId: anna.id, category: 'other' }, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Buffer.alloc(32)]), 'foto.png');
    if (img.status === 201) await as('agent').post(`/api/documents/${img.body.id}/signatures`, { signers: [{ name: 'Anna Berg', email: 'anna@example.com' }] }).expect(400);
  });

  describe('WhatsApp', () => {
    const calls: { to: string; template: string; params: string[]; text?: string }[] = [];
    let fail = false;

    beforeAll(async () => {
      jest.spyOn(global, 'fetch').mockImplementation(async (url: any, init: any) => {
        // A voice note: WhatsApp first gives its address, then the bytes.
        if (String(url) === 'https://lookaside.fbsbx.com/whatsapp/media-1') return new Response(Buffer.from('OggS voice note'), { status: 200 });
        if (!String(url).startsWith('https://graph.facebook.com/')) throw new Error(`Unexpected call to ${url}`);
        if (!init?.method || init.method === 'GET') return new Response(JSON.stringify({ url: 'https://lookaside.fbsbx.com/whatsapp/media-1', mime_type: 'audio/ogg', file_size: 15 }), { status: 200 });
        const body = JSON.parse(init.body);
        calls.push({ to: body.to, template: body.template?.name ?? '', params: body.template?.components?.[0]?.parameters.map((p: any) => p.text) ?? [], text: body.text?.body });
        if (fail) return new Response(JSON.stringify({ error: { message: 'Template paused' } }), { status: 400 });
        return new Response(JSON.stringify({ messages: [{ id: `wamid.${calls.length}` }] }), { status: 200 });
      });
    });

    it('needs its keys, and shows the callback address with a verify token', async () => {
      const no = await as('admin').put('/api/integrations/whatsapp', { enabled: true, config: { phoneNumberId: '123' } }).expect(400);
      expect(no.body.code).toBe('INTEGRATION_INCOMPLETE');
      const on = await as('admin')
        .put('/api/integrations/whatsapp', {
          enabled: true,
          config: { phoneNumberId: '123456', templateLanguage: 'es', viewingReminderTemplate: 'recordatorio_visita', reminderHours: '24', newListingTemplate: 'nuevo_inmueble' },
          secrets: { accessToken: 'EAAtoken', appSecret: 'app-secret' },
        })
        .expect(200);
      expect(on.body.info.webhookUrl).toMatch(/\/api\/webhooks\/whatsapp$/);
      expect(on.body.info.verifyToken.length).toBeGreaterThan(20);
      expect(JSON.stringify(on.body)).not.toContain('EAAtoken');
      expect((await as('agent').get('/api/integrations/available').expect(200)).body.whatsappAlerts).toBe(true);

      await http().get('/api/webhooks/whatsapp').query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'nope', 'hub.challenge': '42' }).expect(404);
      const ok = await http().get('/api/webhooks/whatsapp').query({ 'hub.mode': 'subscribe', 'hub.verify_token': on.body.info.verifyToken, 'hub.challenge': '42' }).expect(200);
      expect(ok.text).toBe('42');
    });

    it('sends new listing alerts only with consent, and once per buyer and home', async () => {
      const r = await as('agent').post(`/api/properties/${villa.id}/whatsapp-alert`, { buyerIds: [anna.id, ben.id, carla.id, dora.id] }).expect(200);
      const by = Object.fromEntries(r.body.map((x: any) => [x.buyerId, x.result]));
      // Checked together, so a failure shows both what each buyer got and what was sent.
      expect({ by, sent: calls.map((c) => c.to) }).toEqual({ by: { [anna.id]: 'sent', [ben.id]: 'no_consent', [carla.id]: 'opted_out', [dora.id]: 'no_number' }, sent: ['34600111222'] });
      expect(calls[0]).toMatchObject({ to: '34600111222', template: 'nuevo_inmueble' });
      expect(calls[0].params[0]).toBe('Anna');
      expect(calls[0].params[1]).toBe('Sea view villa');
      expect(calls[0].params[2]).toContain('1.250.000');
      const again = await as('agent').post(`/api/properties/${villa.id}/whatsapp-alert`, { buyerIds: [anna.id] }).expect(200);
      expect(again.body[0].result).toBe('already_sent');
      expect(calls).toHaveLength(1);
      const activity = await db.getRepository(Activity).findOneBy({ recordId: anna.id, type: 'whatsapp' } as any);
      expect(activity).toBeTruthy();
    });

    it('reminds buyers of a viewing once, and records a refusal', async () => {
      const start = new Date(Date.now() + 3 * 3600_000);
      const ev = await db.getRepository(CalendarEvent).save(
        db.getRepository(CalendarEvent).create({ type: 'viewing', title: 'Visita', startAt: start, endAt: new Date(start.getTime() + 3600_000), userId: userId.agent, propertyId: villa.id, buyerIds: [anna.id, ben.id, carla.id], location: 'Calle Mar 1' } as any) as any,
      );
      const far = new Date(Date.now() + 5 * 86400_000);
      await db.getRepository(CalendarEvent).save(db.getRepository(CalendarEvent).create({ type: 'viewing', title: 'Later', startAt: far, endAt: far, userId: userId.agent, buyerIds: [anna.id] } as any) as any);
      const before = calls.length;
      const svc = app.get(WhatsappService);
      // Anna (privacy accepted) and Ben (service message, no marketing needed) get it; Carla opted out.
      expect(await svc.sendViewingReminders()).toBe(2);
      expect(calls.slice(before).map((c) => c.template)).toEqual(['recordatorio_visita', 'recordatorio_visita']);
      expect(calls[before].params[2]).toBe('Calle Mar 1');
      expect(await svc.sendViewingReminders()).toBe(0);
      expect(await db.getRepository(WhatsappMessage).countBy({ relatedId: (ev as any).id })).toBe(2);

      // A refused send is recorded and not retried by itself.
      fail = true;
      await db.getRepository(Buyer).update({ id: ben.id }, { marketingConsent: true } as any);
      const r = await as('agent').post(`/api/properties/${villa.id}/whatsapp-alert`, { buyerIds: [ben.id] }).expect(200);
      expect(r.body[0].result).toBe('failed');
      expect((await db.getRepository(WhatsappMessage).findOneByOrFail({ recordId: ben.id, purpose: 'new_listing' })).error).toContain('Template paused');
      expect((await db.getRepository(Integration).findOneByOrFail({ key: 'whatsapp' })).lastError).toContain('Template paused');
      fail = false;
    });

    it('accepts only signed callbacks, tracks delivery and honours STOP', async () => {
      const sign = (raw: string, secret = 'app-secret') => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
      const status = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.1', status: 'read' }] } }] }] });
      await http().post('/api/webhooks/whatsapp').set('Content-Type', 'application/json').set('x-hub-signature-256', sign(status, 'wrong')).send(status).expect(401);
      await http().post('/api/webhooks/whatsapp').set('Content-Type', 'application/json').set('x-hub-signature-256', sign(status)).send(status).expect(200);
      expect((await db.getRepository(WhatsappMessage).findOneByOrFail({ externalId: 'wamid.1' })).status).toBe('read');

      const stop = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: '34600111222', type: 'text', text: { body: 'STOP' } }] } }] }] });
      await http().post('/api/webhooks/whatsapp').set('Content-Type', 'application/json').set('x-hub-signature-256', sign(stop)).send(stop).expect(200);
      expect((await db.getRepository(Buyer).findOneByOrFail({ id: anna.id })).whatsappOptOutAt).toBeTruthy();
      const later = await as('agent').post(`/api/properties/${villa.id}/whatsapp-alert`, { buyerIds: [anna.id] }).expect(200);
      expect(later.body[0].result).toBe('opted_out');
    });

    const sign = (raw: string, secret = 'app-secret') => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
    const hook = (value: object) => {
      const raw = JSON.stringify({ entry: [{ changes: [{ value }] }] });
      return http().post('/api/webhooks/whatsapp').set('Content-Type', 'application/json').set('x-hub-signature-256', sign(raw)).send(raw).expect(200);
    };
    const nowSec = () => String(Math.floor(Date.now() / 1000));

    it('keeps every message in an inbox the client’s agent reads, with voice notes, and tells the agent once', async () => {
      await hook({ contacts: [{ wa_id: '34600333444', profile: { name: 'Ben C.' } }], messages: [{ id: 'wamid.in.1', from: '34600333444', timestamp: nowSec(), type: 'text', text: { body: 'Hola, ¿sigue disponible la villa?' } }] });
      await hook({ messages: [{ id: 'wamid.in.2', from: '34600333444', timestamp: nowSec(), type: 'audio', audio: { id: 'media-1', mime_type: 'audio/ogg; codecs=opus' } }] });
      // WhatsApp may send the same message again.
      await hook({ messages: [{ id: 'wamid.in.1', from: '34600333444', timestamp: nowSec(), type: 'text', text: { body: 'Hola, ¿sigue disponible la villa?' } }] });

      const list = await as('agent').get('/api/whatsapp/conversations').expect(200);
      const ben1 = list.body.find((c: any) => c.number === '34600333444');
      expect(ben1).toMatchObject({ profileName: 'Ben C.', unread: 2, contact: { objectKey: 'buyer', id: ben.id, name: 'Ben Cole' } });
      expect(ben1.replyUntil).toBeTruthy();
      expect((await as('agent').get('/api/whatsapp/unread').expect(200)).body.count).toBeGreaterThanOrEqual(1);
      // A colleague does not read another agent's client conversations.
      const other = await as('agent2').get('/api/whatsapp/conversations').expect(200);
      expect(other.body.find((c: any) => c.number === '34600333444')).toBeUndefined();
      await as('agent2').get('/api/whatsapp/conversations/34600333444').expect(404);

      const notes = await db.getRepository(Notification).find({ where: { userId: userId.agent, type: 'whatsapp_message', recordId: ben.id } });
      expect(notes).toHaveLength(1);

      const thread = await as('agent').get('/api/whatsapp/conversations/34600333444').expect(200);
      const inbound = thread.body.messages.filter((m: any) => m.direction === 'in');
      expect(inbound.map((m: any) => m.kind)).toEqual(['text', 'audio']);
      expect(thread.body.conversation.unread).toBe(0);
      const voice = inbound[1];
      expect(voice.hasFile).toBe(true);
      const file = await as('agent').get(`/api/whatsapp/messages/${voice.id}/file`).expect(200);
      expect(file.headers['content-type']).toContain('audio/ogg');
      await as('agent2').get(`/api/whatsapp/messages/${voice.id}/file`).expect(404);
      // Kept files are never at the public photo address.
      const row = await db.getRepository(WhatsappChatMessage).findOneByOrFail({ id: voice.id });
      await as('agent').get(`/api/media/${row.mediaFileId}`).expect(404);
      expect((await as('agent').get('/api/whatsapp/conversations').expect(200)).body.find((c: any) => c.number === '34600333444').unread).toBe(0);
    });

    it('answers from the CRM within 24 hours, and only with the follow-up template after that', async () => {
      const sent = await as('agent').post('/api/whatsapp/conversations/34600333444/reply', { text: 'Sí, ¿quiere verla el sábado?' }).expect(201);
      expect(sent.body).toMatchObject({ direction: 'out', kind: 'text', status: 'sent' });
      expect(calls.at(-1)).toMatchObject({ to: '34600333444', text: 'Sí, ¿quiere verla el sábado?' });
      await as('agent2').post('/api/whatsapp/conversations/34600333444/reply', { text: 'Hola' }).expect(404);
      const onTimeline = await db.getRepository(Activity).find({ where: { recordId: ben.id, type: 'whatsapp' } as any });
      expect(onTimeline.some((a: any) => a.body.includes('Sí, ¿quiere verla el sábado?'))).toBe(true);

      // Delivery updates reach the conversation too.
      const wamid = (await db.getRepository(WhatsappChatMessage).findOneByOrFail({ id: sent.body.id })).externalId;
      await hook({ statuses: [{ id: wamid, status: 'delivered' }] });
      expect((await db.getRepository(WhatsappChatMessage).findOneByOrFail({ id: sent.body.id })).status).toBe('delivered');

      // Two days of silence: no free text any more.
      await db.getRepository(WhatsappChatMessage).update({ number: '34600333444', direction: 'in' }, { at: new Date(Date.now() - 2 * 86400_000) });
      const closed = await as('agent').post('/api/whatsapp/conversations/34600333444/reply', { text: '¿Sigue interesado?' }).expect(400);
      expect(closed.body.code).toBe('WHATSAPP_WINDOW_CLOSED');
      const thread = await as('agent').get('/api/whatsapp/conversations/34600333444').expect(200);
      expect(thread.body.conversation.replyUntil).toBeNull();
      expect(thread.body.canFollowUp).toBe(false);
      await as('agent').post('/api/whatsapp/conversations/34600333444/follow-up').expect(400);

      await as('admin')
        .put('/api/integrations/whatsapp', {
          enabled: true,
          config: { phoneNumberId: '123456', templateLanguage: 'es', viewingReminderTemplate: 'recordatorio_visita', reminderHours: '24', newListingTemplate: 'nuevo_inmueble', followUpTemplate: 'seguimiento' },
        })
        .expect(200);
      await as('agent').post('/api/whatsapp/conversations/34600333444/follow-up').expect(201);
      expect(calls.at(-1)).toMatchObject({ to: '34600333444', template: 'seguimiento', params: ['Ben'] });
    });

    it('makes a new lead of a number nobody has, and keeps its photos', async () => {
      await hook({
        contacts: [{ wa_id: '34699000111', profile: { name: 'Lucía Gómez' } }],
        messages: [{ id: 'wamid.in.9', from: '34699000111', timestamp: nowSec(), type: 'image', image: { id: 'media-1', mime_type: 'image/jpeg', caption: 'Esta casa, ¿la tenéis?' } }],
      });
      const lead = await db.getRepository(Buyer).findOneByOrFail({ phoneNormalized: '+34699000111' });
      expect(lead).toMatchObject({ firstName: 'Lucía', lastName: 'Gómez', leadSource: 'whatsapp' });
      const admin = await as('admin').get('/api/whatsapp/conversations').expect(200);
      expect(admin.body.find((c: any) => c.number === '34699000111')).toMatchObject({ contact: { id: lead.id }, lastMessage: { kind: 'image', body: 'Esta casa, ¿la tenéis?' } });
      if (lead.responsibleUserId) {
        const n = await db.getRepository(Notification).count({ where: { userId: lead.responsibleUserId, type: 'new_lead' } });
        expect(n).toBeGreaterThanOrEqual(1);
      }
    });
  });
});
