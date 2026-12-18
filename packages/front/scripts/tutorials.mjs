/**
 * Records the short tutorial videos shown in Help, on a demo CRM filled by ui-screenshots.mjs --data-only.
 * Adds made-up website forms first (signed like the website signs them), so Website leads has something to show.
 * Every person and form is invented; properties come from the public website, read only.
 *
 *   node scripts/tutorials.mjs <sessions.json> <output folder>
 *
 * Needs "playwright" and ffmpeg. LEADS_WEBHOOK_SECRET must match the demo server's.
 * Each video is <output>/<name>.mp4; <output>/tutorials.json lists them with their titles and any step that failed.
 */
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [sessionsFile, outDir] = process.argv.slice(2);
if (!sessionsFile || !outDir) throw new Error('Usage: tutorials.mjs <sessions.json> <output folder>');
const API = process.env.API_URL ?? 'http://localhost:3001/api';
const APP = process.env.APP_URL ?? 'http://localhost:5173';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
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

// ---------- made-up website forms ----------

async function sendLead(lead) {
  const secret = process.env.LEADS_WEBHOOK_SECRET;
  if (!secret) return console.warn('  no LEADS_WEBHOOK_SECRET, so no website leads');
  const data = JSON.stringify(lead);
  const t = Date.now();
  const sig = `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${data}`).digest('base64url')}`;
  const form = new FormData();
  form.set('data', data);
  const res = await fetch(`${API}/webhooks/website/leads`, { method: 'POST', headers: { 'x-realvilla-signature': sig }, body: form });
  if (!res.ok) console.warn(`  lead ${lead.form} ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

async function websiteLeads(props) {
  console.log('Sending made-up website forms…');
  const a = props[0]?.reference;
  const b = props[1]?.reference;
  const consent = { privacy: true, contact: true, marketing: true, wording: { privacy: 'I accept the privacy policy.', contact: 'You may contact me about my request.', marketing: 'Send me new listings.' } };
  const now = Date.now();
  const leads = [
    { form: 'property_enquiry', name: 'Laura Bennett', email: 'laura.bennett@example.com', phone: '+44 7700 900222', locale: 'en', propertyCode: a, message: 'Is this home still available? We could view it next week.', consent },
    { form: 'contact', name: 'Marco Rossi', email: 'marco.rossi@example.com', phone: '+39 333 000 1111', locale: 'en', message: 'Looking for a 2-bedroom apartment near the beach, up to 300,000 €.', consent },
    { form: 'valuation', name: 'Carmen Díaz', email: 'carmen.diaz@example.com', phone: '+34 600 222 301', locale: 'es', municipality: 'Adeje', propertyType: 'Villa', address: 'Calle Ejemplo 12, Adeje', message: 'Quiero saber cuánto vale mi villa.', consent },
    { form: 'mortgage', name: 'Tom Andersen', email: 'tom.andersen@example.com', phone: '+45 20 00 11 22', locale: 'en', propertyCode: b, message: 'Can you help me with a Spanish mortgage?', consent },
    ...(a ? [{ form: 'offer', name: 'Priya Shah', email: 'priya.shah@example.com', phone: '+44 7700 900333', locale: 'en', propertyCode: a, offer: { amount: Math.max(1000, Math.round((props[0]?.price ?? 400000) * 0.93)), conditions: 'Subject to a survey.' }, consent }] : []),
  ];
  for (const [i, l] of leads.entries()) await sendLead({ id: `demo-tutorial-${now}-${i}`, submittedAt: new Date(now - (leads.length - i) * 3_600_000).toISOString(), pageUrl: 'https://www.example.com/en/contact', ...l });
}

// ---------- recording helpers ----------

