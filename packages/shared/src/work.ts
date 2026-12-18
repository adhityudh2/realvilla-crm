/**
 * Daily work (brief: "Calendar, tasks and follow-ups", "Matching").
 */

// ---------- calendar ----------

/** Appointment types are the "event_types" list; these keys have behaviour attached. */
export const VIEWING_EVENT_TYPE = 'viewing';

export const EVENT_STATUSES = ['scheduled', 'done', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/** What came of a viewing, per buyer. */
export const VIEWING_OUTCOMES = ['interested', 'second_visit', 'offer', 'not_interested', 'no_show'] as const;
export type ViewingOutcome = (typeof VIEWING_OUTCOMES)[number];

export interface ViewingReportEntry {
  buyerId: string;
  outcome: ViewingOutcome;
  /** 1 (poor) to 5 (excellent), optional. */
  rating?: number | null;
  comment?: string;
}

// ---------- tasks ----------

export const TASK_PRIORITIES = ['low', 'normal', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = ['open', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_RECURRENCES = ['none', 'daily', 'weekly', 'monthly'] as const;
export type TaskRecurrence = (typeof TASK_RECURRENCES)[number];

/** Records a task or an appointment can be linked to. */
export const WORK_LINK_OBJECTS = ['buyer', 'owner', 'property', 'deal'] as const;
export type WorkLinkObject = (typeof WORK_LINK_OBJECTS)[number];

// ---------- matching ----------

/** What happened between a buyer and one of our properties. Rejected ones are hidden from the buyer's matches. */
export const MATCH_STATES = ['sent', 'viewed', 'interested', 'rejected'] as const;
export type MatchState = (typeof MATCH_STATES)[number];

/** The parts of a buyer's search a match is checked on. Feature keys are SEARCH_FEATURES. */
export type MatchCriterion = 'location' | 'type' | 'bedrooms' | 'bathrooms' | 'area' | 'price' | 'operation' | string;

// ---------- automatic follow-ups ----------

export interface AutomationSettings {
  /** Alert when a website lead is not contacted in time (hours are "uncontactedLeadHours"). */
  leadUncontacted: { enabled: boolean };
  /** Owner exclusivity alerts (days are "exclusivityReminderDays"). */
  exclusivityExpiry: { enabled: boolean };
  /** Follow-up task when a buyer has had no contact for a number of days. Per stage, with a default. */
  buyerNoContact: { enabled: boolean; days: number; stageDays: Record<string, number> };
  /** Ask the agent for the viewing report once the viewing has ended. */
  viewingReport: { enabled: boolean };
  /** Task to ask the buyers for feedback a number of days after a viewing. */
  viewingFeedback: { enabled: boolean; days: number };
  /** Alert before an energy certificate or a buyer's mortgage pre-approval expires. */
  documentExpiry: { enabled: boolean; days: number };
  /** Task on the date a buyer was put on hold until. */
  onHoldReturn: { enabled: boolean };
  /** Alert when an available property has had no viewing for a number of days. */
  propertyNoViewing: { enabled: boolean; days: number };
  /** Tell the agents of matching buyers when a property becomes available or its price drops. */
  newListingAlert: { enabled: boolean };
}

export const DEFAULT_AUTOMATIONS: AutomationSettings = {
  leadUncontacted: { enabled: true },
  exclusivityExpiry: { enabled: true },
  buyerNoContact: { enabled: true, days: 14, stageDays: { pending_qualification: 3, qualified: 7, financially_assessed: 7, actively_searching: 7, negotiating: 3 } },
  viewingReport: { enabled: true },
  viewingFeedback: { enabled: true, days: 1 },
  documentExpiry: { enabled: true, days: 30 },
  onHoldReturn: { enabled: true },
  propertyNoViewing: { enabled: true, days: 30 },
  newListingAlert: { enabled: true },
};

export const AUTOMATION_KEYS = Object.keys(DEFAULT_AUTOMATIONS) as (keyof AutomationSettings)[];

/** Merges saved settings over the defaults, so a new automation is on until the admin says otherwise. */
export const withAutomationDefaults = (saved: Partial<AutomationSettings> | undefined | null): AutomationSettings => {
  const out = { ...DEFAULT_AUTOMATIONS } as AutomationSettings;
  for (const key of AUTOMATION_KEYS) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (out as any)[key] = { ...DEFAULT_AUTOMATIONS[key], ...((saved?.[key] as object) ?? {}) };
  }
  return out;
};

// ---------- website links ----------

/** Path of a listing on the website: /en/properties/RV0012 or /es/propiedades/RV0012. */
export const websitePath = (reference: string, locale: string) =>
  `/${locale === 'es' ? 'es/propiedades' : 'en/properties'}/${encodeURIComponent(reference)}`;

// ---------- dates in the agency's time zone ----------

/** YYYY-MM-DD of an instant in a time zone. */
export const ymdInZone = (d: Date, timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** Minutes the zone is ahead of UTC at that instant (Madrid in summer: 120). */
const zoneOffsetMinutes = (d: Date, timeZone: string): number => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
};

/** The instant a day starts (00:00) in a time zone. */
export const startOfDayInZone = (ymd: string, timeZone: string): Date => {
  const [y, m, d] = ymd.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - zoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  t = guess - zoneOffsetMinutes(new Date(t), timeZone) * 60_000;
  return new Date(t);
};

/** Adds whole days to a YYYY-MM-DD date. */
export const addDaysYmd = (ymd: string, days: number): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/** Monday of the week a YYYY-MM-DD date falls in. */
export const weekStartYmd = (ymd: string): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDaysYmd(ymd, -((dow + 6) % 7));
};

/**
 * The one definition of an overdue task, as SQL on a task alias: open, and for an all-day task due before
 * today (in the agency's zone), for a timed task due before now. Bind :startToday and :now.
 */
export const overdueTaskSql = (alias: string) =>
  `(${alias}.status = 'open' AND ((${alias}.due_all_day AND ${alias}.due_at < :startToday) OR (NOT ${alias}.due_all_day AND ${alias}.due_at < :now)))`;
