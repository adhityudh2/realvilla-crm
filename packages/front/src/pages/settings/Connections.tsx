import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { Button } from '@/components/ui/button';
import { PlugIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CalendarCard } from './CalendarCard';
import { SettingsHeader, SettingsSection } from './Layout';

/**
 * The accounts each person connects for themselves, with one button each. What the whole agency shares (website,
 * portals, WhatsApp, Meta, e-signature) is set once by an admin in Agency integrations.
 */
export function ConnectionsPage() {
  const { tx } = useI18n();
  const manage = useSession().flag('settings.manage');
  return (
    <div className="flex flex-col gap-4">
      <SettingsHeader
        title={tx('My connections', 'Mis conexiones')}
        description={tx(
          'Accounts of your own that you link to the CRM. Each one is a single button: you choose your account on Google or Microsoft, allow access once, and you are back here connected.',
          'Cuentas tuyas que enlazas con el CRM. Cada una es un solo botón: eliges tu cuenta en Google o Microsoft, das acceso una vez y vuelves aquí ya conectado.',
        )}
      />
      <CalendarCard />
      <SettingsSection
        title={tx('Shared by the agency', 'Compartidas por la agencia')}
        description={tx(
          'The website, property portals, WhatsApp Business, Facebook and Instagram, and e-signature are one setup for the whole agency. You use them without connecting anything.',
          'La web, los portales inmobiliarios, WhatsApp Business, Facebook e Instagram y la firma electrónica son una sola configuración para toda la agencia. Las usas sin conectar nada.',
        )}
        action={
          manage ? (
            <Button asChild variant="outline" size="sm">
              <Link to="/settings/integrations">
                <PlugIcon />
                {tx('Agency integrations', 'Integraciones de la agencia')}
              </Link>
            </Button>
          ) : undefined
        }
      >
        <p className="text-sm text-muted-foreground">
          {manage
            ? tx('You manage them in Agency integrations.', 'Las gestionas en Integraciones de la agencia.')
            : tx('An admin manages them. Ask one if something there is not working.', 'Las gestiona un administrador. Pregúntale si algo no funciona.')}
        </p>
      </SettingsSection>
    </div>
  );
}