/** Runs in every page: a caption bar, a pointer the video can see, and a ring around what is pointed at. */
function overlay() {
  const css = `
    #rv-cap{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:min(88vw,900px);z-index:2147483647;
      background:rgba(17,24,39,.92);color:#fff;font:600 19px/1.4 system-ui,sans-serif;padding:12px 20px;border-radius:12px;
      box-shadow:0 8px 30px rgba(0,0,0,.3);text-align:center;transition:opacity .3s;pointer-events:none}
    #rv-cap:empty{opacity:0}
    #rv-ptr{position:fixed;left:-40px;top:-40px;width:22px;height:22px;z-index:2147483647;pointer-events:none;
      border-radius:50%;background:rgba(239,68,68,.85);border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.4);
      transition:left .6s ease,top .6s ease,transform .15s}
    #rv-ptr.down{transform:scale(.7)}
    #rv-ring{position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #ef4444;border-radius:10px;
      box-shadow:0 0 0 4000px rgba(0,0,0,.08);transition:all .35s;opacity:0}
    #rv-title{position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;
      background:#0f172a;color:#fff;font:700 34px/1.3 system-ui,sans-serif;text-align:center;padding:40px;transition:opacity .5s}
    #rv-title small{display:block;font:500 18px/1.5 system-ui,sans-serif;color:#cbd5e1;margin-top:14px;max-width:760px}`;
  const ensure = () => {
    if (!document.body || document.getElementById('rv-cap')) return;
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
    for (const id of ['rv-cap', 'rv-ptr', 'rv-ring']) {
      const d = document.createElement('div');
      d.id = id;
      document.body.appendChild(d);
    }
    const last = window.__rvLast;
    if (last) {
      const p = document.getElementById('rv-ptr');
      p.style.transition = 'none';
      p.style.left = `${last.x - 11}px`;
      p.style.top = `${last.y - 11}px`;
      requestAnimationFrame(() => (p.style.transition = ''));
    }
  };
  window.__rv = {
    ensure,
    caption(t) {
      ensure();
      document.getElementById('rv-cap').textContent = t || '';
    },
    pointer(x, y) {
      ensure();
      const p = document.getElementById('rv-ptr');
      p.style.left = `${x - 11}px`;
      p.style.top = `${y - 11}px`;
      window.__rvLast = { x, y };
      sessionStorage.setItem('rv-ptr', JSON.stringify({ x, y }));
    },
    press(on) {
      document.getElementById('rv-ptr')?.classList.toggle('down', on);
    },
    ring(r) {
      ensure();
      const el = document.getElementById('rv-ring');
      if (!r) return (el.style.opacity = '0');
      Object.assign(el.style, { left: `${r.x - 6}px`, top: `${r.y - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px`, opacity: '1' });
    },
    title(t, sub) {
      ensure();
      let el = document.getElementById('rv-title');
      if (!t) return el && ((el.style.opacity = '0'), setTimeout(() => el.remove(), 600));
      if (!el) {
        el = document.createElement('div');
        el.id = 'rv-title';
        document.body.appendChild(el);
      }
      el.innerHTML = '';
      el.append(t);
      if (sub) {
        const s = document.createElement('small');
        s.textContent = sub;
        el.appendChild(s);
      }
    },
  };
  try {
    window.__rvLast = JSON.parse(sessionStorage.getItem('rv-ptr') || 'null');
  } catch {}
  new MutationObserver(() => ensure()).observe(document.documentElement, { childList: true, subtree: false });
  document.addEventListener('DOMContentLoaded', ensure);
}

