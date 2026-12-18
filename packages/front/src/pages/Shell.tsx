import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ObjectKey } from '@realvilla/shared';
import {
  BellIcon,
  CheckCheckIcon,
  CheckIcon,
  ChevronsUpDownIcon,
  DownloadIcon,
  LanguagesIcon,
  LifeBuoyIcon,
  LogOutIcon,
  MoonIcon,
  SettingsIcon,
  UserRoundIcon,
} from 'lucide-react';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { useTheme } from '@/theme';
import { api } from '../api';
import { useIntegrationsAvailable } from '../integrations';
import { ME_KEY, useSession } from '../auth';
import { useI18n, agencyTimeZone, setAgencyPrefs } from '../i18n';
import type { Locale } from '../types';
import { Avatar, Icon, Loading, Logo, LogoMark, useToast } from '../ui';
import { AdvisorHome } from './reports/AdvisorHome';
import { MyDayPanel } from './work/MyDay';
import { PageErrorBoundary } from '../components/page-error-boundary';
import { CommandPalette, SearchButton, type PaletteArea } from '../components/command-palette';
import { openHelp } from '@/components/help-center';

interface Area {
  to: string;
  icon: string;
  en: string;
  es: string;
  object?: ObjectKey;
  /** Shown to the agency's own staff only, never to outside partners such as the financial advisor. */
  internal?: boolean;
  /** Pressing G then this key opens the page. */
  key?: string;
  /** Shown only while this integration is switched on. */
  needs?: 'whatsappInbox';
}
interface AreaGroup {
  en: string;
  es: string;
  areas: Area[];
}

const GROUPS: AreaGroup[] = [
  {
    en: 'Overview',
    es: 'General',
    areas: [
      { to: '/', icon: 'home', en: 'Home', es: 'Inicio', key: 'h' },
      { to: '/dashboard', icon: 'chart', en: 'Dashboard', es: 'Panel', internal: true, key: 'a' },
    ],
  },
  {
    en: 'Contacts',
    es: 'Contactos',
    areas: [
      { to: '/buyers', icon: 'buyers', en: 'Buyers', es: 'Compradores', object: 'buyer', key: 'b' },
      { to: '/owners', icon: 'owners', en: 'Owners', es: 'Propietarios', object: 'owner', internal: true, key: 'o' },
      { to: '/leads', icon: 'leads', en: 'Website leads', es: 'Leads de la web', internal: true, key: 'l' },
      { to: '/whatsapp', icon: 'whatsapp', en: 'WhatsApp', es: 'WhatsApp', internal: true, key: 'w', needs: 'whatsappInbox' },
    ],
  },
  {
    en: 'Business',
    es: 'Negocio',
    areas: [
      { to: '/properties', icon: 'properties', en: 'Properties', es: 'Inmuebles', object: 'property', internal: true, key: 'p' },
      { to: '/deals', icon: 'deals', en: 'Deals', es: 'Operaciones', object: 'deal', internal: true, key: 'd' },
      { to: '/marketing', icon: 'marketing', en: 'Marketing', es: 'Marketing', object: 'template', internal: true, key: 'm' },
    ],
  },
  {
    en: 'Work',
    es: 'Trabajo',
    areas: [
      { to: '/calendar', icon: 'calendar', en: 'Calendar', es: 'Agenda', object: 'event', internal: true, key: 'c' },
      { to: '/tasks', icon: 'tasks', en: 'Tasks', es: 'Tareas', object: 'task', internal: true, key: 't' },
      { to: '/documents', icon: 'documents', en: 'Documents', es: 'Documentos', object: 'document', internal: true, key: 'f' },
    ],
  },
];

const SIDEBAR_KEY = 'rv-sidebar-open';

/**
 * The API on Vercel keeps no timers, so while someone has the CRM open it asks every few minutes for the work
 * that is due: lead alerts, reminders, automations and sync. The server runs each job only when it is due.
 */
