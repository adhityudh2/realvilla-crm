import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ObjectKey } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { ME_KEY, useSession } from '../auth';
import { useI18n } from '../i18n';
import { Avatar, Icon, Logo } from '../ui';
import { AdvisorHome } from './reports/AdvisorHome';
import { MyDayPanel } from './work/MyDay';

/** Areas of the CRM. Areas that later phases build are shown but not yet clickable. */
interface Area {
  to: string;
  icon: string;
  en: string;
  es: string;
  ready: boolean;
  object?: ObjectKey;
  /** Shown to the agency's own staff only, never to outside partners such as the financial advisor. */
  internal?: boolean;
  phase?: number;
}

const AREAS: Area[] = [
  { to: '/', icon: 'home', en: 'Home', es: 'Inicio', ready: true },
  { to: '/dashboard', icon: 'chart', en: 'Dashboard', es: 'Panel', ready: true, internal: true },
  { to: '/buyers', icon: 'buyers', en: 'Buyers', es: 'Compradores', ready: true, object: 'buyer' },
  { to: '/owners', icon: 'owners', en: 'Owners', es: 'Propietarios', ready: true, object: 'owner', internal: true },
  { to: '/leads', icon: 'leads', en: 'Website leads', es: 'Leads de la web', ready: true, internal: true },
  { to: '/properties', icon: 'properties', en: 'Properties', es: 'Inmuebles', ready: true, object: 'property', internal: true },
  { to: '/deals', icon: 'deals', en: 'Deals', es: 'Operaciones', ready: true, object: 'deal', internal: true },
  { to: '/calendar', icon: 'calendar', en: 'Calendar', es: 'Agenda', ready: true, object: 'event', internal: true },
  { to: '/tasks', icon: 'tasks', en: 'Tasks', es: 'Tareas', ready: true, object: 'task', internal: true },
  { to: '/documents', icon: 'documents', en: 'Documents', es: 'Documentos', ready: true, object: 'document', internal: true },
  { to: '/marketing', icon: 'marketing', en: 'Marketing', es: 'Marketing', ready: true, object: 'template', internal: true },
];

export function Shell() {
  const { me, can } = useSession();
  const { tx, pick } = useI18n();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  useEffect(() => setOpen(false), [location.pathname]);
  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSettled: async () => {
      qc.clear();
      await qc.invalidateQueries({ queryKey: ME_KEY });
      navigate('/login', { replace: true });
    },
  });
  if (!me) return null;
  const name = `${me.user.firstName} ${me.user.lastName}`.trim();
  return (
    <div className={`shell${open ? ' nav-open' : ''}`}>
      <aside className="sidebar" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
        <Link to="/" className="brand" style={{ textDecoration: 'none' }}>
          <Logo height={17} light />
          <small>CRM</small>
        </Link>
        {AREAS.filter((a) => (!a.object || can(a.object, 'view')) && !(a.internal && me.role.isExternal)).map((a) =>
          a.ready ? (
            <NavLink key={a.to} to={a.to} end={a.to === '/'} className="nav-link">
              <Icon name={a.icon} />
              {tx(a.en, a.es)}
            </NavLink>
          ) : (
            <span key={a.to} className="nav-link disabled" title={tx(`Coming in phase ${a.phase}`, `Llega en la fase ${a.phase}`)}>
              <Icon name={a.icon} />
              {tx(a.en, a.es)}
              <span className="nav-soon">{tx('Soon', 'Pronto')}</span>
            </span>
          ),
        )}
        <div className="nav-section">{tx('Account', 'Cuenta')}</div>
        <NavLink to="/settings" className="nav-link">
          <Icon name="settings" />
          {tx('Settings', 'Ajustes')}
        </NavLink>
        <div className="sidebar-foot">
          <Avatar name={name} color={me.user.avatarColor} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
            <div className="small" style={{ color: '#8f8a80' }}>{pick(me.role.nameEn, me.role.nameEs)}</div>
          </div>
          <button className="btn ghost small" style={{ color: '#e9e6df' }} onClick={() => logout.mutate()} title={tx('Sign out', 'Cerrar sesión')} aria-label={tx('Sign out', 'Cerrar sesión')}>
            <span style={{ width: 18, height: 18, display: 'inline-flex' }}><Icon name="logout" /></span>
          </button>
        </div>
      </aside>
      <div className="main">
        <div className="topbar">
          <button onClick={() => setOpen(true)} aria-label={tx('Open menu', 'Abrir menú')}>
            <span style={{ width: 22, height: 22, display: 'inline-flex' }}><Icon name="menu" /></span>
          </button>
          <Logo height={14} light />
        </div>
        {me.mustSetUpTwoFactor && location.pathname !== '/settings/profile' && (
          <div className="alert warn" style={{ margin: '16px 32px 0', borderRadius: 8 }}>
            {tx('Your role requires two-step sign-in. ', 'Tu rol exige la verificación en dos pasos. ')}
            <Link to="/settings/profile">{tx('Turn it on now', 'Actívala ahora')}</Link>
          </div>
        )}
        <NotificationBell />
        <Outlet />
      </div>
    </div>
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

const RECORD_PATHS: Record<string, string> = { buyer: '/buyers', owner: '/owners', property: '/properties' };

function NotificationBell() {
  const { tx, formatDate } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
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
    if (n.objectKey && n.recordId && RECORD_PATHS[n.objectKey]) navigate(`${RECORD_PATHS[n.objectKey]}/${n.recordId}`);
    else if (n.type === 'lead_error') navigate('/leads');
  };
  return (
    <div className="bell">
      <button className="bell-btn" onClick={() => setOpen(!open)} aria-label={tx(`Notifications, ${unread} unread`, `Notificaciones, ${unread} sin leer`)}>
        <span style={{ width: 18, height: 18, display: 'inline-flex' }}><Icon name="bell" /></span>
        {unread > 0 && <span className="bell-count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="bell-panel">
          <div className="row between" style={{ padding: '10px 14px', borderBottom: '1px solid var(--line)' }}>
            <strong>{tx('Notifications', 'Notificaciones')}</strong>
            {unread > 0 && <button className="btn ghost small" onClick={() => read.mutate(undefined)}>{tx('Mark all read', 'Marcar todo leído')}</button>}
          </div>
          {q.data?.items.length ? q.data.items.map((n) => (
            <a key={n.id} href="#" className={`bell-item${n.readAt ? '' : ' unread'}`} onClick={(e) => (e.preventDefault(), go(n))}>
              <div style={{ fontWeight: 600 }}>{n.title}</div>
              {n.body && <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.body}</div>}
              <div className="small muted">{formatDate(n.createdAt, true)}</div>
            </a>
          )) : <div className="empty">{tx('Nothing new.', 'Nada nuevo.')}</div>}
        </div>
      )}
    </div>
  );
}