function helpers(page, failures, slug) {
  const wait = (ms) => page.waitForTimeout(ms);
  const ev = (fn, ...a) => page.evaluate(fn, ...a).catch(() => {});
  const say = async (text, ms = 2800) => {
    await ev((t) => window.__rv?.caption(t), text);
    await wait(ms);
  };
  const soft = async (label, fn) => {
    try {
      await fn();
    } catch (e) {
      failures.push(`${slug}: ${label}: ${String(e.message).split('\n')[0]}`);
      console.warn(`  step failed (${label}): ${String(e.message).split('\n')[0]}`);
      await ev(() => window.__rv?.ring(null));
    }
  };
  const point = async (loc, ms = 900) => {
    const l = loc.first();
    await l.waitFor({ state: 'visible', timeout: 8000 });
    await l.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
    const box = await l.boundingBox();
    if (!box) throw new Error('not on screen');
    await ev(({ x, y }) => window.__rv?.pointer(x, y), { x: box.x + Math.min(box.width / 2, 60), y: box.y + box.height / 2 });
    await ev((r) => window.__rv?.ring(r), box);
    await wait(ms);
    return l;
  };
  const click = async (loc, ms = 1200) => {
    const l = await point(loc, 700);
    await ev(() => window.__rv?.press(true));
    await wait(150);
    await ev(() => window.__rv?.ring(null));
    await l.click({ timeout: 5000 });
    await ev(() => window.__rv?.press(false));
    await wait(ms);
  };
  const type = async (loc, text, ms = 900) => {
    const l = await point(loc, 500);
    await l.click({ timeout: 5000 });
    await ev(() => window.__rv?.ring(null));
    await l.pressSequentially(text, { delay: 70 });
    await wait(ms);
  };
  const go = async (url, ms = 1200) => {
    await ev(() => window.__rv?.ring(null));
    await page.goto(APP + url, { waitUntil: 'networkidle', timeout: 30_000 }).catch(() => {});
    await ev(() => window.__rv?.ensure());
    await wait(ms);
  };
  const scroll = async (dy, ms = 1200) => {
    await page.mouse.wheel(0, dy);
    await wait(ms);
  };
  const clear = () => ev(() => (window.__rv?.ring(null), window.__rv?.caption('')));
  const title = async (t, sub, ms = 3200) => {
    await ev(({ t, sub }) => window.__rv?.title(t, sub), { t, sub });
    await wait(ms);
    await ev(() => window.__rv?.title(null));
    await wait(600);
  };
  const tab = (name) => page.getByRole('tab', { name, exact: true });
  const button = (name) => page.getByRole('button', { name });
  const text = (t) => page.getByText(t, { exact: false });
  return { page, wait, say, soft, point, click, type, go, scroll, clear, title, tab, button, text };
}

// ---------- the tutorials ----------

