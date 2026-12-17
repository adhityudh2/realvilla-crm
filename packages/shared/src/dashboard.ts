/**
 * Dashboards and reports (brief: "Dashboard and reports"): the periods, and what each widget answers.
 */
import { addDaysYmd } from './work';

export const PERIODS = ['month', 'quarter', 'year', 'custom'] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_LABELS: Record<Period, { en: string; es: string }> = {
  month: { en: 'This month', es: 'Este mes' },
  quarter: { en: 'This quarter', es: 'Este trimestre' },
  year: { en: 'This year', es: 'Este año' },
  custom: { en: 'Dates', es: 'Fechas' },
};

export interface DateRange {
  /** First day, inclusive. */
  from: string;
  /** Last day, inclusive. */
  to: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The days of a period that contains `today` (a YYYY-MM-DD in the agency's zone). */
export function periodRange(period: Period, today: string, custom?: Partial<DateRange>): DateRange {
  const [y, m] = today.split('-').map(Number) as [number, number, number];
  if (period === 'custom' && custom?.from && custom?.to) return custom.from <= custom.to ? { from: custom.from, to: custom.to } : { from: custom.to, to: custom.from };
  if (period === 'year') return { from: ymd(y, 1, 1), to: ymd(y, 12, 31) };
  if (period === 'quarter') {
    const q = Math.floor((m - 1) / 3) * 3 + 1;
    return { from: ymd(y, q, 1), to: ymd(y, q + 2, lastDay(y, q + 2)) };
  }
  return { from: ymd(y, m, 1), to: ymd(y, m, lastDay(y, m)) };
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** The period before, of the same kind: the month, quarter or year before, or the same number of days just before. */
export function previousRange(period: Period, range: DateRange): DateRange {
  const [y, m] = range.from.split('-').map(Number) as [number, number, number];
  if (period === 'year') return { from: ymd(y - 1, 1, 1), to: ymd(y - 1, 12, 31) };
  if (period === 'month' || period === 'quarter') {
    const months = period === 'month' ? 1 : 3;
    let pm = m - months;
    let py = y;
    if (pm < 1) {
      pm += 12;
      py -= 1;
    }
    const endM = pm + months - 1;
    return { from: ymd(py, pm, 1), to: ymd(py, endM, lastDay(py, endM)) };
  }
  const length = daysBetween(range.from, range.to) + 1;
  return { from: addDaysYmd(range.from, -length), to: addDaysYmd(range.from, -1) };
}

/** A figure for this period, the period before, and the change. */
export interface Compared {
  value: number;
  previous: number;
}

export const changePercent = (c: Compared): number | null => (c.previous ? Math.round(((c.value - c.previous) / c.previous) * 100) : null);

/** The steps of the buyer funnel, in order. */
export const FUNNEL_STEPS = ['lead', 'qualified', 'viewing', 'offer', 'purchase'] as const;
export type FunnelStep = (typeof FUNNEL_STEPS)[number];
export const FUNNEL_LABELS: Record<FunnelStep, { en: string; es: string }> = {
  lead: { en: 'Leads', es: 'Leads' },
  qualified: { en: 'Qualified', es: 'Cualificados' },
  viewing: { en: 'Viewing', es: 'Visita' },
  offer: { en: 'Offer', es: 'Oferta' },
  purchase: { en: 'Purchase', es: 'Compra' },
};
/** Buyer stages that come before "qualified" in the standard pipeline. */
export const UNQUALIFIED_BUYER_STAGES = ['new_lead', 'pending_qualification'];

export interface StageCount {
  key: string;
  label: { en: string; es: string };
  color: string;
  count: number;
}

export interface DeadlineItem {
  dealId: string;
  title: string;
  stage: string;
  field: string;
  label: { en: string; es: string };
  date: string;
}

export interface TeamRow {
  userId: string;
  name: string;
  avatarColor: string;
  newLeads: number;
  overdueTasks: number;
  viewings: number;
  offers: number;
  deals: number;
  commission: number;
}

export interface SourceRow {
  source: string;
  label: { en: string; es: string };
  leads: number;
  converted: number;
}

export interface Dashboard {
  /** agency: the whole agency (or one agent picked from it); own: only the person's own records. */
  scope: 'agency' | 'own';
  agentId: string | null;
  period: Period;
  range: DateRange;
  previousRange: DateRange;
  canExport: boolean;
  buyers: { stages: StageCount[]; active: number; newInPeriod: Compared };
  owners: { stages: StageCount[]; active: number; agreementsExpiring: number };
  properties: { available: number; reserved: number; sold: Compared; newListings: Compared };
  deals: { pendingOffers: number; inProgress: number; completed: Compared; deadlines: DeadlineItem[] } | null;
  commissions: { expected: number; invoiced: number; received: Compared; receivedYear: number; mineOnly: boolean } | null;
  funnel: { step: FunnelStep; count: number }[];
  team: TeamRow[] | null;
  sources: SourceRow[];
  attention: { overdueTasks: number; uncontactedLeads: number; listingsWithoutViewings: number; expiringDocuments: number };
}

export const MONTHLY_SUMMARY_DAY = 1;
