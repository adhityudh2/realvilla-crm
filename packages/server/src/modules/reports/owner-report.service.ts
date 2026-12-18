import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { VIEWING_EVENT_TYPE, ViewingReportEntry, canDoAny, ymdInZone } from '@realvilla/shared';
import { Between, DataSource, In } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { CalendarEvent, Deal, DealOffer, OwnerProperty, Property, PropertyPriceChange, User, WebsiteEvent, WebsiteSubmission } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactsService } from '../contacts/contacts.service';
import { MailService } from '../mail/mail.service';
import { SettingsService } from '../settings/settings.service';

type Lang = 'en' | 'es';

export interface OwnerReportQuery {
  propertyId?: string;
  from: string;
  to: string;
  locale?: Lang;
}

export interface PropertyReport {
  id: string;
  reference: string;
  title: string;
  price: number | null;
  websiteViews: number;
  contactClicks: number;
  enquiries: number;
  viewings: { date: string; visitors: number; outcomes: Record<string, number>; ratings: number[]; comments: string[] }[];
  offers: { date: string; amount: number; party: string; status: string }[];
  priceChanges: { date: string; oldPrice: number | null; newPrice: number | null }[];
}

const T = {
  en: {
    subject: (from: string, to: string) => `Your property report, ${from} to ${to}`,
    hello: (name: string) => `Hello ${name},`,
    intro: (from: string, to: string) => `Here is how your property did between ${from} and ${to}.`,
    views: 'Views on our website',
    clicks: 'Visitors who called, emailed or sent a WhatsApp',
    enquiries: 'Enquiries through the website',
    viewings: 'Viewings',
    visitors: (n: number) => `${n} ${n === 1 ? 'visitor' : 'visitors'}`,
    rating: 'average rating',
    feedback: 'Feedback',
    offers: 'Offers',
    noOffers: 'No offers in this period.',
    noViewings: 'No viewings in this period.',
    price: 'Price changes',
    priceSet: 'price set at',
    outcomes: { interested: 'interested', second_visit: 'second visit', offer: 'will make an offer', not_interested: 'not interested', no_show: 'did not come' } as Record<string, string>,
    party: { buyer: 'from a buyer', seller: 'your counter-offer' } as Record<string, string>,
    status: { open: 'open', accepted: 'accepted', rejected: 'rejected', superseded: 'replaced by a newer offer' } as Record<string, string>,
    bye: 'Any questions? Just reply to this email.',
  },
  es: {
    subject: (from: string, to: string) => `Informe de su propiedad, del ${from} al ${to}`,
    hello: (name: string) => `Hola ${name}:`,
    intro: (from: string, to: string) => `Este es el resumen de su propiedad entre el ${from} y el ${to}.`,
    views: 'Visitas en nuestra web',
    clicks: 'Interesados que llamaron, escribieron o enviaron un WhatsApp',
    enquiries: 'Consultas recibidas por la web',
    viewings: 'Visitas a la propiedad',
    visitors: (n: number) => `${n} ${n === 1 ? 'visitante' : 'visitantes'}`,
    rating: 'valoración media',
    feedback: 'Comentarios',
    offers: 'Ofertas',
    noOffers: 'No hubo ofertas en este periodo.',
    noViewings: 'No hubo visitas en este periodo.',
    price: 'Cambios de precio',
    priceSet: 'precio fijado en',
    outcomes: { interested: 'interesado', second_visit: 'segunda visita', offer: 'hará una oferta', not_interested: 'no interesado', no_show: 'no se presentó' } as Record<string, string>,
    party: { buyer: 'de un comprador', seller: 'su contraoferta' } as Record<string, string>,
    status: { open: 'abierta', accepted: 'aceptada', rejected: 'rechazada', superseded: 'sustituida por otra' } as Record<string, string>,
    bye: '¿Alguna pregunta? Responda a este correo.',
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const money = (n: number | null | undefined, lang: Lang) => (n == null ? '-' : new Intl.NumberFormat(lang === 'es' ? 'es-ES' : 'en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean }).format(n));
const day = /^\d{4}-\d{2}-\d{2}$/;
/** "18 de diciembre de 2026" or "18 December 2026": the report goes to clients, so no ISO dates. */
const dt = (ymd: string, lang: Lang) =>
  day.test(ymd) ? new Intl.DateTimeFormat(lang === 'es' ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`)) : ymd;
/** A price change as a sentence; a first price has no "before". */
const priceLine = (c: { date: string; oldPrice: number | null; newPrice: number | null }, lang: Lang) =>
  c.oldPrice == null ? `${dt(c.date, lang)}: ${T[lang].priceSet} ${money(c.newPrice, lang)}` : `${dt(c.date, lang)}: ${money(c.oldPrice, lang)} → ${money(c.newPrice, lang)}`;

/**
 * The owner report (brief: "Owner report"): views, enquiries, viewings with their feedback, offers and
 * price changes for one period. Buyers stay anonymous: no names, only counts, ratings and comments.
 */
@Injectable()
export class OwnerReportService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly contacts: ContactsService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  async build(auth: AuthState, ownerId: string, q: OwnerReportQuery) {
    if (!day.test(q.from) || !day.test(q.to) || q.from > q.to) throw new BadRequestException({ code: 'VALIDATION', message: 'Choose a period.' });
    const { r } = await this.contacts.authorize('owner', auth, ownerId, 'view');
    const owner = r as unknown as { firstName: string; lastName: string; email: string | null; preferredLanguage: string | null };
    const links = await this.db.getRepository(OwnerProperty).find({ where: { ownerId, ...(q.propertyId ? { propertyId: q.propertyId } : {}) } });
    if (q.propertyId && !links.length) throw new BadRequestException({ code: 'VALIDATION', message: 'That property is not linked to this owner.' });
    const ids = links.map((l) => l.propertyId);
    const agency = await this.settings.getAgency();
    const lang: Lang = q.locale ?? (owner.preferredLanguage === 'en' ? 'en' : owner.preferredLanguage === 'es' ? 'es' : agency.defaultLocale);
    const from = new Date(`${q.from}T00:00:00Z`);
    const to = new Date(new Date(`${q.to}T00:00:00Z`).getTime() + 86_400_000 - 1);
    const showOffers = canDoAny(auth.access, 'deal', 'view');
    const properties: PropertyReport[] = [];
    const rows = ids.length ? await this.db.getRepository(Property).find({ where: { id: In(ids) }, order: { reference: 'ASC' } }) : [];
    for (const p of rows) {
      const [events, enquiries, viewings, changes] = await Promise.all([
        this.db.getRepository(WebsiteEvent).find({ where: { propertyId: p.id, at: Between(from, to) }, select: { id: true, type: true } }),
        this.db.getRepository(WebsiteSubmission).count({ where: { propertyId: p.id, receivedAt: Between(from, to) } }),
        this.db.getRepository(CalendarEvent).find({ where: { propertyId: p.id, type: VIEWING_EVENT_TYPE, startAt: Between(from, to) }, order: { startAt: 'ASC' } }),
        this.db.getRepository(PropertyPriceChange).find({ where: { propertyId: p.id, changedAt: Between(from, to) }, order: { changedAt: 'ASC' } }),
      ]);
      let offers: PropertyReport['offers'] = [];
      if (showOffers) {
        const deals = await this.db.getRepository(Deal).find({ where: { propertyId: p.id }, select: { id: true } });
        if (deals.length) {
          const rowsO = await this.db.getRepository(DealOffer).find({ where: { dealId: In(deals.map((d) => d.id)), offeredAt: Between(from, to) }, order: { offeredAt: 'ASC' } });
          offers = rowsO.map((o) => ({ date: ymdInZone(o.offeredAt, agency.timeZone), amount: o.amount, party: o.party, status: o.status }));
        }
      }
      properties.push({
        id: p.id,
        reference: p.reference,
        title: (lang === 'es' ? p.titleEs || p.titleEn : p.titleEn || p.titleEs) || p.reference,
        price: p.price,
        websiteViews: events.filter((e) => e.type === 'listing_view').length,
        contactClicks: events.filter((e) => e.type !== 'listing_view').length,
        enquiries,
        viewings: viewings
          .filter((v) => v.status !== 'cancelled')
          .map((v) => {
            const report: ViewingReportEntry[] = v.report ?? [];
            const outcomes: Record<string, number> = {};
            for (const r of report) outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
            return {
              date: ymdInZone(v.startAt, agency.timeZone),
              visitors: report.length || v.buyerIds.length,
              outcomes,
              ratings: report.map((r) => r.rating).filter((x): x is number => typeof x === 'number'),
              comments: report.map((r) => r.comment?.trim() ?? '').filter(Boolean),
            };
          }),
        offers,
        priceChanges: changes.map((c) => ({ date: ymdInZone(c.changedAt, agency.timeZone), oldPrice: c.oldPrice, newPrice: c.newPrice })),
      });
    }
    const name = [owner.firstName, owner.lastName].filter(Boolean).join(' ').trim();
    const agent = await this.db.getRepository(User).findOne({ where: { id: auth.user.id } });
    const agentName = agent ? `${agent.firstName} ${agent.lastName}`.trim() : '';
    const { html, text, subject } = this.render(lang, name || owner.firstName, q, properties, agency.agencyName, agentName, showOffers);
    return { ownerId, ownerName: name, email: owner.email, locale: lang, offersShown: showOffers, from: q.from, to: q.to, properties, subject, html, text };
  }

  async send(auth: AuthState, ownerId: string, q: OwnerReportQuery & { note?: string }, meta: RequestMeta) {
    await this.contacts.authorize('owner', auth, ownerId, 'edit');
    const report = await this.build(auth, ownerId, q);
    if (!report.email) throw new BadRequestException({ code: 'VALIDATION', message: 'This owner has no email address.', fields: ['email'] });
    if (!report.properties.length) throw new BadRequestException({ code: 'VALIDATION', message: 'This owner has no linked property to report on.' });
    const note = q.note?.trim();
    const html = note ? report.html.replace('<!--note-->', `<p>${esc(note).replace(/\n/g, '<br>')}</p>`) : report.html;
    const text = note ? `${note}\n\n${report.text}` : report.text;
    const result = await this.mail.send({ to: report.email, subject: report.subject, text, html, replyTo: auth.user.email });
    if (!result.ok) throw new BadRequestException({ code: 'MAIL_FAILED', message: 'The email could not be sent. Try again in a moment.' });
    await this.contacts.addActivity(this.db.manager, 'owner', ownerId, 'owner_report', auth.user.id, report.subject, { from: q.from, to: q.to, propertyIds: report.properties.map((p) => p.id) });
    await this.audit.log({ userId: auth.user.id, action: 'owner.report_sent', objectKey: 'owner', recordId: ownerId, summary: `${q.from} → ${q.to}`, meta });
    return { sent: true, to: report.email };
  }

  private render(lang: Lang, name: string, q: OwnerReportQuery, props: PropertyReport[], agencyName: string, agentName: string, showOffers: boolean) {
    const t = T[lang];
    const subject = t.subject(dt(q.from, lang), dt(q.to, lang));
    const lines: string[] = [t.hello(name), '', t.intro(dt(q.from, lang), dt(q.to, lang)), ''];
    const parts: string[] = [];
    for (const p of props) {
      const avg = (r: number[]) => (r.length ? (r.reduce((a, b) => a + b, 0) / r.length).toFixed(1) : null);
      const all = p.viewings.flatMap((v) => v.ratings);
      lines.push(`${p.reference} · ${p.title} (${money(p.price, lang)})`);
      lines.push(`- ${t.views}: ${p.websiteViews}`, `- ${t.clicks}: ${p.contactClicks}`, `- ${t.enquiries}: ${p.enquiries}`, `- ${t.viewings}: ${p.viewings.length}${avg(all) ? ` (${t.rating} ${avg(all)}/5)` : ''}`);
      for (const v of p.viewings) {
        const out = Object.entries(v.outcomes).map(([k, n]) => `${n} ${t.outcomes[k] ?? k}`).join(', ');
        lines.push(`  ${dt(v.date, lang)}: ${t.visitors(v.visitors)}${out ? `, ${out}` : ''}`);
        for (const c of v.comments) lines.push(`    "${c}"`);
      }
      if (p.offers.length) {
        lines.push(`- ${t.offers}:`);
        for (const o of p.offers) lines.push(`  ${dt(o.date, lang)}: ${money(o.amount, lang)} ${t.party[o.party] ?? ''} (${t.status[o.status] ?? o.status})`);
      }
      for (const c of p.priceChanges) lines.push(`- ${t.price}: ${priceLine(c, lang)}`);
      lines.push('');

      const viewings = p.viewings.length
        ? `<ul>${p.viewings
            .map((v) => {
              const out = Object.entries(v.outcomes).map(([k, n]) => `${n} ${esc(t.outcomes[k] ?? k)}`).join(', ');
              const comments = v.comments.map((c) => `<li style="color:#555">&ldquo;${esc(c)}&rdquo;</li>`).join('');
              return `<li>${esc(dt(v.date, lang))}: ${esc(t.visitors(v.visitors))}${out ? `, ${out}` : ''}${comments ? `<ul>${comments}</ul>` : ''}</li>`;
            })
            .join('')}</ul>`
        : `<p style="color:#777">${esc(t.noViewings)}</p>`;
      const offers = p.offers.length
        ? `<ul>${p.offers.map((o) => `<li>${esc(dt(o.date, lang))}: <strong>${esc(money(o.amount, lang))}</strong> ${esc(t.party[o.party] ?? '')} (${esc(t.status[o.status] ?? o.status)})</li>`).join('')}</ul>`
        : `<p style="color:#777">${esc(t.noOffers)}</p>`;
      const prices = p.priceChanges.length
        ? `<h3 style="font-size:15px;margin:16px 0 4px">${esc(t.price)}</h3><ul>${p.priceChanges.map((c) => `<li>${esc(priceLine(c, lang))}</li>`).join('')}</ul>`
        : '';
      const stat = (label: string, n: number | string) => `<td style="padding:8px 12px;border:1px solid #e5e5e5"><div style="font-size:22px;font-weight:600">${esc(String(n))}</div><div style="font-size:12px;color:#666">${esc(label)}</div></td>`;
      parts.push(`<section style="margin:24px 0;page-break-inside:avoid">
<h2 style="font-size:18px;margin:0 0 4px">${esc(p.reference)} · ${esc(p.title)}</h2>
<p style="margin:0 0 12px;color:#666">${esc(money(p.price, lang))}</p>
<table style="border-collapse:collapse;margin-bottom:12px"><tr>${stat(t.views, p.websiteViews)}${stat(t.clicks, p.contactClicks)}${stat(t.enquiries, p.enquiries)}${stat(t.viewings, p.viewings.length)}${avg(all) ? stat(t.rating, `${avg(all)}/5`) : ''}</tr></table>
<h3 style="font-size:15px;margin:16px 0 4px">${esc(t.viewings)}</h3>${viewings}
${showOffers ? `<h3 style="font-size:15px;margin:16px 0 4px">${esc(t.offers)}</h3>${offers}` : ''}
${prices}
</section>`);
    }
    lines.push(t.bye, '', agentName, agencyName);
    const html = `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><title>${esc(subject)}</title></head>
<body style="font-family:Helvetica,Arial,sans-serif;color:#1a1a1a;max-width:680px;margin:0 auto;padding:24px;line-height:1.45">
<p style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#888;margin:0 0 16px">${esc(agencyName)}</p>
<p>${esc(t.hello(name))}</p><p>${esc(t.intro(dt(q.from, lang), dt(q.to, lang)))}</p><!--note-->
${parts.join('\n')}
<p>${esc(t.bye)}</p><p>${esc(agentName)}<br>${esc(agencyName)}</p>
</body></html>`;
    return { subject, html, text: lines.join('\n') };
  }
}