function tutorials(d) {
  const T = [];
  const add = (name, title, subtitle, who, fn, opts = {}) => T.push({ name, title, subtitle, who, fn, ...opts });

  add('01-getting-started', 'Getting started', 'Home, the menu, search with Ctrl K, and Help', 'agent', async (h) => {
    await h.go('/');
    await h.say('Home shows what needs you today: overdue tasks, appointments and new leads.', 3600);
    await h.soft('menu', async () => {
      await h.point(h.page.locator('[data-sidebar="menu"]').first(), 600);
      await h.say('The menu on the left leads to every part of the CRM.', 3000);
    });
    await h.soft('search', async () => {
      await h.say('Press Ctrl K to find any record or page.', 1800);
      await h.page.keyboard.press('Control+k');
      await h.wait(900);
      await h.type(h.page.getByRole('combobox').or(h.page.locator('[cmdk-input]')), 'Ana', 1800);
      await h.say('Type a name, reference, phone or email, then pick the result.', 3000);
      await h.page.keyboard.press('Control+a');
      await h.page.keyboard.type('new deal', { delay: 70 });
      await h.say('The same box finds the help guides, such as how to start a new deal.', 3400);
      await h.page.keyboard.press('Escape');
    });
    await h.soft('help', async () => {
      await h.click(h.page.locator('[data-sidebar="footer"] [data-sidebar="menu-button"]'), 900);
      await h.click(h.page.getByRole('menuitem', { name: /Help/ }), 1500);
      await h.say('Help explains every part of the CRM, with videos. Search it with any word.', 3200);
      await h.type(h.page.getByRole('textbox', { name: 'Search the guides' }), 'undo', 2200);
      await h.page.keyboard.press('Escape');
    });
    await h.say('Press ? at any time to see the keyboard shortcuts.', 2600);
  });

  add('02-buyers-and-stages', 'Buyers and their stages', 'The list, the board and a buyer’s record', 'admin', async (h) => {
    await h.go('/buyers');
    await h.say('Buyers lists everyone looking to buy, with their stage and agent.', 3200);
    await h.soft('filters', async () => {
      await h.point(h.page.getByRole('searchbox').or(h.page.getByPlaceholder(/Name|Search/)), 600);
      await h.say('Search and filter the list, then save the filters as a view.', 3000);
    });
    await h.soft('board', async () => {
      await h.click(h.page.getByRole('radio', { name: 'Board' }).or(h.button('Board')), 1800);
      await h.say('The board shows each stage as a column. Drag a card to move it.', 3600);
      await h.click(h.page.getByRole('radio', { name: 'List' }).or(h.button('List')), 1000);
    });
    if (d.buyer.Ana) {
      await h.go(`/buyers/${d.buyer.Ana}`);
      await h.say('A buyer’s record: who they are, what they are looking for and what happened last.', 3600);
      await h.soft('stage bar', async () => {
        await h.point(h.page.locator('ol[aria-label="Stage"]'), 700);
        await h.say('The stage bar at the top moves the buyer along. Stages that need details ask for them first.', 4000);
      });
      await h.soft('search tab', async () => {
        await h.click(h.tab('Search'), 1500);
        await h.say('Search holds their budget, zones and the type of home they want.', 3200);
      });
      await h.soft('activity tab', async () => {
        await h.click(h.tab('Activity'), 1500);
        await h.say('Activity: log calls, WhatsApps, emails and meetings, and comment with @ to bring a colleague in.', 4000);
      });
    }
  });

  add('03-website-leads', 'Website leads', 'Every form sent on the website, and what it created', 'admin', async (h) => {
    await h.go('/leads');
    await h.say('Every form sent on the website lands here, exactly as it was received.', 3400);
    await h.say('A contact or property enquiry creates a buyer. A valuation creates an owner. An offer opens a deal.', 4200);
    await h.soft('open a lead', async () => {
      await h.click(h.text('Laura Bennett'), 2000);
      await h.say('Open one to see the message, the page it came from and the consent the person gave.', 3800);
      await h.page.keyboard.press('Escape');
    });
    if (d.buyer.Laura) {
      await h.go(`/buyers/${d.buyer.Laura}`);
      await h.say('The buyer it created, given to an agent and waiting for a first contact.', 3400);
    }
    await h.go('/');
    await h.say('New leads show on Home until someone logs a call, WhatsApp, email or meeting.', 3400);
  });

  add('04-new-deal-from-stage', 'Moving a buyer to a deal stage', 'Negotiating, Reserved and Purchased follow the deal', 'admin', async (h) => {
    const id = d.buyer.Sofía ?? d.buyer.Marco;
    if (!id) throw new Error('no buyer without a deal');
    await h.go(`/buyers/${id}`);
    await h.say('This buyer has no deal yet. Let’s move them to Purchased.', 3000);
    await h.soft('pick purchased', async () => {
      await h.click(h.page.locator('ol[aria-label="Stage"] button[title="Purchased"]'), 1800);
      await h.say('Purchased follows the deal, so the New deal form opens with the buyer filled in.', 4000);
    });
    await h.soft('deal form', async () => {
      const dialog = h.page.getByRole('dialog');
      await h.point(dialog, 600);
      await h.say('Choose the property and enter the offer. Saving moves the buyer, owner and property with the deal.', 4400);
      await h.page.keyboard.press('Escape');
    });
    await h.go('/settings/pipelines');
    await h.say('Which stages follow the deal is set on each deal stage, in Settings, Pipelines.', 3800);
  });

  add('05-deal-steps-and-commission', 'Deals, from offer to completion', 'Steps, offers, terms and commission', 'admin', async (h) => {
    await h.go('/deals');
    await h.say('Deals joins a buyer, a property and its owner, from the first offer to the deed.', 3600);
    if (d.deal) {
      await h.go(`/deals/${d.deal}`);
      await h.soft('next step', async () => {
        await h.point(h.page.locator('main button').filter({ hasText: /Move to|Mark|Next|Accepted|Reservation|Arras|Completed/ }), 700);
        await h.say('The button at the top right moves the deal to its next step and says what that step needs.', 4000);
      });
      await h.say('Each offer and counter-offer is recorded on the summary.', 3000);
      await h.soft('terms', async () => {
        await h.click(h.tab('Terms, bank and notary'), 1500);
        await h.say('Terms, bank and notary: the deposit, the dates and the people involved.', 3400);
      });
      await h.soft('commission', async () => {
        await h.click(h.tab('Commission'), 1500);
        await h.say('Commission: the fees from seller and buyer, and how they are split.', 3400);
      });
    }
    await h.go('/deals?tab=commissions');
    await h.soft('commissions tab', async () => {
      await h.click(h.tab('Commissions'), 1500);
      await h.say('Commissions shows every deal in a period and what is still to collect.', 3400);
    });
  });

  add('06-properties-and-listing', 'Properties and the website listing', 'List, record, listing and publishing', 'admin', async (h) => {
    await h.go('/properties');
    await h.say('Properties lists every home the agency sells. Filter by area, status, price or website.', 3600);
    if (d.property) {
      await h.go(`/properties/${d.property}`);
      await h.say('The summary shows the key facts, the photo and the price.', 3000);
      await h.soft('listing tab', async () => {
        await h.click(h.tab('Listing'), 1600);
        await h.say('Listing holds the text in English and Spanish, the details, characteristics and photos.', 3800);
        await h.scroll(700, 1500);
        await h.scroll(-700, 800);
      });
      await h.soft('buyers tab', async () => {
        await h.click(h.tab('Buyers and deals'), 1600);
        await h.say('Buyers and deals shows who this home fits and the offers on it.', 3400);
      });
      await h.say('Publish from the “…” menu. Once live, every saved change goes to the website.', 3800);
    }
  });

  add('07-property-version-history', 'Version history', 'See every change to a property and put earlier values back', 'admin', async (h) => {
    if (!d.property) throw new Error('no property');
    await h.go(`/properties/${d.property}`);
    await h.soft('switch tabs', async () => {
      await h.click(h.tab('Listing'), 1200);
      await h.click(h.tab('Summary'), 1200);
      await h.say('Switching tabs is not a change, so nothing asks you to save.', 3000);
    });
    await h.soft('edit a field', async () => {
      await h.click(h.tab('Listing'), 1200);
      await h.click(h.page.getByRole('button', { name: 'Location', exact: true }), 1200);
      const field = h.page.getByLabel('Complex name').first();
      await field.scrollIntoViewIfNeeded();
      await h.type(field, ' Gardens', 800);
      await h.say('Change a field and the save bar appears at the bottom.', 2800);
      await h.click(h.button(/^Save/).last(), 2000);
    });
    await h.soft('history', async () => {
      await h.click(h.tab('Activity'), 1600);
      const heading = h.page.getByText('Version history', { exact: true }).first();
      await heading.scrollIntoViewIfNeeded();
      await h.point(heading, 600);
      await h.say('Version history lists every saved change, with what it changed from and to.', 3400);
      await h.click(h.page.getByRole('button', { name: /Edited/ }).first(), 1500);
      await h.say('Open one to see each field before and after.', 3000);
      await h.click(h.button('Put back the earlier values').first(), 1500);
      await h.say('Put back the earlier values: it is saved as a new version, so it can be undone too.', 3800);
      await h.click(h.page.getByRole('dialog').getByRole('button', { name: 'Put back' }), 2000);
      await h.say('Done. The restore shows at the top of the history.', 3000);
    });
  });

  add('08-matching-buyers', 'Matching buyers and properties', 'Who fits which home, and sending it to them', 'agent', async (h) => {
    if (d.buyer.Ana) {
      await h.go(`/buyers/${d.buyer.Ana}`);
      await h.say('A buyer’s summary lists the homes that fit their search, best first.', 3400);
      await h.scroll(500, 1800);
      await h.say('Tick homes and send them by email or WhatsApp. Nothing is sent until you press a button.', 4000);
      await h.scroll(-500, 800);
    }
    if (d.property) {
      await h.go(`/properties/${d.property}?tab=interest`);
      await h.say('On a property, Buyers and deals shows the buyers it fits.', 3400);
    }
  });

  add('09-tasks-and-calendar', 'Tasks and the calendar', 'What to do and when, linked to the record', 'agent', async (h) => {
    await h.go('/tasks');
    await h.say('Tasks lists what you have to do. Tick one to close it.', 3200);
    await h.soft('new task', async () => {
      await h.click(h.button('New task'), 1500);
      await h.say('A task has a title, a due date and, if you like, the record it is about.', 3600);
      await h.page.keyboard.press('Escape');
    });
    await h.go('/calendar');
    await h.say('Calendar shows your appointments, and your Google or Outlook calendar once connected.', 3800);
  });

  add('10-documents-and-templates', 'Documents and templates', 'Files, expiry dates and documents made from templates', 'admin', async (h) => {
    await h.go('/documents');
    await h.say('Documents lists every file of buyers, owners, properties and deals.', 3200);
    await h.say('Filter what expires in the next 30 or 90 days.', 2800);
    await h.go('/settings/document-templates');
    await h.say('Templates: write the text once with merge fields, and the CRM fills them in from the record.', 4000);
  });

  add('11-marketing-studio', 'Marketing studio', 'Posts, brochures and the library', 'admin', async (h) => {
    await h.go('/marketing');
    await h.say('Marketing makes posts, stories, brochures and valuation packs from your properties.', 3600);
    await h.soft('studio', async () => {
      await h.click(h.button('Create'), 1200);
      await h.click(h.page.getByRole('dialog').getByText('Reference or title'), 800);
      await h.page.keyboard.type('RV', { delay: 90 });
      await h.wait(1200);
      await h.click(h.page.getByRole('option').first(), 1000);
      await h.click(h.button('Open the studio'), 2600);
      await h.say('Pick the property, a template, the photos and the headline. The caption is written for you.', 4000);
      await h.page.keyboard.press('Escape');
    });
    await h.say('Saved material goes to the library, where it can be downloaded or published.', 3400);
  });

  add('12-owners-and-owner-report', 'Owners and the owner report', 'Agreements, properties and keeping owners informed', 'admin', async (h) => {
    await h.go('/owners');
    await h.say('Owners lists the people selling with the agency.', 3000);
    if (d.owner) {
      await h.go(`/owners/${d.owner}`);
      await h.say('An owner’s record holds their agreement and their properties.', 3200);
      await h.soft('report', async () => {
        await h.click(h.page.getByRole('button', { name: 'More', exact: true }), 1000);
        await h.click(h.page.getByRole('menuitem', { name: 'Owner report' }), 2000);
        await h.say('The owner report shows visits, interest and offers. Add a note and print it or save it as PDF.', 4200);
        await h.page.keyboard.press('Escape');
      });
    }
  });

  add('13-pipelines-settings', 'Pipelines and stages', 'Stages, required fields and what a deal moves', 'admin', async (h) => {
    await h.go('/settings/pipelines');
    await h.say('Pipelines: the stages each buyer, owner, property and deal goes through.', 3400);
    await h.say('Rename, reorder or hide a stage, and choose the fields it needs before a record can move into it.', 4200);
    await h.soft('deal pipeline', async () => {
      await h.click(h.page.getByRole('tab', { name: /Deal/ }).or(h.button(/^Deals?$/)), 1500);
      await h.say('On a deal stage, choose where the buyer, owner and property move when a deal reaches it.', 4200);
    });
  });

  add('14-users-and-roles', 'Users and roles', 'Who can sign in and what each role can do', 'admin', async (h) => {
    await h.go('/settings/users');
    await h.say('Users: invite people and give each one a role.', 3000);
    await h.go('/settings/roles');
    await h.say('Roles: what each role can view, create, edit and delete, and which fields it sees.', 4000);
    await h.scroll(600, 1600);
  });

  add('15-import-contacts', 'Importing buyers and owners', 'From Excel or CSV, checked before anything is saved', 'admin', async (h) => {
    await h.go('/settings/import');
    await h.say('Import buyers or owners from an Excel or CSV file.', 3000);
    await h.say('Match the columns, choose what to do with people already in the CRM, check the preview, then Import.', 4400);
  });

  add('16-website-sync-settings', 'The website connection', 'Writing to the website and importing its listings', 'admin', async (h) => {
    await h.go('/settings/website');
    await h.say('Website shows whether the CRM writes to the website and whether the website’s changes arrive.', 4000);
    await h.scroll(500, 1500);
    await h.say('Import from the website loads every listing into the CRM. It never writes to the website.', 4000);
  });

  add('17-integrations-and-whatsapp', 'Integrations and WhatsApp', 'Services set up once for the whole agency', 'admin', async (h) => {
    await h.go('/settings/integrations');
    await h.say('Agency integrations: WhatsApp, Instagram and Facebook, portals, e-signature, email and calendars.', 4200);
    await h.say('Each card says what it needs and has How to set it up. Nobody sees its buttons until the test passes.', 4400);
    await h.scroll(600, 1500);
    await h.go('/whatsapp');
    await h.say('Once connected, WhatsApp messages to the agency number arrive here, linked to the buyer or owner.', 4200);
  });

  add('18-phone-navigation', 'Using the CRM on a phone', 'The menu and the Back button', 'agent', async (h) => {
    await h.go('/properties');
    await h.say('On a phone the menu folds away.', 2600);
    await h.soft('menu', async () => {
      await h.click(h.page.locator('[data-sidebar="trigger"]'), 1500);
      await h.say('Tap outside the menu to fold it away again.', 2200);
      // Tap the dimmed area to the right of the menu, which closes it as a finger would.
      const vp = h.page.viewportSize();
      await h.page.mouse.click(vp.width - 20, Math.round(vp.height / 2));
      await h.page.locator('[data-sidebar="sidebar"][data-mobile="true"]').waitFor({ state: 'hidden', timeout: 4000 }).catch(() => h.page.keyboard.press('Escape'));
      await h.wait(800);
    });
    await h.soft('open and back', async () => {
      await h.click(h.page.locator('a[href^="/properties/"]:visible'), 2000);
      await h.say('Record pages have a Back button at the top.', 2800);
      await h.click(h.button('Back'), 1800);
      await h.say('Back returns to the list you came from.', 2800);
    });
  }, { mobile: true });

  return T;
}

