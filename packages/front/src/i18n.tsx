import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { ApiError } from './api';
import type { Locale } from './types';

/**
 * Every visible string is written in both languages where it is used: tx('English', 'Español').
 * Keeping the pair together makes it hard to forget a translation.
 */
interface I18n {
  locale: Locale;
  setLocale: (l: Locale) => void;
  tx: (en: string, es: string) => string;
  /** Picks labelEn/labelEs, nameEn/nameEs and similar pairs. */
  pick: (en: string | undefined | null, es: string | undefined | null) => string;
  errorText: (e: unknown) => string;
  formatDate: (d: string | Date | null | undefined, withTime?: boolean) => string;
  /**
   * A due day as people say it: "Hoy", "Mañana", "Ayer", a weekday within the coming week, or the date.
   * All-day dates are read in the agency's time zone, the zone they were saved in, so a task for today
   * never shows as yesterday on a computer set to another zone.
   */
  formatDay: (d: string | Date | null | undefined, allDay?: boolean) => string;
}

/** The agency's own time zone and currency, set once the signed-in user is known. */
const agency = { timeZone: 'Europe/Madrid', currency: 'EUR' };
export function setAgencyPrefs(p: { timeZone?: string | null; currency?: string | null }) {
  if (p.timeZone) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: p.timeZone });
      agency.timeZone = p.timeZone;
    } catch {
      /* an unknown zone keeps the default */
    }
  }
  if (p.currency) agency.currency = p.currency;
}
export const agencyTimeZone = () => agency.timeZone;
export const agencyCurrency = () => agency.currency;

const ymdIn = (d: Date, timeZone?: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

/** Money in the agency's currency, always with thousands separators ("3.400 €", not "3400 €"). */
export function formatMoney(n: number | null | undefined, locale: string, opts: { currency?: string; decimals?: number } = {}) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return new Intl.NumberFormat(locale === 'es' ? 'es-ES' : 'en-GB', {
    style: 'currency',
    currency: opts.currency ?? agency.currency,
    maximumFractionDigits: opts.decimals ?? 0,
    minimumFractionDigits: opts.decimals ?? 0,
    // Spanish leaves four-digit amounts ungrouped by default, which reads badly next to larger ones.
    useGrouping: 'always' as unknown as boolean,
  }).format(n);
}

/** A plain number with thousands separators. */
export function formatNumber(n: number | null | undefined, locale: string) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return new Intl.NumberFormat(locale === 'es' ? 'es-ES' : 'en-GB', { maximumFractionDigits: 2, useGrouping: 'always' as unknown as boolean }).format(n);
}

const STORAGE_KEY = 'rv_locale';
const initial = (): Locale => {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'en' || saved === 'es') return saved;
  // The agency works in Spanish; English is a choice each person makes in their profile menu.
  return 'es';
};

