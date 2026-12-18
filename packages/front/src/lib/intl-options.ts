import type { Option } from '@/components/select-field';

/*
 * Fixed lists the browser already knows: every IANA time zone with its current UTC offset, and every ISO 4217
 * currency with its name and symbol. Used where a setting used to be typed by hand.
 */

const supported = (key: 'timeZone' | 'currency'): string[] => {
  try {
    return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf(key);
  } catch {
    return [];
  }
};

/** "+01:00" for a time zone right now. */
function offsetOf(tz: string): { label: string; minutes: number } {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(part);
    if (!m) return { label: '+00:00', minutes: 0 };
    const minutes = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
    return { label: `${m[1]}${m[2]}:${m[3] ?? '00'}`, minutes };
  } catch {
    return { label: '+00:00', minutes: 0 };
  }
}

export function timeZoneOptions(current?: string): Option[] {
  const zones = supported('timeZone');
  if (!zones.includes('UTC')) zones.push('UTC');
  if (current && !zones.includes(current)) zones.push(current);
  return zones
    .map((tz) => ({ tz, off: offsetOf(tz) }))
    .sort((a, b) => a.off.minutes - b.off.minutes || a.tz.localeCompare(b.tz))
    .map(({ tz, off }) => ({
      value: tz,
      label: `(UTC${off.label}) ${tz.replace(/_/g, ' ')}`,
      keywords: [tz, tz.replace(/_/g, ' '), ...tz.split('/'), `UTC${off.label}`, `GMT${off.label}`],
    }));
}

export function currencyOptions(locale: 'en' | 'es', current?: string): Option[] {
  const codes = supported('currency');
  if (current && !codes.includes(current)) codes.push(current);
  const tag = locale === 'es' ? 'es-ES' : 'en-GB';
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([tag], { type: 'currency' });
  } catch {
    names = null;
  }
  const symbol = (code: string) => {
    try {
      return new Intl.NumberFormat(tag, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? code;
    } catch {
      return code;
    }
  };
  // The currencies an agency on the Spanish coast meets most come first.
  const first = ['EUR', 'GBP', 'USD', 'CHF', 'SEK', 'NOK', 'DKK'];
  const rank = (c: string) => (first.includes(c) ? first.indexOf(c) : first.length);
  return codes
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((code) => {
      const name = names?.of(code) ?? code;
      const sym = symbol(code);
      return {
        value: code,
        label: `${code} · ${name}${sym && sym !== code ? ` (${sym})` : ''}`,
        keywords: [code, name, sym],
      };
    });
}

// ISO 3166 country codes. The browser gives each one its name in the person's language.
const COUNTRY_CODES =
  'AD AE AF AG AI AL AM AO AR AT AU AW AZ BA BB BD BE BF BG BH BI BJ BM BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FO FR GA GB GD GE GH GI GL GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PR PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW'.split(' ');

function regionNames(locale: 'en' | 'es') {
  try {
    return new Intl.DisplayNames([locale === 'es' ? 'es-ES' : 'en-GB'], { type: 'region' });
  } catch {
    return null;
  }
}

/** A country's name from its two-letter code; anything else (older free text) is shown as it was typed. */
export function countryName(value: string, locale: 'en' | 'es'): string {
  if (!/^[A-Z]{2}$/.test(value)) return value;
  return regionNames(locale)?.of(value) ?? value;
}

/** Countries by name, for nationality. Values are the two-letter codes; older free text stays as an option. */
export function countryOptions(locale: 'en' | 'es', current?: string): Option[] {
  const names = regionNames(locale);
  const other = locale === 'es' ? 'en' : 'es';
  const otherNames = regionNames(other);
  const list: Option[] = COUNTRY_CODES.map((c) => ({ value: c, label: names?.of(c) ?? c, keywords: [c, otherNames?.of(c) ?? ''] })).sort((a, b) => a.label.localeCompare(b.label, locale));
  if (current && !COUNTRY_CODES.includes(current)) list.unshift({ value: current, label: current });
  return list;
}
