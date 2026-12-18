/**
 * Fills a demo CRM with made-up people and takes screenshots of the main screens.
 * Properties come from the public website, read only. Every buyer, owner, task and appointment is invented.
 *
 *   node scripts/ui-screenshots.mjs <sessions.json> <output folder> [--data-only]
 *
 * API_URL (default http://localhost:3001/api) is where the data goes; APP_URL (default http://localhost:5173)
 * is the front end that is photographed. Needs the "playwright" package unless --data-only is given.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

const [sessionsFile, outDir] = process.argv.slice(2);
const dataOnly = process.argv.includes('--data-only');
if (!sessionsFile || !outDir) throw new Error('Usage: ui-screenshots.mjs <sessions.json> <output folder> [--data-only]');
const API = process.env.API_URL ?? 'http://localhost:3001/api';
const APP = process.env.APP_URL ?? 'http://localhost:5173';
const { users } = JSON.parse(fs.readFileSync(sessionsFile, 'utf8'));

async function call(who, method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: { Cookie: users[who].cookie, 'X-Requested-With': 'realvilla-crm', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const tryCall = async (...args) => {
  try {
    return await call(...args);
  } catch (e) {
    console.warn(`  skipped: ${e.message}`);
    return null;
  }
};

const day = (offset, hour = 10, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, minute, 0, 0);
  return d;
};
const ymd = (d) => d.toISOString().slice(0, 10);

async function fillDemo() {
  console.log('Importing the website listings (read only)…');
  const imported = await tryCall('admin', 'POST', '/website/import');
  if (imported) console.log(`  ${JSON.stringify(imported).slice(0, 200)}`);
  const props = (await call('admin', 'GET', '/properties?pageSize=100')).items;
  console.log(`  ${props.length} properties`);
  const available = props.filter((p) => p.status === 'available');
  // Give the agent a few listings, so their view has something of their own.
  for (const p of available.slice(0, 3)) await tryCall('admin', 'POST', `/properties/${p.id}/reassign`, { userId: users.agent.id });

  console.log('Adding made-up buyers and owners…');
  const buyers = [
    ['agent', { firstName: 'Ana', lastName: 'Martín', phone: '+34 600 111 201', email: 'ana.martin@example.com', stage: 'actively_searching', leadSource: 'website_enquiry', buyerType: 'first_home', needsFinancing: true, maxBudget: 420000, preferredLanguage: 'es' }],
    ['agent', { firstName: 'James', lastName: 'Whitfield', phone: '+44 7700 900111', email: 'james.w@example.com', stage: 'qualified', leadSource: 'portal', buyerType: 'second_home', maxBudget: 650000, preferredLanguage: 'en' }],
    ['agent', { firstName: 'Sofía', lastName: 'Hernández', phone: '+34 600 111 203', email: 'sofia.h@example.com', stage: 'pending_qualification', leadSource: 'website_contact', maxBudget: 250000, preferredLanguage: 'es' }],
    ['agent2', { firstName: 'Bruno', lastName: 'Keller', phone: '+49 151 0000 1111', email: 'b.keller@example.com', stage: 'negotiating', leadSource: 'referral', buyerType: 'investor', needsFinancing: false, maxBudget: 900000, preferredLanguage: 'en' }],
    ['agent2', { firstName: 'Elena', lastName: 'Castro', phone: '+34 600 111 205', email: 'elena.c@example.com', stage: 'new_lead', leadSource: 'whatsapp', maxBudget: 180000, preferredLanguage: 'es' }],
    ['manager', { firstName: 'Diego', lastName: 'Morales', phone: '+34 600 111 206', email: 'diego.m@example.com', stage: 'financially_assessed', leadSource: 'walk_in', buyerType: 'relocation', needsFinancing: true, maxBudget: 350000, preferredLanguage: 'es' }],
  ];
  const buyerIds = {};
  for (const [who, values] of buyers) {
    const b = await tryCall(who, 'POST', '/contacts/buyers', { values, allowDuplicate: true });
    if (b) buyerIds[values.firstName] = b.id;
  }
  // Listings Ana's agent found on other portals, two of them grouped to send together.
  if (buyerIds.Ana) {
    const links = [];
    for (const l of [
      { url: 'https://www.idealista.com/inmueble/100200300/', title: 'Piso de 3 dormitorios en Adeje', price: 395000, location: 'Adeje' },
      { url: 'https://www.fotocasa.es/es/comprar/vivienda/arona/400500/d', title: 'Dúplex con terraza', price: 410000, location: 'Arona', status: 'interested' },
      { url: 'https://www.habitaclia.com/comprar-piso-los_cristianos-i700800.htm', title: 'Piso cerca de la playa', price: 365000, location: 'Los Cristianos' },
    ]) {
      const row = await tryCall('agent', 'POST', `/contacts/buyers/${buyerIds.Ana}/portal-links`, l);
      if (row) links.push(row.id);
    }
    if (links.length > 1) await tryCall('agent', 'POST', `/contacts/buyers/${buyerIds.Ana}/collections`, { name: 'Opciones en el sur, dic', linkIds: links.slice(0, 2) });
  }
  // Two buyers agreed to see the agency's mortgage advisor, so the advisor's home has something in it.
  if (users.advisor) {
    for (const [who, name, status] of [['agent', 'Ana', 'in_study'], ['agent2', 'Bruno', 'pre_approved']]) {
      if (!buyerIds[name]) continue;
      await tryCall(who, 'PATCH', `/contacts/buyers/${buyerIds[name]}`, { advisorConsent: true, mortgageStatus: status });
      await tryCall(who, 'PUT', `/contacts/buyers/${buyerIds[name]}/advisor`, { userId: users.advisor.id });
    }
  }
  const owners = [
    ['agent', { firstName: 'Carmen', lastName: 'Delgado', phone: '+34 600 222 301', email: 'carmen.d@example.com', stage: 'valuation_scheduled', leadSource: 'website_valuation', valuationAddress: 'Calle La Hoya 12, Adeje' }],
    ['agent', { firstName: 'Peter', lastName: 'Lindqvist', phone: '+46 70 000 0000', email: 'peter.l@example.com', stage: 'on_market', leadSource: 'referral', valuationAddress: 'Avenida de Suecia 5, Arona', agreementType: 'exclusive', feeType: 'percentage', feeValue: 5, agreementStart: ymd(day(-30)) }],
    ['manager', { firstName: 'Rosa', lastName: 'Expósito', phone: '+34 600 222 303', email: 'rosa.e@example.com', stage: 'proposal_sent', leadSource: 'phone', valuationAddress: 'Calle San Telmo 3, Puerto de la Cruz' }],
  ];
  const ownerIds = {};
  for (const [who, values] of owners) {
    const o = await tryCall(who, 'POST', '/contacts/owners', { values, allowDuplicate: true });
    if (o) ownerIds[values.firstName] = o.id;
  }
  if (ownerIds.Peter && available[0]) await tryCall('agent', 'POST', `/contacts/owners/${ownerIds.Peter}/properties`, { propertyId: available[0].id, role: 'owner', sharePercent: 100 });
  if (buyerIds.Ana) await tryCall('agent', 'POST', `/contacts/buyers/${buyerIds.Ana}/timeline`, { type: 'call', body: 'Wants 3 bedrooms near the coast, can visit on weekday mornings.' });

  console.log('Adding tasks and appointments…');
  const tasks = [
    ['agent', { title: 'Call Ana about the viewing', dueAt: ymd(day(0)), dueAllDay: true, priority: 'high', objectKey: 'buyer', recordId: buyerIds.Ana }],
    ['agent', { title: 'Send James the floor plans', dueAt: ymd(day(-2)), dueAllDay: true, objectKey: 'buyer', recordId: buyerIds.James }],
    ['agent', { title: 'Ask Carmen for the energy certificate', dueAt: ymd(day(2)), dueAllDay: true, objectKey: 'owner', recordId: ownerIds.Carmen }],
    ['agent', { title: 'Weekly portal check', dueAt: ymd(day(1)), dueAllDay: true, recurrence: 'weekly' }],
    ['manager', { title: 'Review this week\'s new listings', dueAt: ymd(day(0)), dueAllDay: true, assigneeId: users.manager.id }],
    ['manager', { title: 'Prepare the offer paperwork for Bruno', dueAt: day(0, 17).toISOString(), dueAllDay: false, assigneeId: users.agent2.id, objectKey: 'buyer', recordId: buyerIds.Bruno }],
  ];
  for (const [who, t] of tasks) if (!('recordId' in t) || t.recordId) await tryCall(who, 'POST', '/tasks', t);

  const events = [
    ['agent', { type: 'viewing', startAt: day(1, 10), endAt: day(1, 11), propertyId: available[0]?.id, buyerIds: [buyerIds.Ana].filter(Boolean) }],
    ['agent', { type: 'viewing', startAt: day(2, 12), endAt: day(2, 13), propertyId: available[1]?.id, buyerIds: [buyerIds.James].filter(Boolean) }],
    ['agent', { type: 'viewing', startAt: day(-1, 16), endAt: day(-1, 17), propertyId: available[2]?.id, buyerIds: [buyerIds.Sofía].filter(Boolean) }],
    ['agent', { type: 'valuation', startAt: day(0, 12), endAt: day(0, 13), ownerId: ownerIds.Carmen, location: 'Adeje' }],
    ['agent2', { type: 'buyer_meeting', title: 'Offer meeting with Bruno', startAt: day(0, 18), endAt: day(0, 19), buyerIds: [buyerIds.Bruno].filter(Boolean) }],
    ['manager', { type: 'other', title: 'Team meeting', startAt: day(3, 9), endAt: day(3, 10), attendeeUserIds: [users.agent.id, users.agent2.id] }],
  ];
  for (const [who, e] of events) {
    await tryCall(who, 'POST', '/calendar/events', { ...e, startAt: e.startAt.toISOString(), endAt: e.endAt.toISOString(), force: true });
  }
  console.log('Adding made-up deals…');
  const dealIds = {};
  const newDeal = async (who, name, property, offerAmount, extra = {}) => {
    if (!buyerIds[name] || !property) return null;
    const d = await tryCall(who, 'POST', '/deals', { buyerId: buyerIds[name], propertyId: property.id, offerAmount, ...extra });
    if (d) dealIds[name] = d.id;
    return d;
  };
  // The website has only a few listings for sale, so the later deals use reserved or sold ones too.
  const pool = [...available, ...props.filter((p) => p.status !== 'available')];
  const price = (p, share) => Math.round(((Number(p?.price) || 400000) * share) / 1000) * 1000;
  // Ana: a fresh offer that runs out in three days.
  await newDeal('agent', 'Ana', pool[0], price(pool[0], 0.92), { offerExpiresAt: day(3, 20).toISOString(), conditions: 'Subject to a mortgage of 60%.' });
  // James: a counter-offer, accepted, then reserved.
  const james = await newDeal('agent', 'James', pool[1], price(pool[1], 0.9));
  if (james) {
    const counter = await tryCall('agent', 'POST', `/deals/${james.id}/offers`, { party: 'seller', amount: price(pool[1], 0.95) });
    const open = counter?.offers?.find((o) => o.status === 'open');
    if (open) await tryCall('agent', 'POST', `/deals/${james.id}/offers/${open.id}/answer`, { answer: 'accepted' });
    await tryCall('agent', 'PATCH', `/deals/${james.id}`, { stage: 'reservation', reservationDeposit: 6000, reservationDate: ymd(day(-2)) });
    await tryCall('manager', 'PATCH', `/deals/${james.id}`, { sellerFeeType: 'percentage', sellerFeeValue: 4 });
  }
  // Bruno: arras signed, notary booked.
  const bruno = await newDeal('manager', 'Bruno', pool[2], price(pool[2], 0.97), { responsibleUserId: users.agent2.id });
  if (bruno) {
    await tryCall('manager', 'PATCH', `/deals/${bruno.id}`, { stage: 'accepted', agreedPrice: price(pool[2], 0.97), sellerFeeType: 'percentage', sellerFeeValue: 5 });
    await tryCall('manager', 'PATCH', `/deals/${bruno.id}`, {
      stage: 'arras_signed', arrasDeposit: price(pool[2], 0.097), arrasType: 'penitenciales', arrasSignedAt: ymd(day(-10)),
      completionDeadline: ymd(day(50)), notaryAt: day(21, 11).toISOString(), notaryName: 'Notaría Adeje',
    });
  }
  // Diego: completed last week.
  const diego = await newDeal('manager', 'Diego', pool[3], price(pool[3], 0.95));
  if (diego) {
    await tryCall('manager', 'PATCH', `/deals/${diego.id}`, { stage: 'accepted', agreedPrice: price(pool[3], 0.95), sellerFeeType: 'fixed', sellerFeeValue: 12000, buyerFeeType: 'percentage', buyerFeeValue: 1 });
    await tryCall('manager', 'PATCH', `/deals/${diego.id}`, { stage: 'completed', deedDate: ymd(day(-6)), finalPrice: price(pool[3], 0.95) });
  }
  // Elena: fell through.
  const elena = await newDeal('manager', 'Elena', pool[4], price(pool[4], 0.85), { responsibleUserId: users.agent2.id });
  if (elena) await tryCall('manager', 'PATCH', `/deals/${elena.id}`, { stage: 'fallen_through', stageReason: 'buyer_withdrew', stageNote: 'Bought elsewhere.' });
  console.log(`  ${Object.keys(dealIds).length} deals`);
  // A team comment on Ana that mentions her agent.
  const agentInfo = ((await tryCall('manager', 'GET', '/users/directory')) ?? []).find((u) => u.id === users.agent.id);
  if (buyerIds.Ana && agentInfo) {
    await tryCall('manager', 'POST', `/comments/buyer/${buyerIds.Ana}`, {
      body: `@${agentInfo.firstName} ${agentInfo.lastName} she asked about mortgages, can you put her in touch with Pablo?`,
      mentions: [users.agent.id],
    });
  }

  // Phase 7: portal feeds switched on, with two listings chosen for portals. Nothing is sent anywhere:
  // a portal only reads the feed address once the agency gives it to them.
  await tryCall('admin', 'PUT', '/integrations/portal_feeds', { enabled: true, config: { portals: ['idealista', 'fotocasa', 'kyero'] } });
  for (const p of available.slice(0, 2)) await tryCall('agent', 'PUT', `/properties/${p.id}/portals`, { portals: ['idealista', 'kyero'] });
  // E-signature and WhatsApp switched on with values that only work in this screenshot run, only to show their buttons. Nothing is sent: the
  // screenshots stop before Send, and the viewing reminder template is left empty so no reminder runs.
  await tryCall('admin', 'PUT', '/integrations/esignature', {
    enabled: true,
    config: { provider: 'docusign', environment: 'sandbox', integrationKey: 'ci-screenshots-only', userId: 'ci-screenshots-only', accountId: 'ci-screenshots-only' },
    secrets: { privateKey: 'ci-screenshots-only' },
  });
  // One made-up PDF on a buyer, so a document can be sent for signature in the screenshots.
  if (buyerIds.Ana) {
    const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
    const form = new FormData();
    for (const [k, v] of Object.entries({ objectKey: 'buyer', recordId: buyerIds.Ana, category: 'other', title: 'Hoja de visita (ejemplo)' })) form.append(k, v);
    form.append('file', new Blob([pdf], { type: 'application/pdf' }), 'hoja-de-visita.pdf');
    const res = await fetch(API + '/documents', { method: 'POST', headers: { Cookie: users.admin.cookie, 'X-Requested-With': 'realvilla-crm' }, body: form });
    if (!res.ok) console.warn(`  skipped: document upload ${res.status}`);
  }
  await tryCall('admin', 'PUT', '/integrations/whatsapp', {
    enabled: true,
    config: { phoneNumberId: 'ci-screenshots-only', templateLanguage: 'es', newListingTemplate: 'nuevo_inmueble', followUpTemplate: 'seguimiento' },
    secrets: { accessToken: 'ci-screenshots-only', appSecret: 'ci-screenshots-only' },
  });
  // A few made-up WhatsApp messages, signed like Meta signs them, so the inbox has conversations to show.
  {
    const { createHmac } = await import('node:crypto');
    const now = Math.floor(Date.now() / 1000);
    const msg = (from, name, id, ago, text) => ({
      contacts: [{ wa_id: from, profile: { name } }],
      messages: [{ from, id, timestamp: String(now - ago), type: 'text', text: { body: text } }],
    });
    const chats = [
      msg('34600111201', 'Ana', 'wamid.demo-1', 5400, 'Hola, he visto el ático de Los Cristianos. ¿Sigue disponible?'),
      msg('34600111201', 'Ana', 'wamid.demo-2', 5300, '¿Se podría ver este sábado por la mañana?'),
      msg('34600111203', 'Sofía', 'wamid.demo-3', 90000, 'Gracias por las opciones, las miro con calma.'),
      msg('34611222333', 'Lucía Gómez', 'wamid.demo-4', 600, 'Buenas, busco un piso de 2 habitaciones en Adeje para alquilar.'),
    ];
    for (const value of chats) {
      const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', ...value } }] }] });
      const sig = `sha256=${createHmac('sha256', 'ci-screenshots-only').update(raw).digest('hex')}`;
      const res = await fetch(API + '/webhooks/whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig }, body: raw });
      if (!res.ok) console.warn(`  skipped: WhatsApp message ${res.status}`);
    }
  }
  // Both calendars switched on with values that only work in this screenshot run, only to show the profile card. Nobody connects in the demo.
  await tryCall('admin', 'PUT', '/integrations/google_calendar', { enabled: true, config: { clientId: 'ci-screenshots-only' }, secrets: { clientSecret: 'ci-screenshots-only' } });
  await tryCall('admin', 'PUT', '/integrations/outlook_calendar', { enabled: true, config: { clientId: 'ci-screenshots-only' }, secrets: { clientSecret: 'ci-screenshots-only' } });
  // Instagram and Facebook switched on with values that only work in this screenshot run, only to show the Publish button. The screenshot
  // stops before Publish, so nothing is sent to Meta.
  await tryCall('admin', 'PUT', '/integrations/meta', { enabled: true, config: { pageId: 'ci-screenshots-only', instagramAccountId: 'ci-screenshots-only' }, secrets: { pageAccessToken: 'ci-screenshots-only' } });

  return { props, available, buyerIds, ownerIds, dealIds };
}

/** The JPEG pictures inside a PDF made by jsPDF, one per page. */
function pdfPageImages(buf) {
  const text = buf.toString('latin1');
  const out = [];
  const re = /\/Filter\s*(\[[^\]]*\]|\/\w+)[^]*?stream\r?\n/g;
  let m;
  while ((m = re.exec(text))) {
    const start = m.index + m[0].length;
    const end = text.indexOf('endstream', start);
    if (end < 0) break;
    if (!/DCTDecode/.test(m[1])) continue;
    let data = buf.subarray(start, end);
    if (/FlateDecode/.test(m[1])) data = zlib.inflateSync(data);
    out.push(Buffer.from(data));
  }
  return out;
}

