import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from './i18n';

const LETTERS = ['r', 'e', 'a', 'l', 'v', 'i', 'l', 'l', 'a'];
const DARK = new Set(['a', 'v', 'i']);

/** The REALVILLA wordmark, built from the website's letter files. */
export function Logo({ height = 18, light = false }: { height?: number; light?: boolean }) {
  return (
    <span className={`logo${light ? ' light' : ''}`} style={{ ['--logo-h' as string]: `${height}px` }} aria-label="REALVILLA" role="img">
      {LETTERS.map((l, i) => (
        <img key={i} src={`/letters/${l}.svg`} alt="" className={DARK.has(l) ? 'dark-letter' : undefined} />
      ))}
    </span>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function ErrorAlert({ error }: { error: unknown }) {
  const { errorText } = useI18n();
  if (!error) return null;
  return <div className="alert error" role="alert">{errorText(error)}</div>;
}

export function Avatar({ name, color, size = 32 }: { name: string; color?: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
  return (
    <span className="avatar" style={{ background: color || '#8a7a55', width: size, height: size }}>
      {initials || '?'}
    </span>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const { tx } = useI18n();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn ghost small" onClick={onClose} aria-label={tx('Close', 'Cerrar')}>✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

type ToastState = { text: string; error?: boolean } | null;
const ToastCtx = createContext<(text: string, error?: boolean) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback((text: string, error = false) => {
    window.clearTimeout(timer.current);
    setToast({ text, error });
    timer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && <div className={`toast${toast.error ? ' error' : ''}`} role="status">{toast.text}</div>}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function LangSwitch({ className }: { className?: string }) {
  const { locale, setLocale } = useI18n();
  return (
    <div className={`row ${className ?? ''}`} style={{ gap: 2 }}>
      {(['es', 'en'] as const).map((l) => (
        <button key={l} className={`btn small ${locale === l ? '' : 'ghost'}`} onClick={() => setLocale(l)} aria-pressed={locale === l}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export const STAGE_COLOR_HEX: Record<string, string> = {
  gray: '#8a8a8a',
  red: '#d14b42',
  orange: '#e07b39',
  amber: '#d6a21e',
  green: '#3f9a5d',
  teal: '#2c9c8f',
  cyan: '#2aa2c4',
  sky: '#3d8fd6',
  blue: '#3e64d1',
  indigo: '#5a4fcf',
  violet: '#8a4fcf',
  pink: '#cf4f93',
};

export function Loading() {
  const { tx } = useI18n();
  return <div className="empty">{tx('Loading…', 'Cargando…')}</div>;
}

const paths: Record<string, string> = {
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  home: 'M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  buyers: 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21c0-4 4-6 8-6s8 2 8 6',
  owners: 'M12 3 3 9v12h18V9zM9 21v-6h6v6',
  properties: 'M4 21V8l8-5 8 5v13M9 21v-5h6v5M9 10h.01M15 10h.01',
  deals: 'M4 7h16v12H4zM9 7V5h6v2M4 12h16',
  calendar: 'M4 6h16v15H4zM8 3v5M16 3v5M4 11h16',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  documents: 'M6 3h9l4 4v14H6zM14 3v5h5',
  marketing: 'M3 11v2l13 5V6zM16 9a3 3 0 0 1 0 6M6 14l1 5h3l-1-4',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.6 15H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1A2 2 0 1 1 7 5.4l.1.1A1.6 1.6 0 0 0 9.8 4.4V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1.3z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  leads: 'M4 4h16v12H8l-4 4zM8 9h8M8 12h5',
  logout: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10',
};
export function Icon({ name }: { name: keyof typeof paths | string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name] ?? ''} />
    </svg>
  );
}
