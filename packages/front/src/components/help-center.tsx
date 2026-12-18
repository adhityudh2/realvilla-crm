import { BookOpenIcon, KeyboardIcon, LifeBuoyIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useI18n } from '../i18n';

const OPEN_EVENT = 'rv:open-help';

/** Opens the help panel from anywhere (profile menu, command palette). */
export const openHelp = () => window.dispatchEvent(new Event(OPEN_EVENT));

interface Topic {
  key: string;
  /** Pages where this topic opens first. */
  paths: string[];
  title: { en: string; es: string };
  steps: { en: string; es: string }[];
  /** A page that does what the topic explains. */
  go?: { to: string; en: string; es: string };
}

const TOPICS: Topic[] = [
  {
    key: 'start',
    paths: ['/'],
    title: { en: 'Getting started', es: 'Primeros pasos' },
    steps: [
      { en: 'Home lists what needs you today: overdue tasks, appointments and new leads.', es: 'Inicio muestra lo que te necesita hoy: tareas atrasadas, citas y leads nuevos.' },
      { en: 'The getting-started list on Home walks you through photo, security and your first records.', es: 'La lista de primeros pasos de Inicio te guía con la foto, la seguridad y tus primeros registros.' },
      { en: 'Press Ctrl K (⌘ K on a Mac) to find any record or jump to any page.', es: 'Pulsa Ctrl K (⌘ K en Mac) para buscar cualquier registro o ir a cualquier página.' },
    ],
  },
  {
    key: 'contacts',
    paths: ['/buyers', '/owners', '/leads'],
    title: { en: 'Buyers, owners and leads', es: 'Compradores, propietarios y leads' },
    steps: [
      { en: 'Move a contact along with the stage bar at the top of their page.', es: 'Avanza un contacto con la barra de etapas de la parte superior de su ficha.' },
      { en: 'Tick rows in the list to reassign, change the stage or export several at once.', es: 'Marca filas en la lista para reasignar, cambiar la etapa o exportar varias a la vez.' },
      { en: 'Set filters, then save them as a view to find them again in one click.', es: 'Aplica filtros y guárdalos como vista para volver a ellos con un clic.' },
      { en: 'Every website form shows in Website leads, with the buyer or owner it went to.', es: 'Cada formulario de la web aparece en Leads de la web, con el comprador o propietario al que fue.' },
    ],
    go: { to: '/buyers', en: 'Open buyers', es: 'Abrir compradores' },
  },
  {
    key: 'properties',
    paths: ['/properties'],
    title: { en: 'Properties and the website', es: 'Inmuebles y la web' },
    steps: [
      { en: 'Fill in the listing tab, then send it for review to publish it on the website.', es: 'Completa la pestaña Anuncio y envíala a revisión para publicarla en la web.' },
      { en: 'The Buyers tab shows who fits the property and lets you send it to them.', es: 'La pestaña Interesados muestra quién encaja con el inmueble y te deja enviárselo.' },
      { en: 'Brochures and social posts are in the property’s “…” menu.', es: 'Los folletos y publicaciones sociales están en el menú «…» del inmueble.' },
    ],
    go: { to: '/properties', en: 'Open properties', es: 'Abrir inmuebles' },
  },
  {
    key: 'deals',
    paths: ['/deals'],
    title: { en: 'Deals and commissions', es: 'Operaciones y comisiones' },
    steps: [
      { en: 'The button at the top right moves a deal to its next step and says what that step needs.', es: 'El botón de arriba a la derecha avanza la operación al siguiente paso y dice qué necesita.' },
      { en: 'Missing documents show as a notice on the summary; add them in Documents.', es: 'Los documentos que faltan aparecen como aviso en el resumen; añádelos en Documentos.' },
      { en: 'Commissions shows what each deal earns, for you or for the agency.', es: 'Comisiones muestra lo que genera cada operación, para ti o para la agencia.' },
    ],
    go: { to: '/deals', en: 'Open deals', es: 'Abrir operaciones' },
  },
  {
    key: 'team',
    paths: ['/tasks', '/calendar'],
    title: { en: 'Working with your team', es: 'Trabajar con tu equipo' },
    steps: [
      { en: 'In a record’s Activity tab, write a comment and type @ to bring a colleague in.', es: 'En la pestaña Actividad de un registro, escribe un comentario y usa @ para avisar a un compañero.' },
      { en: 'Only colleagues who can open the record are notified; you are told if someone was not.', es: 'Solo reciben aviso los compañeros que pueden abrir el registro; te avisamos si alguien no lo recibió.' },
      { en: 'Tasks and appointments added from a record stay linked to it.', es: 'Las tareas y citas creadas desde un registro quedan enlazadas a él.' },
    ],
    go: { to: '/tasks', en: 'Open tasks', es: 'Abrir tareas' },
  },
  {
    key: 'account',
    paths: ['/settings'],
    title: { en: 'Your account', es: 'Tu cuenta' },
    steps: [
      { en: 'Change your photo, language and notifications in My profile.', es: 'Cambia tu foto, idioma y notificaciones en Mi perfil.' },
      { en: 'Turn on two-step sign-in and close sessions on other devices in the Security tab.', es: 'Activa la verificación en dos pasos y cierra sesiones en otros dispositivos en la pestaña Seguridad.' },
      { en: 'Dark mode and the language switch are in the menu under your name.', es: 'El modo oscuro y el idioma están en el menú bajo tu nombre.' },
    ],
    go: { to: '/settings/profile', en: 'Open my profile', es: 'Abrir mi perfil' },
  },
  {
    key: 'data',
    paths: [],
    title: { en: 'Importing and exporting', es: 'Importar y exportar' },
    steps: [
      { en: 'Bring contacts in from a spreadsheet in Settings, Import contacts.', es: 'Trae contactos desde una hoja de cálculo en Ajustes, Importar contactos.' },
      { en: 'Export a list to CSV from its “…” menu, or only the rows you ticked.', es: 'Exporta una lista a CSV desde su menú «…», o solo las filas que marques.' },
    ],
  },
];