// ---------- main ----------

const props = (await call('admin', 'GET', '/properties?pageSize=100')).items;
const available = props.filter((p) => p.status === 'available');
await websiteLeads(available.length ? available : props);
await new Promise((r) => setTimeout(r, 1500));

const buyers = (await call('admin', 'GET', '/contacts/buyers?pageSize=100')).items ?? [];
const owners = (await call('admin', 'GET', '/contacts/owners?pageSize=100')).items ?? [];
const deals = (await tryCall('admin', 'GET', '/deals?pageSize=50'))?.items ?? [];
const buyer = {};
for (const b of buyers) buyer[b.firstName] ??= b.id;
const data = {
  buyer,
  owner: owners[0]?.id,
  property: (available[0] ?? props[0])?.id,
  deal: deals[0]?.id,
};
console.log('Demo records:', JSON.stringify(data));
// The CRM follows each person's saved language, so the people who appear in the videos are set to English.
for (const who of new Set(['admin', 'agent'])) await tryCall(who, 'PATCH', '/me', { locale: 'en' });

const { chromium } = await import('playwright');
fs.mkdirSync(outDir, { recursive: true });
const raw = path.join(outDir, 'raw');
fs.mkdirSync(raw, { recursive: true });
const browser = await chromium.launch();
const host = new URL(APP).hostname;
const made = [];
const failures = [];

