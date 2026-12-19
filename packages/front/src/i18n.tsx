import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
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
  /** A count with the right singular or plural word: count(1, ['property', 'properties'], ['inmueble', 'inmuebles']). */
  count: (n: number, en: [string, string], es: [string, string]) => string;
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
  // Nothing saved on this browser yet (a new device or a new address): follow the browser's own language when it is
  // English or Spanish, so the sign-in page reads like the app will. The agency works in Spanish otherwise.
  for (const l of navigator.languages ?? [navigator.language]) {
    const base = l?.slice(0, 2).toLowerCase();
    if (base === 'en' || base === 'es') return base;
  }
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
  ATTRIBUTE_EXISTS: 'Ya hay un atributo con este nombre.',
  OPTIONS_REQUIRED: 'Un atributo de lista necesita al menos una opción.',
  UNKNOWN_CATEGORY: 'Ese grupo de atributos no está en la web.',
  BAD_FILE: 'Este archivo no se puede usar. Revisa el tipo y el tamaño (fotos JPG, PNG o WebP; hojas Excel .xlsx o CSV).',
  DUPLICATE: 'Ya hay alguien con este teléfono o email en el CRM.',
  DUPLICATE_OWNED: 'Esta persona ya está registrada por otro agente.',
  DUPLICATE_SHARED: 'Esta persona ya está registrada. Puedes unirte como colaborador.',
  REASON_REQUIRED: 'Indica el motivo antes de pasar a esta etapa.',
  STAGE_FOLLOWS_DEAL: 'Esta etapa sigue a la operación. Abre una operación con una oferta y la ficha avanzará con ella.',
  ALREADY_SAVED: 'Este anuncio ya está guardado para el comprador.',
  ALREADY_LINKED: 'Este propietario ya está vinculado al inmueble.',
  ALREADY_IMPORTED: 'Este archivo ya se importó. Súbelo de nuevo para volver a importarlo.',
  FILE_GONE: 'El archivo ya no está disponible. Súbelo de nuevo.',
  ADVISOR_CONSENT: 'Primero registra el consentimiento del comprador para compartir sus datos con el asesor.',
  INVALID_PHONE: 'Este teléfono no es válido. Usa solo números, con el prefijo del país si no es español.',
  ALREADY_DECIDED: 'Alguien ya ha respondido a esta solicitud.',
  ALREADY_SCHEDULED: 'Esto ya está programado allí. Cancela primero esa publicación.',
  ALREADY_SENT: 'Este documento ya está esperando firmas. Cancela primero esa solicitud.',
  APPROVAL_PENDING: 'Este material necesita aprobación antes.',
  BAD_SIGNATURE: 'La firma de la petición no es válida.',
  BAD_TYPE: 'Este tipo de campo no se puede usar en campos personalizados.',
  CLASH: 'Ya hay una cita a esa hora.',
  COLLABORATION_OFF: 'La agencia no acepta solicitudes de colaboración. Pregunta a un responsable.',
  CSRF: 'La sesión ha caducado. Recarga la página e inténtalo de nuevo.',
  GROUP_NOT_FOUND: 'No se ha encontrado el grupo de campos.',
  SAMPLE_KEY: 'Parece un valor de ejemplo, no una clave real. Pega la clave de la cuenta del proveedor.',
  INTEGRATION_INCOMPLETE: 'Rellena todos los campos obligatorios antes de activarla.',
  INTEGRATION_OFF: 'Un administrador tiene que activar esta integración en Ajustes, Integraciones de la agencia.',
  LEADS_CLOSED: 'La dirección de entrada de contactos no está configurada.',
  MAIL_FAILED: 'No se ha podido enviar el correo. Inténtalo de nuevo en un momento.',
  NOT_CUSTOMIZABLE: 'No se pueden añadir campos personalizados a este objeto.',
  NOT_FAILED: 'Solo se puede reintentar una publicación fallida.',
  NOT_OPEN: 'Esta solicitud ya está cerrada.',
  NOT_SCHEDULED: 'Solo se puede cancelar una publicación programada.',
  NO_EMAIL: 'Este comprador no tiene correo electrónico.',
  PHOTO_MISSING: 'Falta una foto. Súbela de nuevo.',
  PROVIDER_ERROR: 'El servicio de firma lo ha rechazado.',
  ROLE_NOT_FOUND: 'No se ha encontrado el rol.',
  OPERATION_REQUIRED: 'Elige la operación (venta o alquiler) antes de enviar el inmueble a los portales.',
  PRODUCTION: 'Los datos de prueba solo se pueden eliminar fuera de producción.',
  VALIDATION: 'Revisa los datos: hay campos vacíos o con un valor no válido.',
  AGENT_APPROVAL: 'Solo un gerente o superadministrador puede conservar agentes distintos. Pídele que revise estas fichas.',
  OWNER_AGENT_REQUIRED: 'Asigna un agente al propietario primero.',
  OWNER_PROPERTY_MISMATCH: 'Este propietario no está vinculado al inmueble. Elige un registro vinculado o actualiza la relación primero.',
  VIEWING_LINKS: 'Una visita necesita un inmueble y al menos un comprador.',
  WEBSITE_ERROR: 'La web ha devuelto un error. Inténtalo de nuevo en un momento.',
};