const ERRORS_ES: Record<string, string> = {
  INVALID_CREDENTIALS: 'El correo o la contraseña no son correctos.',
  INVALID_CODE: 'El código no es válido. Prueba con el más reciente.',
  INVALID_PASSWORD: 'Tu contraseña actual no es correcta.',
  LOCKED: 'Cuenta bloqueada por demasiados intentos. Prueba de nuevo en 15 minutos.',
  WEAK_PASSWORD: 'La contraseña debe tener al menos 10 caracteres, con letras y números.',
  TOKEN_INVALID: 'Este enlace no es válido o ha caducado.',
  EMAIL_TAKEN: 'Ya existe un usuario con este correo.',
  FORBIDDEN: 'Tu rol no permite esta acción.',
  UNAUTHENTICATED: 'Inicia sesión, por favor.',
  LAST_SUPER_ADMIN: 'Debe quedar al menos un Super Admin activo.',
  ROLE_IN_USE: 'Mueve primero a sus usuarios a otro rol.',
  SYSTEM_ROLE: 'Los roles predefinidos no se pueden eliminar.',
  SYSTEM_LIST: 'Las listas predefinidas no se pueden eliminar. Puedes editar sus valores.',
  LIST_IN_USE: 'Un campo usa esta lista. Cambia ese campo primero.',
  LIST_REQUIRED: 'Elige la lista que contiene las opciones de este campo.',
  CORE_FIELD: 'El CRM necesita este campo y no se puede ocultar.',
  NO_STAGES: 'Deja al menos una etapa activa.',
  NOT_INVITED: 'Este usuario ya se ha unido.',
  ALREADY_ENABLED: 'La verificación en dos pasos ya está activada.',
  TWO_FACTOR_REQUIRED: 'Tu rol exige la verificación en dos pasos.',
  THROTTLED: 'Demasiados intentos. Espera un minuto.',
  INTERNAL: 'Algo ha fallado. El desarrollador ha sido avisado.',
  NOT_FOUND: 'No se ha encontrado.',
  REQUIRED_FIELDS: 'Faltan campos obligatorios para esta etapa.',
  FIELD_FORBIDDEN: 'Tu rol no puede cambiar algunos de estos campos.',
  PUBLISH_FORBIDDEN: 'Tu rol envía los anuncios a revisión en lugar de publicarlos.',
  PROPERTY_ON_WEBSITE: 'Este inmueble ya ha estado en la web. Retíralo en lugar de eliminarlo.',
  WEBSITE_NOT_CONFIGURED: 'La conexión con la web aún no está configurada.',
  WEBSITE_READ_ONLY: 'El CRM puede leer la web pero aún no puede escribir en ella.',
  BAD_FILE: 'Este archivo no se puede usar. Revisa el tipo y el tamaño (fotos JPG, PNG o WebP; hojas Excel .xlsx o CSV).',
  DUPLICATE: 'Ya hay alguien con este teléfono o email en el CRM.',
  DUPLICATE_OWNED: 'Esta persona ya está registrada por otro agente.',
  DUPLICATE_SHARED: 'Esta persona ya está registrada. Puedes unirte como colaborador.',
  REASON_REQUIRED: 'Indica el motivo antes de pasar a esta etapa.',
  ALREADY_SAVED: 'Este anuncio ya está guardado para el comprador.',
  ALREADY_LINKED: 'Este propietario ya está vinculado al inmueble.',
  ALREADY_IMPORTED: 'Este archivo ya se importó. Súbelo de nuevo para volver a importarlo.',
  FILE_GONE: 'El archivo ya no está disponible. Súbelo de nuevo.',
  ADVISOR_CONSENT: 'Primero registra el consentimiento del comprador para compartir sus datos con el asesor.',
};

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initial);
  const setLocale = useCallback((l: Locale) => {
    localStorage.setItem(STORAGE_KEY, l);
    document.documentElement.lang = l;
    setLocaleState(l);
  }, []);
  const value = useMemo<I18n>(() => {
    const tx = (en: string, es: string) => (locale === 'es' ? es : en);
    return {
      locale,
      setLocale,
      tx,
      pick: (en, es) => (locale === 'es' ? es || en || '' : en || es || ''),
      errorText: (e) => {
        if (e instanceof ApiError) {
          if (e.status === 429) return tx('Too many attempts. Wait a minute.', ERRORS_ES.THROTTLED);
          if (e.code === 'UNAVAILABLE') return tx('The server is not responding right now. Try again in a moment.', 'El servidor no responde ahora mismo. Inténtalo de nuevo en un momento.');
          if (e.code === 'BAD_RESPONSE') return tx('The server sent an unexpected answer. Try again.', 'El servidor ha enviado una respuesta inesperada. Inténtalo de nuevo.');
          if (locale === 'es' && ERRORS_ES[e.code]) return ERRORS_ES[e.code];
          return e.message;
        }
        return tx('Could not reach the server. Check your connection.', 'No se ha podido conectar con el servidor. Revisa tu conexión.');
      },
      formatDate: (d, withTime = false) => {
        if (!d) return '—';
        const date = typeof d === 'string' ? new Date(d) : d;
        return new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-GB', {
          dateStyle: 'medium',
          ...(withTime ? { timeStyle: 'short' } : {}),
        }).format(date);
      },
      formatDay: (d, allDay = false) => {
        if (!d) return '—';
        const date = typeof d === 'string' ? new Date(d) : d;
        const zone = allDay ? agency.timeZone : undefined;
        const diff = dayDiff(ymdIn(date, zone), ymdIn(new Date(), zone));
        if (diff === 0) return tx('Today', 'Hoy');
        if (diff === 1) return tx('Tomorrow', 'Mañana');
        if (diff === -1) return tx('Yesterday', 'Ayer');
        const loc = locale === 'es' ? 'es-ES' : 'en-GB';
        if (diff > 1 && diff < 7) return new Intl.DateTimeFormat(loc, { timeZone: zone, weekday: 'long' }).format(date);
        const sameYear = ymdIn(date, zone).slice(0, 4) === ymdIn(new Date(), zone).slice(0, 4);
        return new Intl.DateTimeFormat(loc, { timeZone: zone, day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(date);
      },
    };
  }, [locale, setLocale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error('I18nProvider missing');
  return v;
}
