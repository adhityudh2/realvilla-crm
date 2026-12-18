import { BadRequestException, ForbiddenException, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  DEAL_DEADLINES,
  Dashboard,
  DateRange,
  DeadlineItem,
  FUNNEL_LABELS,
  FUNNEL_STEPS,
  MONTHLY_SUMMARY_DAY,
  Period,
  SUPER_ADMIN_ROLE_KEY,
  SourceRow,
  StageCount,
  TeamRow,
  UNQUALIFIED_BUYER_STAGES,
  addDaysYmd,
  changePercent,
  commissionBreakdown,
  hasFlag,
  overdueTaskSql,
  periodRange,
  previousRange,
  scopeOf,
  startOfDayInZone,
  ymdInZone,
} from '@realvilla/shared';
import ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import type { AuthState } from '../../common/request-context';
import { env } from '../../config/env';
import { AppSetting, Deal } from '../../entities';
import { MailService } from '../mail/mail.service';
import { SettingsService } from '../settings/settings.service';

/** Who the dashboard is for: the whole agency, one agent picked by a manager, or the person's own records. */
interface View {
  scope: 'agency' | 'own';
  /** Records of this agent only (null: everyone). */
  agentId: string | null;
  showDeals: boolean;
  showCommissions: boolean;
  canExport: boolean;
}

export interface DashboardQuery {
  period?: Period;
  from?: string;
  to?: string;
  agentId?: string;
}

/** Buyer stages past qualification; a buyer counts as qualified once they reached any of them. */
const QUALIFIED_STAGES_SQL = `NOT IN ('new_lead','pending_qualification','lost','on_hold')`;
/** Owner stages that mean the agency won the listing. */
const OWNER_SIGNED_STAGES = ['agreement_signed', 'on_market', 'offer_received', 'reserved', 'sold'];
const SUMMARY_KEY = 'monthly_summary_sent';

const num = (v: unknown) => Number(v ?? 0) || 0;