function useBackgroundJobs(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    const tick = () => {
      if (document.visibilityState === 'hidden') return;
      void api.post('/jobs/tick').catch(() => undefined);
    };
    const first = window.setTimeout(tick, 15_000);
    const every = window.setInterval(tick, 5 * 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [signedIn]);
}

export function Shell() {
  const { me, can } = useSession();
  useBackgroundJobs(Boolean(me));
  const { tx } = useI18n();
  const location = useLocation();
  const [open, setOpen] = useState(() => localStorage.getItem(SIDEBAR_KEY) !== 'false');
  const paletteAreas = useMemo<PaletteArea[]>(
    () =>
      !me
        ? []
        : GROUPS.flatMap((g) => g.areas)
            .filter((a) => (!a.object || can(a.object, 'view')) && !(a.internal && me.role.isExternal))
            .map((a) => ({ to: a.to, icon: a.icon, label: tx(a.en, a.es), key: a.key })),
    [me, can, tx],
  );
  if (!me) return null;
  // Dates and money follow the agency's own settings (Settings > Agency).
  setAgencyPrefs(me.agency);
  return (
    <SidebarProvider
      open={open}
      onOpenChange={(o) => {
        localStorage.setItem(SIDEBAR_KEY, String(o));
        setOpen(o);
      }}
    >
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <header className="app-header sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/70 md:px-4">
          <SidebarTrigger className="-ml-1" aria-label={tx('Show or hide the menu', 'Mostrar u ocultar el menú')} />
          <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4 md:hidden" />
          <Link to="/" className="md:hidden" aria-label="REALVILLA">
            <Logo height={13} />
          </Link>
          <div className="ml-auto hidden w-full max-w-sm justify-end md:flex">
            <SearchButton />
          </div>
          <div className="ml-auto flex items-center gap-1 md:hidden">
            <SearchButton compact />
            <NotificationBell />
          </div>
        </header>
        <CommandPalette areas={paletteAreas} />
        {me.mustSetUpTwoFactor && location.pathname !== '/settings/profile' && (
          <div className="alert warn mx-4 mt-4 md:mx-8">
            {tx('Two-step sign-in is required for every account. ', 'La verificación en dos pasos es obligatoria para todas las cuentas. ')}
            <Link to="/settings/profile?tab=security" className="font-semibold underline">{tx('Turn it on now', 'Actívala ahora')}</Link>
          </div>
        )}
        <Suspense fallback={<Loading />}>
          <PageErrorBoundary>
            <Outlet />
          </PageErrorBoundary>
        </Suspense>
      </SidebarInset>
    </SidebarProvider>
  );
}

