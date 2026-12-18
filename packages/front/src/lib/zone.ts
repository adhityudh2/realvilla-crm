import { agencyTimeZone } from '../i18n';

/**
 * Wall-clock time in the agency's time zone. Appointments are shown and entered in agency time,
 * so a computer set to another zone (a laptop abroad, a tester in UTC) still sees 10:00 for a 10:00 viewing in Madrid.
 */
export interface WallTime {
  y: number;
  m: number; // 1-12
  d: number;
  h: number;
  min: number;
}

const partsFmt = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = partsFmt.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    partsFmt.set(tz, f);
  }
  return f;
}

export function wallTime(date: Date | string, tz = agencyTimeZone()): WallTime {
  const parts = fmt(tz).formatToParts(new Date(date));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: n('year'), m: n('month'), d: n('day'), h: n('hour') % 24, min: n('minute') };
}

/** The instant at which the agency's clock shows this wall time. */
export function fromWallTime(w: WallTime, tz = agencyTimeZone()): Date {
  const target = Date.UTC(w.y, w.m - 1, w.d, w.h, w.min);
  let guess = target;
  // Two passes settle the offset, including on the days clocks change.
  for (let i = 0; i < 2; i++) {
    const seen = wallTime(new Date(guess), tz);
    const shown = Date.UTC(seen.y, seen.m - 1, seen.d, seen.h, seen.min);
    guess += target - shown;
  }
  return new Date(guess);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-12-18" for the agency's day of this instant. */
export const wallYmd = (date: Date | string) => {
  const w = wallTime(date);
  return `${w.y}-${pad(w.m)}-${pad(w.d)}`;
};

/** Value for a datetime-local input, in agency time. */
export const wallInput = (date: Date | string) => {
  const w = wallTime(date);
  return `${w.y}-${pad(w.m)}-${pad(w.d)}T${pad(w.h)}:${pad(w.min)}`;
};

/** Reads a datetime-local value ("2026-12-18T10:30") as agency time. */
export function parseWallInput(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  if (!m) return new Date(NaN);
  return fromWallTime({ y: +m[1], m: +m[2], d: +m[3], h: m[4] ? +m[4] : 0, min: m[5] ? +m[5] : 0 });
}

/** Hours since the agency's midnight, e.g. 9.5 for 09:30. */
export const wallHours = (date: Date | string) => {
  const w = wallTime(date);
  return w.h + w.min / 60;
};