@Injectable()
export class DashboardService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(DashboardService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
  ) {}

  onApplicationBootstrap() {
    if (env.NODE_ENV === 'test' || !env.BACKGROUND_JOBS) return;
    this.timer = setInterval(() => void this.monthlySummary().catch((e) => this.log.warn(`Monthly summary failed: ${(e as Error).message}`)), 60 * 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** What this person may see, from their role (brief: "Each role sees a dashboard sized to its scope"). */
  viewFor(auth: AuthState, agentId?: string): View {
    const ctx = auth.access;
    // Outside partners such as the financial advisor see no dashboards.
    if (auth.role.isExternal) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role has no dashboard.' });
    const agency = hasFlag(ctx, 'dashboard.agency');
    if (agentId && !agency && agentId !== ctx.userId) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only see your own figures.' });
    const showDeals = scopeOf(ctx, 'deal', 'view') !== 'none';
    return {
      scope: agency ? 'agency' : 'own',
      agentId: agency ? agentId ?? null : ctx.userId,
      showDeals,
      showCommissions: showDeals && ctx.role.fieldGroups.deal?.commission !== 'none',
      canExport: hasFlag(ctx, 'records.bulk_export'),
    };
  }

  async forUser(auth: AuthState, q: DashboardQuery): Promise<Dashboard> {
    return this.build(this.viewFor(auth, q.agentId), q);
  }

  async build(view: View, q: DashboardQuery): Promise<Dashboard> {
    const agency = await this.settings.getAgency();
    const tz = agency.timeZone;
    const today = ymdInZone(new Date(), tz);
    const period = q.period ?? 'month';
    if (period === 'custom' && (!q.from || !q.to)) throw new BadRequestException({ code: 'VALIDATION', message: 'Pick both dates.' });
    const range = periodRange(period, today, { from: q.from, to: q.to });
    const prev = previousRange(period, range);
    const yearRange = periodRange('year', today);
    const A = view.agentId;
    /** "AND <alias>.<col> = agent" when the view is one agent's. */
    const mine = (alias: string, col = 'responsible_user_id') => (A ? ` AND ${alias}.${col} = '${A}'::uuid` : '');
    if (A && !/^[0-9a-f-]{36}$/i.test(A)) throw new BadRequestException({ code: 'VALIDATION', message: 'Unknown agent.' });
    const inDays = (expr: string, r: DateRange) => `(${expr} AT TIME ZONE '${tz.replace(/'/g, '')}')::date BETWEEN '${r.from}' AND '${r.to}'`;

    const stageCounts = async (object: 'buyer' | 'owner'): Promise<{ stages: StageCount[]; active: number }> => {
      const rows: { key: string; label_en: string; label_es: string; color: string; kind: string; count: string }[] = await this.db.query(
        `SELECT s.key, s.label_en, s.label_es, s.color, s.kind, COUNT(c.id) AS count
           FROM pipeline_stage s JOIN pipeline p ON p.id = s.pipeline_id
           LEFT JOIN ${object} c ON c.stage = s.key${mine('c')}
          WHERE p.object_key = $1 AND s.is_active
          GROUP BY s.id ORDER BY s.position`,
        [object],
      );
      return {
        stages: rows.map((r) => ({ key: r.key, label: { en: r.label_en, es: r.label_es }, color: r.color, count: num(r.count) })),
        active: rows.filter((r) => r.kind === 'open').reduce((s, r) => s + num(r.count), 0),
      };
    };
    const count = async (sql: string) => num((await this.db.query(sql))[0]?.n);
    const compared = async (sqlFor: (r: DateRange) => string) => ({ value: await count(sqlFor(range)), previous: await count(sqlFor(prev)) });

    // ----- buyers, owners, properties
    const buyers = await stageCounts('buyer');
    const owners = await stageCounts('owner');
    const newBuyers = await compared((r) => `SELECT COUNT(*) n FROM buyer b WHERE ${inDays('b.created_at', r)}${mine('b')}`);
    const agreementsExpiring = await count(
      `SELECT COUNT(*) n FROM owner o WHERE o.exclusivity_expires_at BETWEEN '${today}' AND '${addDaysYmd(today, 30)}'${mine('o')}`,
    );
    const propStatus = async (status: string) => count(`SELECT COUNT(*) n FROM property p WHERE p.status = '${status}'${mine('p')}`);
    const sold = await compared((r) => `SELECT COUNT(*) n FROM property p WHERE p.status = 'sold' AND ${inDays('p.status_changed_at', r)}${mine('p')}`);
    const newListings = await compared((r) => `SELECT COUNT(*) n FROM property p WHERE ${inDays('p.created_at', r)}${mine('p')}`);

    // ----- deals
    let deals: Dashboard['deals'] = null;
    if (view.showDeals) {
      const open = `d.stage NOT IN ('completed','fallen_through')`;
      const pendingOffers = await count(
        `SELECT COUNT(*) n FROM deal_offer o JOIN deal d ON d.id = o.deal_id WHERE o.status = 'open' AND ${open}${mine('d')}`,
      );
      const inProgress = await count(`SELECT COUNT(*) n FROM deal d WHERE ${open}${mine('d')}`);
      const completed = await compared((r) => `SELECT COUNT(*) n FROM deal d WHERE d.stage = 'completed' AND d.deed_date BETWEEN '${r.from}' AND '${r.to}'${mine('d')}`);
      const rows: Record<string, unknown>[] = await this.db.query(
        `SELECT d.id, d.title, d.stage, d.offer_expires_at, d.completion_deadline, d.appraisal_date, d.financing_deadline, d.notary_at
           FROM deal d WHERE ${open}${mine('d')}`,
      );
      const col: Record<string, string> = {
        offerExpiresAt: 'offer_expires_at',
        completionDeadline: 'completion_deadline',
        appraisalDate: 'appraisal_date',
        financingDeadline: 'financing_deadline',
        notaryAt: 'notary_at',
      };
      const deadlines: DeadlineItem[] = [];
      for (const r of rows) {
        let next: DeadlineItem | null = null;
        for (const d of DEAL_DEADLINES) {
          const v = r[col[d.field]];
          if (!v) continue;
          const date = v instanceof Date ? ymdInZone(v, tz) : String(v).slice(0, 10);
          if (date < today) continue;
          if (!next || date < next.date) next = { dealId: String(r.id), title: String(r.title), stage: String(r.stage), field: d.field, label: d.label, date };
        }
        if (next) deadlines.push(next);
      }
      deadlines.sort((a, b) => a.date.localeCompare(b.date));
      deals = { pendingOffers, inProgress, completed, deadlines: deadlines.slice(0, 8) };
    }

    // ----- commissions: the agency's net, or one agent's share of it
    let commissions: Dashboard['commissions'] = null;
    let shares = new Map<string, number>();
    if (view.showDeals) {
      const all = await this.db.getRepository(Deal).createQueryBuilder('d').where(`d.stage != 'fallen_through'`).getMany();
      const forView = (d: Deal) => {
        const b = commissionBreakdown({ ...d, price: d.finalPrice ?? d.agreedPrice ?? d.offerAmount });
        if (!A) return b.net;
        return b.lines.filter((l) => l.userId === A).reduce((s, l) => s + l.amount, 0);
      };
      const sum = (pick: (d: Deal) => boolean) => Math.round(all.filter(pick).reduce((s, d) => s + forView(d), 0));
      const between = (v: string | null, r: DateRange) => !!v && v >= r.from && v <= r.to;
      if (view.showCommissions) {
        commissions = {
          expected: sum((d) => d.commissionStatus === 'expected'),
          invoiced: sum((d) => d.commissionStatus === 'invoiced'),
          received: { value: sum((d) => d.commissionStatus === 'received' && between(d.receivedAt, range)), previous: sum((d) => d.commissionStatus === 'received' && between(d.receivedAt, prev)) },
          receivedYear: sum((d) => d.commissionStatus === 'received' && between(d.receivedAt, yearRange)),
          mineOnly: !!A,
        };
      }
      // Each agent's share of commission received in the period, for the team table.
      shares = new Map();
      for (const d of all) {
        if (d.commissionStatus !== 'received' || !between(d.receivedAt, range)) continue;
        for (const l of commissionBreakdown({ ...d, price: d.finalPrice ?? d.agreedPrice ?? d.offerAmount }).lines) {
          if (l.userId) shares.set(l.userId, (shares.get(l.userId) ?? 0) + l.amount);
        }
      }
    }

    // ----- conversion funnel: buyers who arrived in the period, and how far each got
    const cohort = `FROM buyer b WHERE ${inDays('b.created_at', range)}${mine('b')}`;
    const f = (await this.db.query(
      `SELECT COUNT(*) AS lead,
        COUNT(*) FILTER (WHERE b.stage ${QUALIFIED_STAGES_SQL} OR EXISTS (
          SELECT 1 FROM activity a WHERE a.object_key = 'buyer' AND a.record_id = b.id AND a.type = 'stage_changed' AND a.meta->>'to' ${QUALIFIED_STAGES_SQL})) AS qualified,
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM calendar_event e WHERE e.type = 'viewing' AND e.status <> 'cancelled' AND e.buyer_ids ? b.id::text)) AS viewing,
        COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM deal d WHERE d.buyer_id = b.id)) AS offer,
        COUNT(*) FILTER (WHERE b.stage = 'purchased' OR EXISTS (SELECT 1 FROM deal d WHERE d.buyer_id = b.id AND d.stage = 'completed')) AS purchase
       ${cohort}`,
    ))[0] as Record<string, string>;
    // Each step counts only people who also made the steps before it, so the bars never grow.
    let carry = Infinity;
    const funnel = FUNNEL_STEPS.map((step) => {
      carry = Math.min(carry, num(f[step]));
      return { step, count: carry };
    });

    // ----- lead sources: buyers and owners who arrived in the period
    const srcRows: { source: string; leads: string; converted: string }[] = await this.db.query(
      `SELECT source, COUNT(*) AS leads, COUNT(*) FILTER (WHERE converted) AS converted FROM (
         SELECT COALESCE(b.lead_source, 'unknown') AS source,
                (b.stage ${QUALIFIED_STAGES_SQL} OR EXISTS (SELECT 1 FROM deal d WHERE d.buyer_id = b.id)) AS converted
           FROM buyer b WHERE ${inDays('b.created_at', range)}${mine('b')}
         UNION ALL
         SELECT COALESCE(o.lead_source, 'unknown'), o.stage = ANY($1)
           FROM owner o WHERE ${inDays('o.created_at', range)}${mine('o')}
       ) x GROUP BY source ORDER BY COUNT(*) DESC`,
      [OWNER_SIGNED_STAGES],
    );
    const labels: { key: string; label_en: string; label_es: string }[] = await this.db.query(
      `SELECT i.key, i.label_en, i.label_es FROM option_list_item i JOIN option_list l ON l.id = i.list_id WHERE l.key = 'lead_sources'`,
    );
    const labelOf = new Map(labels.map((l) => [l.key, { en: l.label_en, es: l.label_es }]));
    const sources: SourceRow[] = srcRows.map((r) => ({
      source: r.source,
      label: labelOf.get(r.source) ?? (r.source === 'unknown' ? { en: 'Not recorded', es: 'Sin indicar' } : { en: r.source, es: r.source }),
      leads: num(r.leads),
      converted: num(r.converted),
    }));

    // ----- needs attention
    const hours = agency.uncontactedLeadHours;
    // Same rule as the Tasks page: an all-day task is overdue from the next day, in the agency's zone.
    const startToday = startOfDayInZone(ymdInZone(new Date(), agency.timeZone), agency.timeZone).toISOString();
    const overdueSql = (a: string) => overdueTaskSql(a).replace(':startToday', `'${startToday}'::timestamptz`).replace(':now', 'now()');
    const overdueTasks = await count(`SELECT COUNT(*) n FROM task t WHERE ${overdueSql('t')}${mine('t', 'assignee_id')}`);
    const uncontacted = await count(
      `SELECT COUNT(*) n FROM (
         SELECT b.id FROM buyer b WHERE b.contacted_at IS NULL AND b.stage = 'new_lead' AND b.created_at < now() - interval '${num(hours)} hours'${mine('b')}
         UNION ALL
         SELECT o.id FROM owner o WHERE o.contacted_at IS NULL AND o.stage = 'new_lead' AND o.created_at < now() - interval '${num(hours)} hours'${mine('o')}
       ) x`,
    );
    const noViewings = await count(
      `SELECT COUNT(*) n FROM property p WHERE p.status = 'available' AND COALESCE(p.status_changed_at, p.created_at) < now() - interval '30 days'
         AND NOT EXISTS (SELECT 1 FROM calendar_event e WHERE e.property_id = p.id AND e.type = 'viewing' AND e.status <> 'cancelled' AND e.start_at > now() - interval '30 days')${mine('p')}`,
    );
    const docScope = A
      ? ` AND ((d.object_key = 'buyer' AND EXISTS (SELECT 1 FROM buyer x WHERE x.id = d.record_id AND x.responsible_user_id = '${A}'))
          OR (d.object_key = 'owner' AND EXISTS (SELECT 1 FROM owner x WHERE x.id = d.record_id AND x.responsible_user_id = '${A}'))
          OR (d.object_key = 'property' AND EXISTS (SELECT 1 FROM property x WHERE x.id = d.record_id AND x.responsible_user_id = '${A}'))
          OR (d.object_key = 'deal' AND EXISTS (SELECT 1 FROM deal x WHERE x.id = d.record_id AND x.responsible_user_id = '${A}')))`
      : '';
    const expiringDocuments = await count(
      `SELECT COUNT(*) n FROM document d WHERE d.expires_at BETWEEN '${today}' AND '${addDaysYmd(today, 30)}'${docScope}`,
    );

    // ----- team (agency view of everyone only)
    let team: TeamRow[] | null = null;
    if (view.scope === 'agency' && !A) {
      const rows: Record<string, string>[] = await this.db.query(
        `SELECT u.id, u.first_name, u.last_name, u.avatar_color,
           (SELECT COUNT(*) FROM buyer b WHERE b.responsible_user_id = u.id AND ${inDays('b.created_at', range)})
             + (SELECT COUNT(*) FROM owner o WHERE o.responsible_user_id = u.id AND ${inDays('o.created_at', range)}) AS new_leads,
           (SELECT COUNT(*) FROM task t WHERE t.assignee_id = u.id AND ${overdueSql('t')}) AS overdue,
           (SELECT COUNT(*) FROM calendar_event e WHERE e.user_id = u.id AND e.type = 'viewing' AND e.status <> 'cancelled' AND ${inDays('e.start_at', range)}) AS viewings,
           (SELECT COUNT(*) FROM deal_offer o JOIN deal d ON d.id = o.deal_id WHERE d.responsible_user_id = u.id AND ${inDays('o.offered_at', range)}) AS offers,
           (SELECT COUNT(*) FROM deal d WHERE d.responsible_user_id = u.id AND d.stage = 'completed' AND d.deed_date BETWEEN '${range.from}' AND '${range.to}') AS deals
         FROM "user" u JOIN role r ON r.id = u.role_id
         WHERE u.status = 'active' AND NOT r.is_external
         ORDER BY u.first_name, u.last_name`,
      );
      team = rows.map((r) => ({
        userId: r.id,
        name: `${r.first_name} ${r.last_name}`.trim(),
        avatarColor: r.avatar_color ?? 'blue',
        newLeads: num(r.new_leads),
        overdueTasks: num(r.overdue),
        viewings: num(r.viewings),
        offers: num(r.offers),
        deals: num(r.deals),
        commission: view.showCommissions ? Math.round(shares.get(r.id) ?? 0) : 0,
      }));
    }

    return {
      scope: view.scope,
      agentId: view.scope === 'agency' ? A : null,
      period,
      range,
      previousRange: prev,
      canExport: view.canExport,
      buyers: { stages: buyers.stages, active: buyers.active, newInPeriod: newBuyers },
      owners: { stages: owners.stages, active: owners.active, agreementsExpiring },
      properties: { available: await propStatus('available'), reserved: await propStatus('reserved'), sold, newListings },
      deals,
      commissions,
      funnel,
      team,
      sources,
      attention: { overdueTasks, uncontactedLeads: uncontacted, listingsWithoutViewings: noViewings, expiringDocuments },
    };
  }

  /** The dashboard as an Excel workbook (brief: "Export to Excel or PDF, for roles allowed to export"). */
  async excel(auth: AuthState, q: DashboardQuery, locale: 'en' | 'es') {
    const view = this.viewFor(auth, q.agentId);
    if (!view.canExport) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot export.' });
    const d = await this.build(view, q);
    const t = (en: string, es: string) => (locale === 'es' ? es : en);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'REALVILLA CRM';
    const head = (ws: ExcelJS.Worksheet) => {
      ws.getRow(1).font = { bold: true };
      ws.columns.forEach((c) => (c.width = Math.max(14, c.width ?? 0)));
    };
    const summary = wb.addWorksheet(t('Summary', 'Resumen'));
    summary.columns = [{ header: t('Figure', 'Dato'), key: 'k', width: 42 }, { header: `${d.range.from} – ${d.range.to}`, key: 'v' }, { header: `${d.previousRange.from} – ${d.previousRange.to}`, key: 'p' }];
    const row = (k: string, v: number | string, p: number | string = '') => summary.addRow({ k, v, p });
    row(t('Active buyers', 'Compradores activos'), d.buyers.active);
    row(t('New buyers', 'Compradores nuevos'), d.buyers.newInPeriod.value, d.buyers.newInPeriod.previous);
    row(t('Active owners', 'Propietarios activos'), d.owners.active);
    row(t('Agreements expiring in 30 days', 'Acuerdos que vencen en 30 días'), d.owners.agreementsExpiring);
    row(t('Available properties', 'Inmuebles disponibles'), d.properties.available);
    row(t('Reserved properties', 'Inmuebles reservados'), d.properties.reserved);
    row(t('Properties sold', 'Inmuebles vendidos'), d.properties.sold.value, d.properties.sold.previous);
    row(t('New listings', 'Captaciones nuevas'), d.properties.newListings.value, d.properties.newListings.previous);
    if (d.deals) {
      row(t('Pending offers', 'Ofertas pendientes'), d.deals.pendingOffers);
      row(t('Deals in progress', 'Operaciones en curso'), d.deals.inProgress);
      row(t('Deals completed', 'Operaciones cerradas'), d.deals.completed.value, d.deals.completed.previous);
    }
    if (d.commissions) {
      row(t('Commission expected (€)', 'Comisión prevista (€)'), d.commissions.expected);
      row(t('Commission invoiced (€)', 'Comisión facturada (€)'), d.commissions.invoiced);
      row(t('Commission received (€)', 'Comisión cobrada (€)'), d.commissions.received.value, d.commissions.received.previous);
      row(t('Commission received this year (€)', 'Comisión cobrada este año (€)'), d.commissions.receivedYear);
    }
    row(t('Overdue tasks', 'Tareas vencidas'), d.attention.overdueTasks);
    row(t('Uncontacted leads', 'Leads sin contactar'), d.attention.uncontactedLeads);
    row(t('Listings with no viewings in 30 days', 'Inmuebles sin visitas en 30 días'), d.attention.listingsWithoutViewings);
    row(t('Documents expiring in 30 days', 'Documentos que caducan en 30 días'), d.attention.expiringDocuments);
    head(summary);

    const funnel = wb.addWorksheet(t('Conversion', 'Conversión'));
    funnel.columns = [{ header: t('Step', 'Paso'), key: 's', width: 20 }, { header: t('Buyers', 'Compradores'), key: 'n' }, { header: t('Of leads', 'De los leads'), key: 'p' }];
    const leads = d.funnel[0]?.count ?? 0;
    for (const s of d.funnel) funnel.addRow({ s: t(FUNNEL_LABELS[s.step].en, FUNNEL_LABELS[s.step].es), n: s.count, p: leads ? `${Math.round((s.count / leads) * 100)}%` : '' });
    head(funnel);

    const sources = wb.addWorksheet(t('Lead sources', 'Orígenes'));
    sources.columns = [{ header: t('Source', 'Origen'), key: 's', width: 34 }, { header: 'Leads', key: 'l' }, { header: t('Converted', 'Convertidos'), key: 'c' }];
    for (const s of d.sources) sources.addRow({ s: t(s.label.en, s.label.es), l: s.leads, c: s.converted });
    head(sources);

    if (d.team) {
      const team = wb.addWorksheet(t('Team', 'Equipo'));
      team.columns = [
        { header: t('Agent', 'Agente'), key: 'name', width: 26 },
        { header: t('New leads', 'Leads nuevos'), key: 'newLeads' },
        { header: t('Overdue tasks', 'Tareas vencidas'), key: 'overdueTasks' },
        { header: t('Viewings', 'Visitas'), key: 'viewings' },
        { header: t('Offers', 'Ofertas'), key: 'offers' },
        { header: t('Deals', 'Operaciones'), key: 'deals' },
        ...(d.commissions ? [{ header: t('Commission (€)', 'Comisión (€)'), key: 'commission' }] : []),
      ];
      for (const r of d.team) team.addRow(r);
      head(team);
    }
    if (d.deals?.deadlines.length) {
      const dl = wb.addWorksheet(t('Deadlines', 'Plazos'));
      dl.columns = [{ header: t('Deal', 'Operación'), key: 'title', width: 40 }, { header: t('Next deadline', 'Próximo plazo'), key: 'label', width: 34 }, { header: t('Date', 'Fecha'), key: 'date' }];
      for (const x of d.deals.deadlines) dl.addRow({ title: x.title, label: t(x.label.en, x.label.es), date: x.date });
      head(dl);
    }
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return { buffer, fileName: `realvilla-dashboard-${d.range.from}-${d.range.to}.xlsx` };
  }

  /**
   * The summary of last month, emailed to the Super Admins on the 1st (brief: "Monthly summary email to Luis on the 1st").
   * Runs every hour; sends once a month, from 8:00 in the agency's time zone.
   */
  async monthlySummary(now = new Date()) {
    const agency = await this.settings.getAgency();
    if (!agency.monthlySummaryEmail) return { sent: 0, reason: 'off' as const };
    const today = ymdInZone(now, agency.timeZone);
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: agency.timeZone }).format(now));
    if (Number(today.slice(8, 10)) !== MONTHLY_SUMMARY_DAY || hour < 8) return { sent: 0, reason: 'not_today' as const };
    const month = today.slice(0, 7);
    const settings = this.db.getRepository(AppSetting);
    const last = await settings.findOne({ where: { key: SUMMARY_KEY } });
    if (last?.value === month) return { sent: 0, reason: 'already_sent' as const };
    await settings.save({ key: SUMMARY_KEY, value: month, updatedById: null });
    return this.sendSummary(addDaysYmd(today, -1));
  }

  /** Emails the month that contains `dayInMonth` to every active Super Admin, or only to `onlyUserId`. */
  async sendSummary(dayInMonth: string, onlyUserId?: string) {
    const lastMonth = periodRange('month', dayInMonth);
    const d = await this.build({ scope: 'agency', agentId: null, showDeals: true, showCommissions: true, canExport: false }, { period: 'custom', ...lastMonth });
    const admins: { email: string; first_name: string; locale: 'en' | 'es' }[] = await this.db.query(
      onlyUserId
        ? `SELECT u.email, u.first_name, u.locale FROM "user" u WHERE u.id = $1`
        : `SELECT u.email, u.first_name, u.locale FROM "user" u JOIN role r ON r.id = u.role_id WHERE u.status = 'active' AND r.key = $1`,
      [onlyUserId ?? SUPER_ADMIN_ROLE_KEY],
    );
    const agency = await this.settings.getAgency();
    for (const a of admins) {
      const { subject, text } = summaryText(d, a.locale ?? agency.defaultLocale, a.first_name, agency.agencyName);
      await this.mail.send({ to: a.email, subject, text });
    }
    return { sent: admins.length, reason: 'sent' as const };
  }
}