for (const t of tutorials(data)) {
  if (ONLY && !ONLY.some((o) => t.name.startsWith(o))) continue;
  console.log(`Recording ${t.name}…`);
  const size = t.mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 1,
    isMobile: !!t.mobile,
    hasTouch: !!t.mobile,
    locale: 'en-GB',
    timezoneId: 'Atlantic/Canary',
    recordVideo: { dir: raw, size },
  });
  const [cname, value] = users[t.who].cookie.split('=');
  await context.addCookies([{ name: cname, value, domain: host, path: '/' }]);
  await context.addInitScript(() => {
    localStorage.setItem('rv_locale', 'en');
    localStorage.setItem('rv-theme', 'light');
  });
  await context.addInitScript(overlay);
  const page = await context.newPage();
  const h = helpers(page, failures, t.name);
  try {
    await page.goto(APP + '/', { waitUntil: 'networkidle', timeout: 30_000 });
    await h.title(t.title, t.subtitle);
    await t.fn(h);
    await h.clear();
    await h.wait(800);
  } catch (e) {
    failures.push(`${t.name}: ${e.message.split('\n')[0]}`);
    console.warn(`  failed: ${e.message.split('\n')[0]}`);
  }
  const video = page.video();
  await context.close();
  const src = await video.path();
  const out = path.join(outDir, `${t.name}.mp4`);
  // Small H.264 files that play in every browser; the title card's first frames are kept as the poster.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out]);
  fs.rmSync(src);
  made.push({ file: path.basename(out), title: t.title, subtitle: t.subtitle, bytes: fs.statSync(out).size });
  console.log(`  ${path.basename(out)} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
}
await browser.close();
fs.rmSync(raw, { recursive: true, force: true });
fs.writeFileSync(path.join(outDir, 'tutorials.json'), JSON.stringify({ made, failures }, null, 2));
console.log(`${made.length} videos, ${failures.length} steps failed`);
for (const f of failures) console.log(`  ${f}`);