function AppSidebar() {
  const { me, can } = useSession();
  const { tx } = useI18n();
  const available = useIntegrationsAvailable();
  const unread = useQuery({
    queryKey: ['whatsapp-unread'],
    queryFn: () => api.get<{ count: number }>('/whatsapp/unread'),
    enabled: available.whatsappInbox && !!me && !me.role.isExternal,
    refetchInterval: 60_000,
  });
  const location = useLocation();
  const { setOpenMobile, isMobile, state } = useSidebar();
  useEffect(() => setOpenMobile(false), [location.pathname, setOpenMobile]);
  if (!me) return null;
  const visible = (a: Area) => (!a.object || can(a.object, 'view')) && !(a.internal && me.role.isExternal) && (!a.needs || available[a.needs]);
  const isActive = (to: string) => (to === '/' ? location.pathname === '/' : location.pathname === to || location.pathname.startsWith(`${to}/`));
  const collapsed = state === 'collapsed' && !isMobile;
  return (
    <Sidebar collapsible="icon" variant="sidebar" className="border-r-0">
      <SidebarHeader className="pt-4">
        <Link to="/" className={cn('flex flex-col gap-1 rounded-md px-2 py-1 no-underline', collapsed && 'items-center px-0')} aria-label="REALVILLA CRM">
          {collapsed ? (
            <LogoMark size={26} />
          ) : (
            <>
              <Logo height={16} light />
              <span className="text-[10px] font-bold tracking-[0.28em] text-sidebar-primary">CRM</span>
            </>
          )}
        </Link>
      </SidebarHeader>
      <SidebarContent className="no-scrollbar">
        {GROUPS.map((g) => {
          const areas = g.areas.filter(visible);
          if (!areas.length) return null;
          return (
            <SidebarGroup key={g.en} className="py-1">
              <SidebarGroupLabel className="text-[11px] tracking-[0.12em] text-sidebar-muted uppercase">{tx(g.en, g.es)}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {areas.map((a) => (
                    <SidebarMenuItem key={a.to}>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive(a.to)}
                        tooltip={tx(a.en, a.es)}
                        className="h-9 data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground data-[active=true]:shadow-[inset_2px_0_0_var(--sidebar-primary)] [&>svg]:size-[18px] data-[active=true]:[&>svg]:text-sidebar-primary"
                      >
                        <NavLink to={a.to} end={a.to === '/'}>
                          <Icon name={a.icon} />
                          <span>{tx(a.en, a.es)}</span>
                        </NavLink>
                      </SidebarMenuButton>
                      {a.to === '/whatsapp' && (unread.data?.count ?? 0) > 0 && (
                        <SidebarMenuBadge className="rounded-full bg-emerald-600 px-1.5 text-[11px] text-white tabular-nums">{unread.data!.count}</SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border pb-3">
        <div className={cn('flex items-center gap-1', collapsed && 'flex-col-reverse')}>
          <div className="min-w-0 flex-1">
            <UserMenu />
          </div>
          <div className="hidden md:block">
            <NotificationBell inSidebar />
          </div>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/** Captures the browser's install prompt so the profile menu can offer "Install app". */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let installEvent: InstallEvent | null = null;
const installListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallEvent;
    installListeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    installListeners.forEach((f) => f());
  });
}
function useInstallPrompt() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    installListeners.add(f);
    return () => void installListeners.delete(f);
  }, []);
  return installEvent;
}

/** Profile menu at the foot of the sidebar: language, dark mode, settings, install, sign out. */
function UserMenu() {
  const { me, refresh } = useSession();
  const { tx, pick, locale, setLocale } = useI18n();
  const { resolved, setMode } = useTheme();
  const { isMobile, state } = useSidebar();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const install = useInstallPrompt();
  const saveLocale = useMutation({
    mutationFn: (l: Locale) => api.patch('/me', { locale: l }),
    onSuccess: () => refresh(),
    onError: () => toast(tx('Could not save your language.', 'No se ha podido guardar el idioma.'), true),
  });
  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSettled: () => {
      // Clear the session first so nothing renders with an empty user (audit B6), then go to sign in.
      qc.setQueryData(ME_KEY, null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });
      navigate('/login', { replace: true });
    },
  });
  if (!me) return null;
  const name = `${me.user.firstName} ${me.user.lastName}`.trim();
  const changeLocale = (l: string) => {
    if (l !== 'es' && l !== 'en') return;
    setLocale(l);
    saveLocale.mutate(l);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          size="lg"
          className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
          tooltip={name}
        >
          <Avatar name={name} color={me.user.avatarColor} src={me.user.avatarUrl} size={32} className="rounded-lg" />
          <div className="grid min-w-0 flex-1 text-left leading-tight">
            <span className="truncate text-[13px] font-semibold">{name}</span>
            <span className="truncate text-xs text-sidebar-muted">{pick(me.role.nameEn, me.role.nameEs)}</span>
          </div>
          <ChevronsUpDownIcon className="ml-auto size-4 text-sidebar-muted" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-(--radix-dropdown-menu-trigger-width) min-w-60 rounded-lg"
        side={isMobile ? 'top' : state === 'collapsed' ? 'right' : 'top'}
        align="start"
        sideOffset={8}
      >
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
            <Avatar name={name} color={me.user.avatarColor} src={me.user.avatarUrl} size={32} className="rounded-lg" />
            <div className="grid min-w-0 flex-1 leading-tight">
              <span className="truncate font-semibold">{name}</span>
              <span className="truncate text-xs text-muted-foreground">{me.user.email}</span>
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <LanguagesIcon />
              {tx('Language', 'Idioma')}
              <span className="ml-auto text-xs text-muted-foreground">{locale === 'es' ? 'Español' : 'English'}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={locale} onValueChange={changeLocale}>
                <DropdownMenuRadioItem value="es">Español</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="en">English</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem
            onSelect={(e) => {
              e.preventDefault();
              setMode(resolved === 'dark' ? 'light' : 'dark');
            }}
          >
            <MoonIcon />
            {tx('Dark mode', 'Modo oscuro')}
            <Switch className="ml-auto" checked={resolved === 'dark'} tabIndex={-1} aria-hidden="true" />
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => navigate('/settings/profile')}>
            <UserRoundIcon />
            {tx('My profile', 'Mi perfil')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate('/settings')}>
            <SettingsIcon />
            {tx('Settings', 'Ajustes')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openHelp()}>
            <LifeBuoyIcon />
            {tx('Help and guides', 'Ayuda y guías')}
          </DropdownMenuItem>
          {install && (
            <DropdownMenuItem
              onSelect={async () => {
                await install.prompt();
                await install.userChoice;
              }}
            >
              <DownloadIcon />
              {tx('Install the app', 'Instalar la aplicación')}
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => logout.mutate()}>
          <LogOutIcon />
          {tx('Sign out', 'Cerrar sesión')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  objectKey: string | null;
  recordId: string | null;
  readAt: string | null;
  createdAt: string;
}

/** Where a notification about each kind of record opens. */
const RECORD_PATHS: Record<string, (id: string) => string> = {
  buyer: (id) => `/buyers/${id}`,
  owner: (id) => `/owners/${id}`,
  property: (id) => `/properties/${id}`,
  deal: (id) => `/deals/${id}`,
  task: () => '/tasks',
  event: () => '/calendar',
  document: () => '/documents',
};

function NotificationBell({ inSidebar }: { inSidebar?: boolean }) {
  const { tx, formatDate } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const sidebar = useSidebar();
  const q = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ items: NotificationItem[]; unread: number }>('/notifications'),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  const read = useMutation({
    mutationFn: (id?: string) => api.post(id ? `/notifications/${id}/read` : '/notifications/read'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const unread = q.data?.unread ?? 0;
  const go = (n: NotificationItem) => {
    if (!n.readAt) read.mutate(n.id);
    setOpen(false);
    if (n.type === 'whatsapp_message' && n.recordId) navigate(`/whatsapp?contact=${n.recordId}`);
    else if (n.objectKey && n.recordId && RECORD_PATHS[n.objectKey]) navigate(RECORD_PATHS[n.objectKey](n.recordId) + (n.type === 'collaboration_requested' ? '?tab=team' : ''));
    else if (n.type.startsWith('lead')) navigate('/leads');
    else if (n.type === 'calendar') navigate('/settings/profile?tab=calendars');
  };
  const collapsed = sidebar.state === 'collapsed' && !sidebar.isMobile;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            'relative size-9 shrink-0',
            inSidebar && 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
            inSidebar && collapsed && 'size-8',
          )}
          aria-label={tx(`Notifications, ${unread} unread`, `Notificaciones, ${unread} sin leer`)}
        >
          <BellIcon className="size-[18px]" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-none font-bold text-white tabular-nums">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side={inSidebar && !sidebar.isMobile ? 'right' : 'bottom'}
        align="end"
        sideOffset={10}
        className="w-[min(380px,calc(100vw-24px))] p-0"
      >
        <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
          <span className="font-semibold">{tx('Notifications', 'Notificaciones')}</span>
          <div className="flex items-center gap-1">
            {unread > 0 && (
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => read.mutate(undefined)}>
                <CheckCheckIcon className="size-3.5" />
                {tx('Mark all read', 'Marcar todo leído')}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={tx('Choose which notifications you get', 'Elegir qué notificaciones recibes')}
              title={tx('Notification settings', 'Ajustes de notificaciones')}
              onClick={() => {
                setOpen(false);
                navigate('/settings/profile?tab=notifications');
              }}
            >
              <SettingsIcon className="size-3.5" />
            </Button>
          </div>
        </div>
        <div className="max-h-[60dvh] overflow-y-auto">
          {q.data?.items.length ? (
            q.data.items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => go(n)}
                className={cn(
                  'flex w-full gap-3 border-b px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-muted/60',
                  !n.readAt && 'bg-accent/60',
                )}
              >
                <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand')} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{n.title}</span>
                  {n.body && <span className="block truncate text-xs text-muted-foreground">{n.body}</span>}
                  <span className="block text-xs text-muted-foreground">{formatDate(n.createdAt, true)}</span>
                </span>
              </button>
            ))
          ) : (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
              <BellIcon className="size-6 opacity-40" />
              {tx('Nothing new.', 'Nada nuevo.')}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function HomePage() {
  const { me, flag } = useSession();
  const { tx } = useI18n();
  const [hideSteps, setHideSteps] = useState(() => localStorage.getItem('rv-hide-getting-started') === '1');
  const [showAll, setShowAll] = useState(false);
  const done = useQuery({ queryKey: ['getting-started'], queryFn: () => api.get<Record<string, boolean>>('/auth/me/getting-started'), enabled: !!me && !hideSteps && !me.role.isExternal });
  if (!me) return null;
  // Outside partners get their own simple screen (brief: financial advisor, "Simple screen").
  if (me.role.isExternal) return <AdvisorHome />;
  // Greeting by the agency's own clock (Europe/Madrid), not the browser's.
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: agencyTimeZone() }).format(new Date()));
  const greet = hour >= 6 && hour < 13 ? tx('Good morning', 'Buenos días') : hour >= 13 && hour < 20 ? tx('Good afternoon', 'Buenas tardes') : tx('Good evening', 'Buenas noches');
  const steps = [
    flag('users.manage') && { to: '/settings/users', en: 'Invite your team', es: 'Invita a tu equipo', den: 'Send each person an invitation and pick their role.', des: 'Envía una invitación a cada persona y elige su rol.' },
    flag('roles.manage') && { to: '/settings/roles', en: 'Check what each role can see and do', es: 'Revisa qué puede ver y hacer cada rol', den: 'Agents, marketing and the financial advisor start with safe defaults.', des: 'Agentes, marketing y el asesor financiero empiezan con valores seguros.' },
    flag('settings.manage') && { to: '/settings/pipelines', en: 'Adjust your pipelines and lists', es: 'Ajusta tus embudos y listas', den: 'Stages for buyers, owners, properties and deals, plus your option lists.', des: 'Etapas de compradores, propietarios, inmuebles y operaciones, y tus listas.' },
    flag('settings.manage') && { to: '/settings/website', en: 'Bring in the website listings', es: 'Trae los anuncios de la web', den: 'Import every property from the website into the CRM. It only reads.', des: 'Importa todos los inmuebles de la web al CRM. Solo lee.' },
    flag('settings.manage') && { to: '/settings/import', en: 'Import your existing contacts', es: 'Importa tus contactos', den: 'Upload an Excel or CSV file of buyers or owners. Duplicates are checked first.', des: 'Sube un Excel o CSV de compradores o propietarios. Antes se revisan los duplicados.' },
    flag('settings.manage') && { to: '/settings/agency', en: 'Review agency settings', es: 'Revisa los ajustes de la agencia', den: 'Colleague visibility, lead assignment, session length and more.', des: 'Visibilidad entre compañeros, asignación de leads, duración de la sesión y más.' },
    { to: '/settings/profile', href: '/settings/profile?tab=security', en: 'Secure your account', es: 'Protege tu cuenta', den: 'Turn on two-step sign-in and check your active sessions.', des: 'Activa la verificación en dos pasos y revisa tus sesiones activas.' },
  ].filter(Boolean) as { to: string; href?: string; en: string; es: string; den: string; des: string }[];
  const finished = steps.filter((s) => done.data?.[s.to]).length;
  const allDone = !!done.data && finished === steps.length;
  const todo = steps.filter((s) => !done.data?.[s.to]);
  const visible = showAll ? steps : todo.slice(0, 3);
  const hide = () => {
    localStorage.setItem('rv-hide-getting-started', '1');
    setHideSteps(true);
  };
  // Low priority next to the day's work, so it sits in the side column, small and closable (audit, "Inicio").
  const gettingStarted = !hideSteps && !allDone && (
    <section className="card" aria-labelledby="gs-h">
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-1">
        <h3 id="gs-h">{tx('Getting started', 'Primeros pasos')}</h3>
        <Button variant="ghost" size="sm" onClick={hide}>{tx('Hide', 'Ocultar')}</Button>
      </div>
      {done.data && (
        <div className="px-4 pb-2">
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={finished}>
            <div className="h-full bg-[var(--brand)]" style={{ width: `${(finished / steps.length) * 100}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">{tx(`${finished} of ${steps.length} done`, `${finished} de ${steps.length} hechos`)}</p>
        </div>
      )}
      <ul className="divide-y border-t">
        {visible.map((s) => {
          const ok = !!done.data?.[s.to];
          return (
            <li key={s.to}>
              <Link to={s.href ?? s.to} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/50" title={tx(s.den, s.des)}>
                <span className={`grid size-5 shrink-0 place-items-center rounded-full border ${ok ? 'border-transparent bg-emerald-600 text-white' : 'border-border'}`} aria-hidden>
                  {ok && <CheckIcon className="size-3.5" />}
                </span>
                <span className={`min-w-0 flex-1 text-sm font-medium ${ok ? 'text-muted-foreground line-through' : ''}`}>{tx(s.en, s.es)}</span>
                <span className="sr-only">{ok ? tx('Done', 'Hecho') : tx('To do', 'Pendiente')}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {steps.length > visible.length || showAll ? (
        <button type="button" className="w-full border-t px-4 py-2 text-left text-sm text-muted-foreground hover:bg-accent/50" onClick={() => setShowAll((v) => !v)}>
          {showAll ? tx('Show fewer', 'Ver menos') : tx('See all steps', 'Ver todos los pasos')}
        </button>
      ) : null}
    </section>
  );
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{greet}, {me.user.firstName}</h1>
          <p>{tx('What needs you first, then your day.', 'Lo que te necesita primero, y después tu día.')}</p>
        </div>
        <Button variant="outline" asChild>
          <Link to="/dashboard">{flag('dashboard.agency') ? tx('Agency dashboard', 'Panel de la agencia') : tx('My figures', 'Mis cifras')}</Link>
        </Button>
      </div>
      <MyDayPanel
        aside={
          <>
            {gettingStarted}
            {flag('settings.manage') && hideSteps && (
              <button type="button" className="text-left text-sm text-muted-foreground underline-offset-4 hover:underline" onClick={() => (localStorage.removeItem('rv-hide-getting-started'), setHideSteps(false))}>
                {tx('Show getting started', 'Mostrar primeros pasos')}
              </button>
            )}
          </>
        }
      />
    </div>
  );
}
