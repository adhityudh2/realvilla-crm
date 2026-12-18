import { useQuery } from '@tanstack/react-query';
import { BuildingIcon, CalendarPlusIcon, CheckSquareIcon, HandshakeIcon, KeyboardIcon, LanguagesIcon, LifeBuoyIcon, MoonIcon, SearchIcon, SettingsIcon, UserPlusIcon, UserRoundIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useSession } from '../auth';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { Icon, Modal } from '../ui';
import type { ObjectKey } from '@realvilla/shared';
import { Button } from './ui/button';
import { HelpCenter, openHelp } from './help-center';
import { searchGuides } from '../help/guides';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from './ui/command';
import { Kbd, KbdGroup } from './ui/kbd';

export interface PaletteArea {
  to: string;
  icon: string;
  label: string;
  /** The second key of its "G then key" shortcut. */
  key?: string;
}

const OPEN_EVENT = 'rv:open-command';
/** Opens the palette from anywhere, such as the search button in the sidebar. */
export const openCommandPalette = () => window.dispatchEvent(new Event(OPEN_EVENT));

/** A key press in a text box, or with a modifier held, is never a shortcut. */
const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || !!t.closest('[role="dialog"]'));
};

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

interface Hit {
  id: string;
  object: ObjectKey;
  title: string;
  meta: string;
}

const SEARCHES: { object: ObjectKey; url: string; path: string }[] = [
  { object: 'buyer', url: '/contacts/buyers', path: '/buyers' },
  { object: 'owner', url: '/contacts/owners', path: '/owners' },
  { object: 'property', url: '/properties', path: '/properties' },
  { object: 'deal', url: '/deals', path: '/deals' },
];

const asHit = (object: ObjectKey, r: Record<string, unknown>): Hit => {
  const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
  if (object === 'property')
    return { id: s(r.id), object, title: s(r.titleEs || r.titleEn) || s(r.reference), meta: s(r.reference) };
  if (object === 'deal') {
    const p = (r.property ?? null) as { reference?: string } | null;
    return { id: s(r.id), object, title: s(r.title), meta: [s(p?.reference), s(r.buyerName)].filter(Boolean).join(' · ') };
  }
  return {
    id: s(r.id),
    object,
    title: s(r.name) || `${s(r.firstName)} ${s(r.lastName)}`.trim() || '—',
    meta: [s(r.email), s(r.phone)].filter(Boolean).join(' · '),
  };
};

/**
 * The command palette (Ctrl+K or Cmd+K): find any buyer, owner, property or deal by name, reference, phone or email,
 * jump to a page, or start something new. Also listens for the keyboard shortcuts shown with "?".
 */
