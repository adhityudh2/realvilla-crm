import { NavLink, Outlet } from 'react-router-dom';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';

export function SettingsLayout() {
  const { flag } = useSession();
  const { tx } = useI18n();
  const admin = [
    flag('users.manage') && { to: 'users', en: 'Users', es: 'Usuarios' },
    flag('roles.manage') && { to: 'roles', en: 'Roles and permissions', es: 'Roles y permisos' },
    flag('settings.manage') && { to: 'pipelines', en: 'Pipelines', es: 'Embudos' },
    flag('settings.manage') && { to: 'lists', en: 'Lists', es: 'Listas' },
    flag('settings.manage') && { to: 'tags', en: 'Tags', es: 'Etiquetas' },
    flag('settings.manage') && { to: 'fields', en: 'Fields', es: 'Campos' },
    flag('settings.manage') && { to: 'website', en: 'Website', es: 'Web' },
    flag('settings.manage') && { to: 'import', en: 'Import contacts', es: 'Importar contactos' },
    flag('settings.manage') && { to: 'automations', en: 'Automations', es: 'Automatizaciones' },
    flag('settings.manage') && { to: 'commissions', en: 'Commissions', es: 'Comisiones' },
    flag('settings.manage') && { to: 'agency', en: 'Agency', es: 'Agencia' },
    flag('settings.manage') && { to: 'integrations', en: 'Integrations', es: 'Integraciones' },
    flag('settings.manage') && { to: 'document-templates', en: 'Document templates', es: 'Plantillas de documentos' },
    flag('audit.read') && { to: 'audit', en: 'Activity log', es: 'Registro de actividad' },
  ].filter(Boolean) as { to: string; en: string; es: string }[];
  return (
    <div className="page">
      <div className="page-head"><h1>{tx('Settings', 'Ajustes')}</h1></div>
      <div className="settings">
        <nav className="settings-nav">
          <div className="label">{tx('You', 'Tú')}</div>
          <NavLink to="profile">{tx('Profile and security', 'Perfil y seguridad')}</NavLink>
          {admin.length > 0 && <div className="label">{tx('Agency', 'Agencia')}</div>}
          {admin.map((a) => (
            <NavLink key={a.to} to={a.to}>{tx(a.en, a.es)}</NavLink>
          ))}
        </nav>
        <div style={{ minWidth: 0 }}><Outlet /></div>
      </div>
    </div>
  );
}