/**
 * Short guides to the CRM's main jobs, opened from the profile menu or the command palette. The topic for the
 * page you are on opens first.
 */
export function HelpCenter({ onShortcuts }: { onShortcuts: () => void }) {
  const { tx, pick } = useI18n();
  const L = (x: { en: string; es: string }) => pick(x.en, x.es);
  const [open, setOpen] = useState(false);
  const [openItems, setOpenItems] = useState<string[]>([]);
  const location = useLocation();
  const navigate = useNavigate();

  const current = useMemo(() => {
    const path = location.pathname;
    const hit = TOPICS.filter((t) => t.paths.some((p) => (p === '/' ? path === '/' : path === p || path.startsWith(`${p}/`))));
    return hit[0]?.key ?? 'start';
  }, [location.pathname]);

  useEffect(() => {
    const onOpen = () => {
      setOpenItems([current]);
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, [current]);

  const topics = [...TOPICS].sort((a, b) => (a.key === current ? -1 : b.key === current ? 1 : 0));

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent className="w-full gap-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle className="flex items-center gap-2">
            <LifeBuoyIcon className="size-4" />
            {tx('Help', 'Ayuda')}
          </SheetTitle>
          <SheetDescription>{tx('Short guides to the main jobs in the CRM.', 'Guías breves para las tareas principales del CRM.')}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4">
          <Accordion type="multiple" value={openItems} onValueChange={setOpenItems}>
            {topics.map((t) => (
              <AccordionItem key={t.key} value={t.key}>
                <AccordionTrigger className="font-sans">
                  <span className="flex items-center gap-2">
                    <BookOpenIcon className="size-4 text-muted-foreground" />
                    {L(t.title)}
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <ol className="m-0 flex list-decimal flex-col gap-2 pl-5 text-sm">
                    {t.steps.map((s, i) => <li key={i}>{L(s)}</li>)}
                  </ol>
                  {t.go && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3"
                      onClick={() => {
                        setOpen(false);
                        navigate(t.go!.to);
                      }}
                    >
                      {L(t.go)}
                    </Button>
                  )}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
        <div className="flex items-center justify-between gap-2 border-t p-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            {tx('Shortcuts:', 'Atajos:')} <Kbd>?</Kbd>
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setOpen(false);
              onShortcuts();
            }}
          >
            <KeyboardIcon />
            {tx('See all shortcuts', 'Ver todos los atajos')}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
