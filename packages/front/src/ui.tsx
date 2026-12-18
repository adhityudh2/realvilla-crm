import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  FileText,
  Handshake,
  Home,
  Inbox,
  ListChecks,
  LogOut,
  Megaphone,
  Menu,
  Settings,
  UserRound,
  UsersRound,
  type LucideIcon,
  MessageCircle,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { toast as sonner } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Toaster } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { useI18n } from './i18n';

/**
 * The REALVILLA wordmark, as on the website: "REAL" in gold, "VILLA" in the text colour
 * (black on light backgrounds, white on dark ones). Letters come from the website's own files and are drawn
 * as masks, so their colour is set here and never taken from the file.
 */
const WORD: { l: string; w: number; gold: boolean }[] = [
  { l: 'r', w: 1.06, gold: true },
  { l: 'e', w: 0.88, gold: true },
  { l: 'a', w: 1.05, gold: true },
  { l: 'l', w: 0.9, gold: true },
  { l: 'v', w: 1.05, gold: false },
  { l: 'i', w: 0.51, gold: false },
  { l: 'l', w: 0.9, gold: false },
  { l: 'l', w: 0.9, gold: false },
  { l: 'a', w: 1.05, gold: false },
];

export function Logo({ height = 18, light, className }: { height?: number; light?: boolean; className?: string }) {
  return (
    <span
      className={cn('inline-flex items-end gap-px', light ? 'text-white' : 'text-foreground', className)}
      style={{ height }}
      role="img"
      aria-label="REALVILLA"
    >
      {WORD.map((x, i) => (
        <span
          key={i}
          aria-hidden="true"
          style={{
            width: height * x.w,
            height,
            backgroundColor: x.gold ? 'var(--gold-letter)' : 'currentColor',
            WebkitMask: `url(/letters/${x.l}.svg) center / 100% 100% no-repeat`,
            mask: `url(/letters/${x.l}.svg) center / 100% 100% no-repeat`,
          }}
        />
      ))}
    </span>
  );
}

/** The round "R" house mark, for small spaces such as the collapsed sidebar. */
export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <span
      role="img"
      aria-label="REALVILLA"
      className={cn('inline-block shrink-0', className)}
      style={{
        width: size,
        height: size,
        backgroundColor: 'var(--gold)',
        WebkitMask: 'url(/icons/mark-white.png) center / contain no-repeat',
        mask: 'url(/icons/mark-white.png) center / contain no-repeat',
      }}
    />
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label
      className={cn('field', className)}
      onClick={(e) => {
        // A click on the label's own text would press the first button of a rich text editor (Bold). Focus the text instead.
        const editor = e.currentTarget.querySelector<HTMLElement>('[data-rich-text-editor]');
        if (!editor || e.defaultPrevented || (e.target as Element).closest('button, a, input, select, textarea, [contenteditable]')) return;
        e.preventDefault();
        editor.querySelector<HTMLElement>('[contenteditable="true"]')?.focus();
      }}
    >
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

const avatarPalette: Record<string, string> = {
  gold: '#8a6b35', teal: '#17746c', blue: '#365fac', violet: '#7351ab',
  orange: '#aa521d', green: '#347447', pink: '#ae426b', gray: '#636b78',
};
export const avatarColor = (color?: string) => color ? avatarPalette[color] ?? color : avatarPalette.gold;

export function Avatar({
  name,
  color,
  src,
  size = 32,
  className,
}: {
  name: string;
  color?: string;
  /** A profile photo; initials show while it loads or when there is none. */
  src?: string | null;
  size?: number;
  className?: string;
}) {
  const [brokenSrc, setBrokenSrc] = useState<string>();
  if (src && src !== brokenSrc) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setBrokenSrc(src)}
        className={cn('inline-block shrink-0 rounded-full object-cover', className)}
        style={{ width: size, height: size }}
      />
    );
  }
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
  return (
    <span
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white', className)}
      style={{ background: avatarColor(color), width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.38)) }}
    >
      {initials || '?'}
    </span>
  );
}

/**
 * A dialog (shadcn Dialog): focus stays inside, Esc closes, focus returns to the button that opened it.
 * The header and the footer stay in view while the body scrolls, so the main button is never below the fold.
 */
export function Modal({
  title,
  description,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className={cn(
          'modal flex max-h-[min(92dvh,900px)] flex-col gap-0 overflow-hidden bg-card p-0',
          wide ? 'sm:max-w-3xl' : 'sm:max-w-lg',
          'max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none',
        )}
        onOpenAutoFocus={(e) => {
          // Focus the first field rather than the close button.
          const el = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('input:not([type=hidden]),select,textarea');
          if (el) {
            e.preventDefault();
            el.focus();
          }
        }}
      >
        <DialogHeader className="border-b px-5 pt-5 pb-4 pr-12 text-left">
          <DialogTitle className="font-display text-lg">{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <DialogFooter className="flex-row flex-wrap justify-end gap-2 border-t bg-muted/40 px-5 py-3">{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

/** Toasts (shadcn Sonner). */
export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <Toaster position="bottom-center" richColors closeButton />
    </>
  );
}
/** A short message at the corner. With action, it carries one button, such as Undo, and stays a little longer. */
const show = (text: string, error = false, action?: { label: string; onClick: () => void }) =>
  error
    ? sonner.error(text, { duration: 6000 })
    : sonner.success(text, action ? { duration: 8000, action: { label: action.label, onClick: action.onClick } } : undefined);
export const useToast = () => show;

/** Set when someone picks a language on a page shown before signing in. */
export const PICKED_LOCALE_KEY = 'rv_locale_picked';

export function LangSwitch({ className }: { className?: string }) {
  const { locale, setLocale } = useI18n();
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={locale}
      onValueChange={(v) => {
        if (!v) return;
        setLocale(v as 'es' | 'en');
        // Picked before signing in: the account takes this language at sign-in, so the app matches the login page.
        sessionStorage.setItem(PICKED_LOCALE_KEY, v);
      }}
      className={className}
    >
      <ToggleGroupItem value="es" aria-label="Español">ES</ToggleGroupItem>
      <ToggleGroupItem value="en" aria-label="English">EN</ToggleGroupItem>
    </ToggleGroup>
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

export function Loading({ className }: { className?: string }) {
  const { tx } = useI18n();
  return (
    <div className={cn('flex items-center justify-center gap-2 py-10 text-muted-foreground', className)} role="status">
      <Spinner /> {tx('Loading…', 'Cargando…')}
    </div>
  );
}

const ICONS: Record<string, LucideIcon> = {
  chart: BarChart3,
  home: Home,
  buyers: UsersRound,
  owners: UserRound,
  properties: Building2,
  deals: Handshake,
  calendar: CalendarDays,
  tasks: ListChecks,
  documents: FileText,
  marketing: Megaphone,
  settings: Settings,
  menu: Menu,
  bell: Bell,
  leads: Inbox,
  whatsapp: MessageCircle,
  logout: LogOut,
};
export function Icon({ name, className }: { name: string; className?: string }) {
  const C = ICONS[name];
  return C ? <C className={cn('size-[18px] shrink-0', className)} aria-hidden="true" strokeWidth={1.8} /> : null;
}