/** Where one code covers several cases, the exact server sentence picks the Spanish one. */
const MESSAGES_ES: Record<string, string> = {
  'Only approved material can be published.': 'Solo se puede publicar material aprobado.',
  'This can be downloaded once it is approved.': 'Se podrá descargar cuando esté aprobado.',
  'The property already has an appointment at that time.': 'El inmueble ya tiene una cita a esa hora.',
  'Someone in this appointment is already booked at that time.': 'Alguien de esta cita ya tiene otra a esa hora.',
  'E-signature is not switched on in Settings, Agency integrations.': 'La firma electrónica no está activada en Ajustes, Integraciones de la agencia.',
  'An admin has to switch on Instagram and Facebook in Settings, Agency integrations first.': 'Un administrador tiene que activar Instagram y Facebook en Ajustes, Integraciones de la agencia.',
  'An admin has to switch this calendar on in Settings, Agency integrations first.': 'Un administrador tiene que activar este calendario en Ajustes, Integraciones de la agencia.',
  'Add at least one person to sign.': 'Añade al menos una persona que firme.',
  'Each person needs their own email address.': 'Cada persona necesita su propio correo electrónico.',
  'Choose at least one property.': 'Elige al menos un inmueble.',
};

/** Spanish for any error the lists above do not name, so no English sentence reaches a Spanish screen. */
const BY_STATUS_ES: Record<number, string> = {
  400: 'Revisa los datos e inténtalo de nuevo.',
  403: 'Tu rol no permite esta acción.',
  404: 'No se ha encontrado.',
  409: 'Esto ha cambiado mientras tanto. Recarga la página e inténtalo de nuevo.',
};

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initial);
  // Screen readers read the page in the language of <html lang>, so keep it in step from the first render.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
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
      count: (n, en, es) => `${formatNumber(n, locale)} ${(locale === 'es' ? es : en)[n === 1 ? 0 : 1]}`,
      pick: (en, es) => (locale === 'es' ? es || en || '' : en || es || ''),
      errorText: (e) => {
        if (e instanceof ApiError) {
          if (e.status === 429) return tx('Too many attempts. Wait a minute.', ERRORS_ES.THROTTLED);
          if (e.code === 'UNAVAILABLE') return tx('The server is not responding right now. Try again in a moment.', 'El servidor no responde ahora mismo. Inténtalo de nuevo en un momento.');
          if (e.code === 'BAD_RESPONSE') return tx('The server sent an unexpected answer. Try again.', 'El servidor ha enviado una respuesta inesperada. Inténtalo de nuevo.');
          if (locale !== 'es') return e.message;
          if (e.code === 'PHOTO_MISSING' && typeof e.details.fileName === 'string' && e.details.fileName) return `Falta la foto ${e.details.fileName}. Súbela de nuevo.`;
          return MESSAGES_ES[e.message] ?? ERRORS_ES[e.code] ?? BY_STATUS_ES[e.status] ?? 'Algo ha fallado. Inténtalo de nuevo.';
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
        void allDay;
        // Every due day reads on the agency's calendar, timed or not, so the whole team sees the same day.
        const zone = agency.timeZone;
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