const money = (n: number, locale: string) => new Intl.NumberFormat(locale === 'es' ? 'es-ES' : 'en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean }).format(n);

/** The plain-text monthly summary. */
export function summaryText(d: Dashboard, locale: 'en' | 'es', firstName: string, agencyName: string) {
  const t = (en: string, es: string) => (locale === 'es' ? es : en);
  const month = new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d.range.from}T12:00:00Z`));
  const vs = (c: { value: number; previous: number }) => {
    const p = changePercent(c);
    return p === null ? '' : ` (${p >= 0 ? '+' : ''}${p}% ${t('on the month before', 'respecto al mes anterior')})`;
  };
  const lines = [
    t(`Hi ${firstName},`, `Hola ${firstName}:`),
    '',
    t(`Here is ${agencyName} in ${month}.`, `Así fue ${agencyName} en ${month}.`),
    '',
    `${t('New buyers', 'Compradores nuevos')}: ${d.buyers.newInPeriod.value}${vs(d.buyers.newInPeriod)}`,
    `${t('Active buyers', 'Compradores activos')}: ${d.buyers.active}`,
    `${t('Active owners', 'Propietarios activos')}: ${d.owners.active}`,
    `${t('New listings', 'Captaciones nuevas')}: ${d.properties.newListings.value}${vs(d.properties.newListings)}`,
    `${t('Properties sold', 'Inmuebles vendidos')}: ${d.properties.sold.value}${vs(d.properties.sold)}`,
  ];
  if (d.deals) lines.push(`${t('Deals completed', 'Operaciones cerradas')}: ${d.deals.completed.value}${vs(d.deals.completed)}`, `${t('Deals in progress', 'Operaciones en curso')}: ${d.deals.inProgress}`);
  if (d.commissions) lines.push(`${t('Commission received', 'Comisión cobrada')}: ${money(d.commissions.received.value, locale)}${vs(d.commissions.received)}`, `${t('Commission received this year', 'Comisión cobrada este año')}: ${money(d.commissions.receivedYear, locale)}`);
  const leads = d.funnel[0]?.count ?? 0;
  const bought = d.funnel[d.funnel.length - 1]?.count ?? 0;
  lines.push('', `${t('Leads', 'Leads')}: ${leads}. ${t('Bought so far', 'Han comprado ya')}: ${bought}.`);
  const top = d.sources[0];
  if (top) lines.push(`${t('Most leads came from', 'La mayoría de leads llegó por')}: ${t(top.label.en, top.label.es)} (${top.leads}).`);
  lines.push(
    '',
    t('Needs attention today:', 'Necesita atención hoy:'),
    `- ${t('Overdue tasks', 'Tareas vencidas')}: ${d.attention.overdueTasks}`,
    `- ${t('Uncontacted leads', 'Leads sin contactar')}: ${d.attention.uncontactedLeads}`,
    `- ${t('Agreements expiring in 30 days', 'Acuerdos que vencen en 30 días')}: ${d.owners.agreementsExpiring}`,
    '',
    t('The full figures are on the dashboard in the CRM.', 'Tienes todas las cifras en el panel del CRM.'),
  );
  return { subject: t(`${agencyName}: summary of ${month}`, `${agencyName}: resumen de ${month}`), text: lines.join('\n') };
}