async function shoot(data) {
  const { chromium, webkit } = await import('playwright');
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  // Safari's engine, for checks that behave differently there. Only when it is installed.
  let safari = null;
  const safariBrowser = async () => (safari ??= await webkit.launch().catch((e) => (console.warn(`  no WebKit: ${e.message}`), false)));
  const host = new URL(APP).hostname;
  const shots = [];
  const run = async (who, name, url, { full = false, action, before, mobile = false, theme = 'light', engine = 'chromium' } = {}) => {
    const b = engine === 'webkit' ? await safariBrowser() : browser;
    if (!b) return;
    const context = await b.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      deviceScaleFactor: mobile ? 2 : 1,
      isMobile: mobile,
      hasTouch: mobile,
      locale: 'es-ES',
      timezoneId: 'Europe/Madrid',
    });
    if (who) {
      const [cname, value] = users[who].cookie.split('=');
      await context.addCookies([{ name: cname, value, domain: host, path: '/' }]);
    }
    await context.addInitScript((t) => {
      localStorage.setItem('rv_locale', 'es');
      localStorage.setItem('rv-theme', t);
    }, theme);
    const page = await context.newPage();
    try {
      if (before) await before(page);
      await page.goto(APP + url, { waitUntil: 'networkidle', timeout: 30_000 });
      if (action) await action(page);
      await page.waitForTimeout(700);
      const file = path.join(outDir, `${String(shots.length + 1).padStart(2, '0')}-${name}.png`);
      await page.screenshot({ path: file, fullPage: full });
      shots.push({ file: path.basename(file), who, url });
      console.log(`  ${path.basename(file)}`);
    } catch (e) {
      console.warn(`  could not photograph ${url}: ${e.message}`);
    }
    await context.close();
  };
  const firstProperty = data.available[0] ?? data.props[0];
  await run(null, 'login', '/login');
  await run('agent', 'home-agent', '/');
  // The app shell: profile menu, notifications, folded sidebar, dark mode and the phone layout.
  await run('agent', 'profile-menu', '/', { action: async (page) => page.locator('[data-sidebar="footer"] [data-sidebar="menu-button"]').first().click() });
  await run('agent', 'notifications', '/', { action: async (page) => page.getByRole('button', { name: /Notificaciones/ }).last().click() });
  await run('admin', 'sidebar-folded', '/buyers', { action: async (page) => page.keyboard.press('Control+b') });
  await run('manager', 'home-dark', '/', { theme: 'dark' });
  await run('admin', 'buyers-dark', '/buyers', { theme: 'dark' });
  await run('agent', 'mobile-home', '/', { mobile: true, full: true });
  await run('agent', 'mobile-menu', '/', { mobile: true, action: async (page) => page.locator('[data-sidebar="trigger"]').first().click() });
  await run('admin', 'mobile-buyers', '/buyers', { mobile: true, full: true });
  await run('admin', 'properties', '/properties');
  if (firstProperty) await run('admin', 'property-detail', `/properties/${firstProperty.id}`, { full: true });
  await run('admin', 'buyers-list', '/buyers');
  await run('admin', 'buyers-board', '/buyers?view=board');
  if (data.buyerIds.Ana) await run('agent', 'buyer-detail', `/buyers/${data.buyerIds.Ana}`, { full: true });
  await run('admin', 'owners', '/owners');
  await run('admin', 'website-leads', '/leads');
  await run('admin', 'settings-users', '/settings/users');
  await run('admin', 'settings-roles', '/settings/roles', { full: true });
  await run('admin', 'settings-pipelines', '/settings/pipelines', { full: true });
  await run('admin', 'settings-website', '/settings/website', { full: true });
  // The form for a new attribute. This run has no Sanity token, so the browser is told the CRM may write and is
  // given the website's groups; nothing is sent, the form is only opened.
  await run('admin', 'settings-website-new-attribute', '/settings/website', {
    before: async (page) => {
      await page.route('**/api/website/status', async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, json: { ...(await res.json()), canWrite: true } });
      });
      await page.route('**/api/website/attribute-categories', (route) =>
        route.fulfill({ json: [{ id: 'c1', labelEn: 'Details', labelEs: 'Detalles' }, { id: 'c2', labelEn: 'Features', labelEs: 'Características' }] }),
      );
    },
    action: async (page) => {
      await page.getByRole('button', { name: 'Nuevo atributo' }).click();
      await page.getByLabel('Nombre en inglés').fill('Orientation');
      await page.getByLabel('Nombre en español').fill('Orientación');
      await page.getByRole('combobox').first().click();
      await page.getByRole('option', { name: /Opción de una lista/ }).click();
      await page.getByPlaceholder('En inglés').first().fill('South');
      await page.getByPlaceholder('En español').first().fill('Sur');
      await page.getByRole('button', { name: 'Añadir opción' }).click();
      await page.getByPlaceholder('En inglés').nth(1).fill('South-west');
      await page.getByPlaceholder('En español').nth(1).fill('Suroeste');
    },
  });
  await run('admin', 'settings-agency', '/settings/agency', { full: true });
  await run('agent', 'buyers-as-agent', '/buyers');
  // Phase 3: calendar, tasks, matching and automations.
  // Screens use real tabs now; older segmented buttons are still tried as a fallback.
  const tab = (label) => async (page) => {
    const asTab = page.getByRole('tab', { name: label, exact: true });
    if (await asTab.count()) return asTab.first().click();
    return page.getByRole('button', { name: label, exact: true }).first().click();
  };
  // Opens the page's "…" menu and picks one entry.
  const menu = (item) => async (page) => {
    await page.getByRole('button', { name: 'Más', exact: true }).first().click();
    await page.getByRole('menuitem', { name: item }).first().click();
  };
  await run('agent', 'calendar-week', '/calendar');
  await run('agent', 'calendar-month', '/calendar', { action: tab('Mes') });
  await run('manager', 'calendar-team', '/calendar', {
    action: async (page) => {
      for (const n of ['Carlos Pérez', 'Lucía Gómez']) await page.getByRole('button', { name: n }).first().click();
    },
  });
  await run('agent', 'appointment-detail', '/calendar', { action: async (page) => page.locator('.cal-event').first().click() });
  await run('agent', 'tasks', '/tasks?view=open');
  await run('manager', 'tasks-team', '/tasks?view=open&assignee=all');
  if (data.buyerIds.Ana) {
    await run('agent', 'buyer-matches', `/buyers/${data.buyerIds.Ana}?tab=matches`);
    await run('agent', 'buyer-portal-links', `/buyers/${data.buyerIds.Ana}?tab=search`, { full: true });
    await run('agent', 'buyer-tasks-appointments', `/buyers/${data.buyerIds.Ana}?tab=activity`, { full: true });
  }
  if (firstProperty) {
    await run('admin', 'property-buyers', `/properties/${firstProperty.id}?tab=interest`, { full: true });
    await run('admin', 'property-listing', `/properties/${firstProperty.id}?tab=listing`, { full: true });
    await run('agent', 'mobile-property', `/properties/${firstProperty.id}`, { mobile: true, full: true });
  }
  await run('admin', 'settings-automations', '/settings/automations', { full: true });
  // Phase 4: deals, documents, commissions.
  await run('manager', 'deals-list', '/deals');
  await run('manager', 'deals-board', '/deals?view=board');
  if (data.dealIds.James) await run('agent', 'deal-detail', `/deals/${data.dealIds.James}`, { full: true });
  await run('manager', 'commissions', '/deals?view=commissions');
  await run('admin', 'documents', '/documents');
  await run('admin', 'settings-commissions', '/settings/commissions', { full: true });
  // Phase 5: marketing studio. The pictures are drawn in the browser, so the library is filled here by saving
  // from the studio itself: one post by the manager (ready at once) and one by an agent while approval is on.
  if (firstProperty) {
    // The studio opens from the property's "…" menu.
    const marketingTab = (_button, save) => async (page) => {
      await menu('Crear publicación social')(page);
      await page.locator('.studio-page').first().waitFor({ timeout: 15_000 });
      await page.waitForTimeout(1500);
      if (save) {
        await page.getByRole('button', { name: 'Guardar en la biblioteca' }).click();
        await page.locator('[data-sonner-toast]').first().waitFor({ timeout: 30_000 });
      }
    };
    const brochure = async (page) => {
      await menu('Crear folleto')(page);
      await page.locator('.studio-page').first().waitFor({ timeout: 15_000 });
      await page.waitForTimeout(1500);
    };
    await run('manager', 'studio-post', `/properties/${firstProperty.id}`, { action: marketingTab('Crear', true) });
    await run('manager', 'studio-brochure', `/properties/${firstProperty.id}`, { action: brochure });
    // The brochure PDF as it is downloaded: each page's picture is kept beside the screenshots, to check the photos.
    const brochureDownload = (prefix) => async (page) => {
      await brochure(page);
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.getByRole('button', { name: 'Descargar PDF' }).click()]);
      const file = path.join(outDir, `${prefix}.pdf`);
      await download.saveAs(file);
      const pages = pdfPageImages(fs.readFileSync(file));
      pages.forEach((jpg, n) => fs.writeFileSync(path.join(outDir, `${prefix}-pdf-page-${n + 1}.jpg`), jpg));
      console.log(`  ${prefix} PDF: ${pages.length} page pictures, ${pages.map((p) => p.length).join(', ')} bytes`);
      shots.push({ check: `${prefix}-pdf`, pages: pages.length, bytes: pages.map((p) => p.length) });
    };
    await run('manager', 'studio-brochure-download', `/properties/${firstProperty.id}`, { action: brochureDownload('brochure') });
    // The same download in Safari's engine, where photos have gone missing from the PDF before.
    await run('manager', 'studio-brochure-download-safari', `/properties/${firstProperty.id}`, { engine: 'webkit', action: brochureDownload('brochure-safari') });
    // The studio's dropdowns open above the studio and take a click: pick UPPERCASE for the title and Title Case
    // for the headline, then download the brochure, so its PDF shows both settings. Once in Chrome, once in Safari.
    const pickInStudio = async (page, label, option) => {
      await page.locator('.studio-side label.field', { hasText: label }).getByRole('combobox').click();
      await page.getByRole('option', { name: option, exact: true }).click({ timeout: 5_000 });
      await page.waitForTimeout(400);
    };
    const caseCheck = (prefix) => async (page) => {
      await brochure(page);
      await page.locator('.studio-side label.field', { hasText: 'Letras del título' }).getByRole('combobox').click();
      await page.getByRole('option', { name: 'MAYÚSCULAS', exact: true }).waitFor({ timeout: 5_000 });
      await page.screenshot({ path: path.join(outDir, `${prefix}-open.png`) });
      await page.getByRole('option', { name: 'MAYÚSCULAS', exact: true }).click({ timeout: 5_000 });
      await page.waitForTimeout(400);
      await pickInStudio(page, 'Letras del titular', 'Tipo Título');
      const cover = (await page.locator('.studio-page').first().innerText()).split('\n').filter(Boolean).slice(0, 6);
      console.log(`  ${prefix} cover text: ${cover.join(' | ')}`);
      shots.push({ check: `${prefix}-text`, cover });
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.getByRole('button', { name: 'Descargar PDF' }).click()]);
      const file = path.join(outDir, `${prefix}.pdf`);
      await download.saveAs(file);
      const pages = pdfPageImages(fs.readFileSync(file));
      pages.forEach((jpg, n) => fs.writeFileSync(path.join(outDir, `${prefix}-pdf-page-${n + 1}.jpg`), jpg));
      shots.push({ check: `${prefix}-pdf`, pages: pages.length });
    };
    await run('manager', 'studio-text-case', `/properties/${firstProperty.id}`, { action: caseCheck('text-case') });
    await run('manager', 'studio-text-case-safari', `/properties/${firstProperty.id}`, { engine: 'webkit', action: caseCheck('text-case-safari') });
    await run('manager', 'studio-valuation', `/properties/${firstProperty.id}`, {
      action: async (page) => {
        await brochure(page);
        await page.locator('.studio-side .seg button', { hasText: 'Dossier de valoración' }).click();
        await page.waitForTimeout(2000);
      },
    });
    await tryCall('admin', 'PATCH', '/marketing/settings', { approvalRequired: true });
    const agentProperty = data.available[1] ?? firstProperty;
    await run('agent', 'studio-agent', `/properties/${agentProperty.id}`, { action: marketingTab('Crear', true) });
  }
  await run('manager', 'marketing-library', '/marketing', { full: true });
  await run('manager', 'marketing-templates', '/marketing?tab=templates', { full: true });
  await run('admin', 'marketing-brand', '/marketing?tab=brand', { full: true });
  await run('agent', 'marketing-library-agent', '/marketing', { full: true });
  // Phase 6: dashboards and the financial advisor.
  await run('manager', 'dashboard-agency', '/dashboard', { full: true });
  await run('manager', 'dashboard-year', '/dashboard', { full: true, action: tab('Este año') });
  await run('agent', 'dashboard-agent', '/dashboard', { full: true });
  if (users.advisor) {
    await run('advisor', 'advisor-home', '/');
    if (data.buyerIds.Ana) await run('advisor', 'advisor-buyer', `/buyers/${data.buyerIds.Ana}`, { full: true });
  }
  // Phase 7: integrations and document templates.
  await run('admin', 'settings-integrations', '/settings/integrations', { full: true });
  // Each person's own accounts, one button each, apart from the agency's integrations.
  await run('agent', 'settings-my-connections', '/settings/connections', { full: true });
  await run('agent', 'whatsapp-inbox', '/whatsapp?n=34600111201');
  await run('admin', 'whatsapp-inbox-new-lead', '/whatsapp?n=34611222333');
  await run('admin', 'settings-document-templates', '/settings/document-templates', { full: true });
  await run('admin', 'document-template-editor', '/settings/document-templates', {
    action: async (page) => page.locator('table tbody tr').first().click(),
  });
  if (firstProperty) {
    await run('agent', 'from-template', `/properties/${firstProperty.id}`, {
      action: async (page) => {
        await tab('Documentos y legal')(page);
        await page.getByRole('button', { name: 'Crear desde plantilla' }).click();
        await page.locator('.modal select').first().selectOption({ index: 1 });
        await page.locator('.modal textarea').first().waitFor({ timeout: 15_000 });
        await page.waitForTimeout(800);
      },
    });
  }
  // Phase 7, part 2: e-signature from a document, WhatsApp alert from a property's matching buyers.
  await run('admin', 'send-for-signature', '/documents', {
    action: async (page) => {
      await page.getByRole('button', { name: 'Firmar', exact: true }).first().click({ timeout: 15_000 });
      await page.locator('.modal').first().waitFor({ timeout: 15_000 });
    },
  });
  if (firstProperty) {
    await run('admin', 'whatsapp-alert', `/properties/${firstProperty.id}`, {
      action: async (page) => {
        await tab('Interesados')(page);
        await page.locator('table input[type=checkbox]').first().waitFor({ timeout: 15_000 });
        const boxes = page.locator('table input[type=checkbox]');
        const n = Math.min(2, await boxes.count());
        for (let i = 0; i < n; i++) await boxes.nth(i).check();
        await page.getByRole('button', { name: /Aviso WhatsApp a/ }).click();
        await page.locator('.modal').first().waitFor({ timeout: 15_000 });
      },
    });
  }
  // Phase 7, part 3: each person connects their own calendar from their profile.
  await run('agent', 'profile-calendars', '/settings/profile', { full: true });
  // Phase 7, part 4: publishing an approved picture from the marketing library.
  await run('manager', 'publish-social', '/marketing', {
    action: async (page) => {
      await page.getByRole('button', { name: 'Publicar', exact: true }).first().click({ timeout: 15_000 });
      await page.locator('.modal').first().waitFor({ timeout: 15_000 });
    },
  });
  // Team comments with @mentions, and the help panel.
  if (data.buyerIds.Ana) await run('agent', 'buyer-comments', `/buyers/${data.buyerIds.Ana}`, { action: tab('Actividad') });
  await run('agent', 'help-center', '/deals', {
    action: async (page) => {
      await page.locator('[data-sidebar="footer"] [data-sidebar="menu-button"]').first().click();
      await page.getByRole('menuitem', { name: 'Ayuda y guías' }).click();
      await page.getByRole('dialog').waitFor({ timeout: 15_000 });
    },
  });
  // Settings on shadcn: grouped navigation, one header pattern per page.
  await run('admin', 'settings-fields', '/settings/fields', { full: true });
  await run('admin', 'settings-lists', '/settings/lists', { full: true });
  await run('admin', 'settings-audit', '/settings/audit');
  await run('admin', 'settings-import', '/settings/import');
  await run('admin', 'settings-agency-dark', '/settings/agency', { theme: 'dark' });
  await run('admin', 'mobile-settings', '/settings/roles', { mobile: true, full: true });
  // Agent and sharing panel: one property shared with a colleague, one not shared.
  if (firstProperty) {
    const openTeam = menu('Agente y permisos');
    await tryCall('admin', 'PUT', `/properties/${firstProperty.id}/shares`, { shares: [{ userId: users.agent2.id, access: 'edit' }, { userId: users.manager.id, access: 'view' }] });
    await run('admin', 'property-sharing', `/properties/${firstProperty.id}`, { action: openTeam });
    const other = data.available[2] ?? data.props[1];
    if (other) await run('admin', 'property-sharing-empty', `/properties/${other.id}`, { action: openTeam });
  }
  // Rich text: a double click on a word must only select it, never make it bold.
  if (firstProperty) {
    let checked = null;
    await run('admin', 'rich-text-double-click', `/properties/${firstProperty.id}?tab=listing`, {
      action: async (page) => {
        const editor = page.locator('[data-rich-text-editor] .ProseMirror').first();
        await editor.waitFor({ timeout: 15_000 });
        const boldBefore = await editor.locator('strong').count();
        await editor.click();
        await page.keyboard.press('Control+End');
        await page.keyboard.type(' palabraprueba');
        await editor.getByText('palabraprueba').dblclick();
        await page.waitForTimeout(300);
        const selected = await page.evaluate(() => String(window.getSelection()));
        const boldAfter = await editor.locator('strong').count();
        checked = { boldBefore, boldAfter, selected, ok: boldAfter === boldBefore && selected.includes('palabraprueba') };
        console.log('  rich text double click:', JSON.stringify(checked));
      },
    });
    if (checked) shots.push({ check: 'rich-text-double-click', ...checked });
  }
  await browser.close();
  if (safari) await safari.close();
  fs.writeFileSync(path.join(outDir, 'shots.json'), JSON.stringify(shots, null, 2));
}

const data = await fillDemo();
if (!dataOnly) await shoot(data);
console.log('Done.');