export function HomePage() {
  const { me, flag } = useSession();
  const { tx } = useI18n();
  if (!me) return null;
  // Outside partners get their own simple screen (brief: financial advisor, "Simple screen").
  if (me.role.isExternal) return <AdvisorHome />;
  const hour = new Date().getHours();
  const greet = hour < 13 ? tx('Good morning', 'Buenos días') : hour < 20 ? tx('Good afternoon', 'Buenas tardes') : tx('Good evening', 'Buenas noches');
  const steps = [
    flag('users.manage') && { to: '/settings/users', en: 'Invite your team', es: 'Invita a tu equipo', den: 'Send each person an invitation and pick their role.', des: 'Envía una invitación a cada persona y elige su rol.' },
    flag('roles.manage') && { to: '/settings/roles', en: 'Check what each role can see and do', es: 'Revisa qué puede ver y hacer cada rol', den: 'Agents, marketing and the financial advisor start with safe defaults.', des: 'Agentes, marketing y el asesor financiero empiezan con valores seguros.' },
    flag('settings.manage') && { to: '/settings/pipelines', en: 'Adjust your pipelines and lists', es: 'Ajusta tus embudos y listas', den: 'Stages for buyers, owners, properties and deals, plus your option lists.', des: 'Etapas de compradores, propietarios, inmuebles y operaciones, y tus listas.' },
    flag('settings.manage') && { to: '/settings/website', en: 'Bring in the website listings', es: 'Trae los anuncios de la web', den: 'Import every property from the website into the CRM. It only reads.', des: 'Importa todos los inmuebles de la web al CRM. Solo lee.' },
    flag('settings.manage') && { to: '/settings/import', en: 'Import your existing contacts', es: 'Importa tus contactos', den: 'Upload an Excel or CSV file of buyers or owners. Duplicates are checked first.', des: 'Sube un Excel o CSV de compradores o propietarios. Antes se revisan los duplicados.' },
    flag('settings.manage') && { to: '/settings/agency', en: 'Review agency settings', es: 'Revisa los ajustes de la agencia', den: 'Colleague visibility, lead assignment, session length and more.', des: 'Visibilidad entre compañeros, asignación de leads, duración de la sesión y más.' },
    { to: '/settings/profile', en: 'Secure your account', es: 'Protege tu cuenta', den: 'Turn on two-step sign-in and check your active sessions.', des: 'Activa la verificación en dos pasos y revisa tus sesiones activas.' },
  ].filter(Boolean) as { to: string; en: string; es: string; den: string; des: string }[];
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{greet}, {me.user.firstName}</h1>
          <p>{tx('Your appointments and tasks for today.', 'Tus citas y tareas de hoy.')}</p>
        </div>
        <Link className="btn" to="/dashboard">{flag('dashboard.agency') ? tx('Agency dashboard', 'Panel de la agencia') : tx('My figures', 'Mis cifras')}</Link>
      </div>
      <MyDayPanel />
      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-pad" style={{ paddingBottom: 8 }}><h3>{tx('Getting started', 'Primeros pasos')}</h3></div>
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {steps.map((s) => (
                <tr key={s.to}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{tx(s.en, s.es)}</div>
                    <div className="small muted">{tx(s.den, s.des)}</div>
                  </td>
                  <td style={{ textAlign: 'right' }}><Link className="btn small" to={s.to}>{tx('Open', 'Abrir')}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
