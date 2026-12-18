import type { ReactNode } from 'react';
import {
  Building2Icon,
  FileTextIcon,
  GlobeIcon,
  HistoryIcon,
  KanbanIcon,
  ListIcon,
  PercentIcon,
  PlugIcon,
  ShieldCheckIcon,
  TagIcon,
  TextCursorInputIcon,
  UploadIcon,
  UserIcon,
  UsersIcon,
  ZapIcon,
  LinkIcon,
  type LucideIcon,
} from 'lucide-react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useSession } from '../../auth';
import { SelectField } from '../../components/select-field';
import { useI18n } from '../../i18n';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface Item {
  to: string;
  en: string;
  es: string;
  icon: LucideIcon;
  show: boolean;
}
interface Group {
  en: string;
  es: string;
  items: Item[];
}

/** Settings pages, grouped the way people look for them: their own account, the team, how records are shaped, the agency, and connections. */
function useGroups(): Group[] {
  const { flag } = useSession();
  const settings = flag('settings.manage');
  const groups: Group[] = [
    {
      en: 'You',
      es: 'Tú',
      items: [
        { to: 'profile', en: 'Profile and security', es: 'Perfil y seguridad', icon: UserIcon, show: true },
        { to: 'connections', en: 'My connections', es: 'Mis conexiones', icon: LinkIcon, show: true },
      ],
    },
    {
      en: 'Team',
      es: 'Equipo',
      items: [
        { to: 'users', en: 'Users', es: 'Usuarios', icon: UsersIcon, show: flag('users.manage') },
        { to: 'roles', en: 'Roles and permissions', es: 'Roles y permisos', icon: ShieldCheckIcon, show: flag('roles.manage') },
        { to: 'audit', en: 'Activity log', es: 'Registro de actividad', icon: HistoryIcon, show: flag('audit.read') },
      ],
    },
    {
      en: 'Records',
      es: 'Registros',
      items: [
        { to: 'pipelines', en: 'Pipelines', es: 'Embudos', icon: KanbanIcon, show: settings },
        { to: 'fields', en: 'Fields', es: 'Campos', icon: TextCursorInputIcon, show: settings },
        { to: 'lists', en: 'Lists', es: 'Listas', icon: ListIcon, show: settings },
        { to: 'tags', en: 'Tags', es: 'Etiquetas', icon: TagIcon, show: settings },
        { to: 'import', en: 'Import contacts', es: 'Importar contactos', icon: UploadIcon, show: settings },
      ],
    },
    {
      en: 'Agency',
      es: 'Agencia',
      items: [
        { to: 'agency', en: 'Agency', es: 'Agencia', icon: Building2Icon, show: settings },
        { to: 'commissions', en: 'Commissions', es: 'Comisiones', icon: PercentIcon, show: settings },
        { to: 'document-templates', en: 'Document templates', es: 'Plantillas de documentos', icon: FileTextIcon, show: settings },
        { to: 'automations', en: 'Automations', es: 'Automatizaciones', icon: ZapIcon, show: settings },
      ],
    },
    {
      en: 'Agency platform',
      es: 'Plataforma de la agencia',
      items: [
        { to: 'website', en: 'Website', es: 'Web', icon: GlobeIcon, show: settings },
        { to: 'integrations', en: 'Agency integrations', es: 'Integraciones de la agencia', icon: PlugIcon, show: settings },
      ],
    },
  ];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => i.show) })).filter((g) => g.items.length > 0);
}

export function SettingsLayout() {
  const { tx } = useI18n();
  const groups = useGroups();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const items = groups.flatMap((g) => g.items);
  const current = items.find((i) => pathname.includes(`/settings/${i.to}`))?.to ?? '';
  return (
    <div className="page">
      <div className="page-head"><h1>{tx('Settings', 'Ajustes')}</h1></div>
      <div className="grid items-start gap-3 md:grid-cols-[220px_minmax(0,1fr)] md:gap-7">
        {/* Phones: one picker instead of a long row of links that scrolls sideways. */}
        <div className="md:hidden">
          <SelectField
            aria-label={tx('Settings section', 'Sección de ajustes')}
            value={current}
            onChange={(to) => navigate(to)}
            options={groups.flatMap((g, gi) => g.items.map((i, ii) => ({ value: i.to, label: `${tx(g.en, g.es)} · ${tx(i.en, i.es)}`, separator: gi > 0 && ii === 0 })))}
          />
        </div>
        <nav className="sticky top-[72px] hidden flex-col gap-0.5 md:flex" aria-label={tx('Settings', 'Ajustes')}>
          {groups.map((g) => (
            <div key={g.en} className="mb-2 flex flex-col gap-0.5">
              <div className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">{tx(g.en, g.es)}</div>
              {g.items.map((i) => (
                <NavLink
                  key={i.to}
                  to={i.to}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground no-underline transition-colors hover:bg-accent hover:text-foreground',
                      isActive && 'bg-accent text-foreground shadow-[inset_2px_0_0_var(--brand)]',
                    )
                  }
                >
                  <i.icon className="size-4 shrink-0" />
                  <span className="truncate">{tx(i.en, i.es)}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="min-w-0"><Outlet /></div>
      </div>
    </div>
  );
}

/** One header for every settings page: title and a line on the left, at most one main button on the right. */
export function SettingsHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h2>{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

/** A block of related settings: a small uppercase title, one line on what it does, then its fields. */
export function SettingsSection({ title, description, action, children, className }: { title: string; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className="gap-0 py-0">
      <div className="flex items-start justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h3>{title}</h3>
          {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      <CardContent className={cn('flex flex-col gap-4 px-4 py-4 sm:px-5', className)}>{children}</CardContent>
    </Card>
  );
}