export function CommandPalette({ areas }: { areas: PaletteArea[] }) {
  const { tx, pick, locale, setLocale } = useI18n();
  const { can } = useSession();
  const { resolved, setMode } = useTheme();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const pendingG = useRef<number>(0);

  // Wait for a short pause in typing before searching.
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 180);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
      if (e.key === '/') {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === '?') {
        e.preventDefault();
        setHelp(true);
      } else if (e.key.toLowerCase() === 'g') {
        pendingG.current = Date.now();
      } else if (Date.now() - pendingG.current < 1200) {
        const area = areas.find((a) => a.key === e.key.toLowerCase());
        pendingG.current = 0;
        if (area) {
          e.preventDefault();
          navigate(area.to);
        }
      }
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(OPEN_EVENT, onOpen);
      window.removeEventListener('keydown', onKey);
    };
  }, [areas, navigate]);

  const searchable = SEARCHES.filter((s) => can(s.object, 'view'));
  const results = useQuery({
    queryKey: ['command-search', term, searchable.map((s) => s.object).join()],
    enabled: open && term.length >= 2,
    staleTime: 15_000,
    queryFn: async () => {
      const found = await Promise.all(
        searchable.map(async (s) => {
          try {
            const r = await api.get<{ items: Record<string, unknown>[] }>(`${s.url}?q=${encodeURIComponent(term)}&pageSize=5`);
            return { ...s, hits: r.items.slice(0, 5).map((x) => asHit(s.object, x)) };
          } catch {
            return { ...s, hits: [] as Hit[] };
          }
        }),
      );
      return found.filter((f) => f.hits.length);
    },
  });

  const go = useCallback(
    (to: string) => {
      setOpen(false);
      setQ('');
      navigate(to);
    },
    [navigate],
  );

  const groupLabel: Record<string, string> = {
    buyer: tx('Buyers', 'Compradores'),
    owner: tx('Owners', 'Propietarios'),
    property: tx('Properties', 'Inmuebles'),
    deal: tx('Deals', 'Operaciones'),
  };
  const creates = [
    can('buyer', 'create') && { label: tx('New buyer', 'Nuevo comprador'), to: '/buyers?new=1', icon: UserPlusIcon },
    can('owner', 'create') && { label: tx('New owner', 'Nuevo propietario'), to: '/owners?new=1', icon: UserRoundIcon },
    can('property', 'create') && { label: tx('New property', 'Nuevo inmueble'), to: '/properties?new=1', icon: BuildingIcon },
    can('deal', 'create') && { label: tx('New deal', 'Nueva operación'), to: '/deals?new=1', icon: HandshakeIcon },
    can('task', 'create') && { label: tx('New task', 'Nueva tarea'), to: '/tasks?new=1', icon: CheckSquareIcon },
    can('event', 'create') && { label: tx('New appointment', 'Nueva cita'), to: '/calendar?new=1', icon: CalendarPlusIcon },
  ].filter(Boolean) as { label: string; to: string; icon: typeof UserPlusIcon }[];
  const searching = term.length >= 2;
  const guideHits = searching ? searchGuides(term, pick).slice(0, 4) : [];
  const mod = isMac ? '⌘' : 'Ctrl';

  return (
    <>
      <CommandDialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setQ('');
        }}
        title={tx('Search and commands', 'Buscar y comandos')}
        description={tx('Find a contact, property or deal, or jump to a page.', 'Busca un contacto, inmueble u operación, o salta a una página.')}
        className="top-[12vh] translate-y-0 sm:max-w-xl"
        showCloseButton={false}
        shouldFilter={!searching}
      >
        <CommandInput
          value={q}
          onValueChange={setQ}
          placeholder={tx('Search by name, reference, phone or email…', 'Busca por nombre, referencia, teléfono o email…')}
        />
        <CommandList className="max-h-[min(60vh,460px)]">
          {searching && (
            <CommandEmpty>
              {results.isFetching ? tx('Searching…', 'Buscando…') : tx('Nothing found.', 'No se ha encontrado nada.')}
            </CommandEmpty>
          )}
          {searching &&
            results.data?.map((g) => (
              <CommandGroup key={g.object} heading={groupLabel[g.object]}>
                {g.hits.map((h) => (
                  <CommandItem key={h.id} value={`${g.object}:${h.id}`} onSelect={() => go(`${g.path}/${h.id}`)}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{h.title}</span>
                      {h.meta && <span className="block truncate text-xs text-muted-foreground tabular-nums">{h.meta}</span>}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          {searching && guideHits.length > 0 && (
            <CommandGroup heading={tx('Help guides', 'Guías de ayuda')}>
              {guideHits.map((g) => (
                <CommandItem
                  key={g.key}
                  value={`guide:${g.key}`}
                  onSelect={() => {
                    setOpen(false);
                    setQ('');
                    openHelp(g.key);
                  }}
                >
                  <LifeBuoyIcon />
                  <span className="min-w-0 flex-1 truncate">{pick(g.title.en, g.title.es)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {!searching && (
            <>
              {creates.length > 0 && (
                <CommandGroup heading={tx('Create', 'Crear')}>
                  {creates.map((c) => (
                    <CommandItem key={c.to} value={c.label} onSelect={() => go(c.to)}>
                      <c.icon />
                      {c.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              <CommandSeparator />
              <CommandGroup heading={tx('Go to', 'Ir a')}>
                {areas.map((a) => (
                  <CommandItem key={a.to} value={`go ${a.label}`} onSelect={() => go(a.to)}>
                    <Icon name={a.icon} />
                    {a.label}
                    {a.key && (
                      <CommandShortcut>
                        G {a.key.toUpperCase()}
                      </CommandShortcut>
                    )}
                  </CommandItem>
                ))}
                <CommandItem value="go settings" onSelect={() => go('/settings')}>
                  <SettingsIcon />
                  {tx('Settings', 'Ajustes')}
                </CommandItem>
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup heading={tx('Preferences', 'Preferencias')}>
                <CommandItem
                  value="theme"
                  onSelect={() => {
                    setMode(resolved === 'dark' ? 'light' : 'dark');
                    setOpen(false);
                  }}
                >
                  <MoonIcon />
                  {resolved === 'dark' ? tx('Switch to light mode', 'Cambiar a modo claro') : tx('Switch to dark mode', 'Cambiar a modo oscuro')}
                </CommandItem>
                <CommandItem
                  value="language"
                  onSelect={() => {
                    setLocale(locale === 'es' ? 'en' : 'es');
                    setOpen(false);
                  }}
                >
                  <LanguagesIcon />
                  {locale === 'es' ? 'Switch to English' : 'Cambiar a español'}
                </CommandItem>
                <CommandItem
                  value="help guides ayuda"
                  onSelect={() => {
                    setOpen(false);
                    openHelp();
                  }}
                >
                  <LifeBuoyIcon />
                  {tx('Help and guides', 'Ayuda y guías')}
                </CommandItem>
                <CommandItem
                  value="shortcuts"
                  onSelect={() => {
                    setOpen(false);
                    setHelp(true);
                  }}
                >
                  <KeyboardIcon />
                  {tx('Keyboard shortcuts', 'Atajos de teclado')}
                  <CommandShortcut>?</CommandShortcut>
                </CommandItem>
              </CommandGroup>
            </>
          )}
        </CommandList>
        <div className="flex items-center gap-3 border-t px-3 py-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd>{tx('move', 'moverse')}</span>
          <span className="flex items-center gap-1"><Kbd>↵</Kbd>{tx('open', 'abrir')}</span>
          <span className="flex items-center gap-1"><Kbd>Esc</Kbd>{tx('close', 'cerrar')}</span>
        </div>
      </CommandDialog>
      <HelpCenter onShortcuts={() => setHelp(true)} />
      {help && (
        <Modal title={tx('Keyboard shortcuts', 'Atajos de teclado')} onClose={() => setHelp(false)}>
          <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-6 gap-y-2.5 text-sm">
            <dt>{tx('Search and commands', 'Buscar y comandos')}</dt>
            <dd className="m-0"><KbdGroup><Kbd>{mod}</Kbd><Kbd>K</Kbd></KbdGroup> {tx('or', 'o')} <Kbd>/</Kbd></dd>
            <dt>{tx('Show or hide the sidebar', 'Mostrar u ocultar la barra lateral')}</dt>
            <dd className="m-0"><KbdGroup><Kbd>{mod}</Kbd><Kbd>B</Kbd></KbdGroup></dd>
            {areas
              .filter((a) => a.key)
              .map((a) => (
                <div key={a.to} className="contents">
                  <dt>{tx('Go to', 'Ir a')} {a.label}</dt>
                  <dd className="m-0"><KbdGroup><Kbd>G</Kbd><Kbd>{a.key!.toUpperCase()}</Kbd></KbdGroup></dd>
                </div>
              ))}
            <dt>{tx('This list', 'Esta lista')}</dt>
            <dd className="m-0"><Kbd>?</Kbd></dd>
          </dl>
        </Modal>
      )}
    </>
  );
}

/** The search box in the top bar; it opens the palette. On a phone it is just the magnifier. */
export function SearchButton({ compact }: { compact?: boolean }) {
  const { tx } = useI18n();
  const label = tx('Search', 'Buscar');
  if (compact) {
    return (
      <Button variant="ghost" size="icon" className="size-9" aria-label={label} onClick={openCommandPalette}>
        <SearchIcon className="size-[18px]" />
      </Button>
    );
  }
  return (
    <button
      type="button"
      onClick={openCommandPalette}
      className="flex h-9 w-full max-w-sm items-center gap-2 rounded-md border bg-muted/40 px-3 text-left text-sm text-muted-foreground shadow-xs transition-colors hover:bg-muted"
    >
      <SearchIcon className="size-4 shrink-0" />
      <span className="flex-1 truncate">{tx('Search contacts, properties, deals…', 'Busca contactos, inmuebles, operaciones…')}</span>
      <KbdGroup>
        <Kbd className="border bg-background">{isMac ? '⌘' : 'Ctrl'}</Kbd>
        <Kbd className="border bg-background">K</Kbd>
      </KbdGroup>
    </button>
  );
}
