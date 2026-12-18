/**
 * The help guides: what each part of the CRM does and how the everyday jobs flow from one to the next.
 * Each guide can have a short screen recording (public/tutorials/<video>.mp4), made by scripts/tutorials.mjs.
 * Keywords include the words people actually type, in English, Spanish and Indonesian.
 */

type L = { en: string; es: string };

export interface HelpSection {
  key: string;
  title: L;
}

export interface Guide {
  key: string;
  section: string;
  title: L;
  /** One or two sentences: what it is for. */
  summary: L;
  steps: L[];
  /** Things that are good to know but not a step. */
  tips?: L[];
  keywords?: string;
  /** Pages where this guide opens first. */
  paths?: string[];
  /** File name in /tutorials, without .mp4. */
  video?: string;
  go?: { to: string } & L;
}

export const SECTIONS: HelpSection[] = [
  { key: 'start', title: { en: 'Getting started', es: 'Primeros pasos' } },
  { key: 'workflows', title: { en: 'Workflows, start to finish', es: 'Flujos de trabajo completos' } },
  { key: 'contacts', title: { en: 'Buyers, owners and leads', es: 'Compradores, propietarios y leads' } },
  { key: 'properties', title: { en: 'Properties and the website', es: 'Inmuebles y la web' } },
  { key: 'deals', title: { en: 'Deals and commissions', es: 'Operaciones y comisiones' } },
  { key: 'work', title: { en: 'Tasks, calendar and team', es: 'Tareas, agenda y equipo' } },
  { key: 'documents', title: { en: 'Documents and signatures', es: 'Documentos y firmas' } },
  { key: 'marketing', title: { en: 'Marketing', es: 'Marketing' } },
  { key: 'messaging', title: { en: 'WhatsApp and email', es: 'WhatsApp y email' } },
  { key: 'admin', title: { en: 'Settings for admins', es: 'Ajustes para administradores' } },
  { key: 'account', title: { en: 'Your account', es: 'Tu cuenta' } },
];

export const GUIDES: Guide[] = [
  // ---------- getting started ----------
  {
    key: 'tour',
    section: 'start',
    paths: ['/'],
    video: '01-getting-started',
    title: { en: 'A quick tour of the CRM', es: 'Un recorrido rápido por el CRM' },
    summary: {
      en: 'Home shows what needs you today. The menu on the left leads to every part of the CRM, and Ctrl K finds anything.',
      es: 'Inicio muestra lo que te necesita hoy. El menú de la izquierda lleva a cada parte del CRM y Ctrl K lo encuentra todo.',
    },
    steps: [
      { en: 'Open Home to see overdue tasks, today’s appointments and new leads waiting for a first contact.', es: 'Abre Inicio para ver tareas atrasadas, citas de hoy y leads nuevos pendientes de primer contacto.' },
      { en: 'Use the menu on the left: Buyers, Owners, Properties, Deals, Website leads, WhatsApp, Marketing, Documents, Tasks and Calendar.', es: 'Usa el menú de la izquierda: Compradores, Propietarios, Inmuebles, Operaciones, Leads de la web, WhatsApp, Marketing, Documentos, Tareas y Agenda.' },
      { en: 'Press Ctrl K (⌘ K on a Mac) and type a name, reference, phone or email to jump straight to a record.', es: 'Pulsa Ctrl K (⌘ K en Mac) y escribe un nombre, referencia, teléfono o email para ir directo a un registro.' },
      { en: 'The same box finds these guides: type what you want to do, such as “new deal”.', es: 'La misma caja encuentra estas guías: escribe lo que quieres hacer, como «nueva operación».' },
      { en: 'Open Help from the menu under your name whenever you need it. The guide for the page you are on opens first.', es: 'Abre Ayuda desde el menú bajo tu nombre cuando la necesites. Se abre primero la guía de la página en la que estás.' },
    ],
    tips: [
      { en: 'Press ? to see every keyboard shortcut, such as G then B for Buyers.', es: 'Pulsa ? para ver todos los atajos, como G y luego B para Compradores.' },
      { en: 'What you see depends on your role. If a menu item or button is missing, your role does not include it.', es: 'Lo que ves depende de tu rol. Si falta un elemento del menú o un botón, tu rol no lo incluye.' },
    ],
    keywords: 'start home dashboard search find ctrl k mulai beranda cari menu inicio buscar',
    go: { to: '/', en: 'Open Home', es: 'Abrir Inicio' },
  },
  {
    key: 'phone',
    section: 'start',
    video: '18-phone-navigation',
    title: { en: 'Using the CRM on a phone', es: 'Usar el CRM en el móvil' },
    summary: { en: 'Everything works on a phone. The menu folds away and record pages have a Back button.', es: 'Todo funciona en el móvil. El menú se pliega y las fichas tienen un botón Atrás.' },
    steps: [
      { en: 'Tap the menu button at the top left to open the menu.', es: 'Toca el botón de menú arriba a la izquierda para abrir el menú.' },
      { en: 'Open a buyer, owner, property or deal. Back at the top returns you to the list you came from, with its filters.', es: 'Abre un comprador, propietario, inmueble u operación. Atrás, arriba, te devuelve a la lista de la que venías, con sus filtros.' },
      { en: 'Swipe the tabs of a record sideways to see them all.', es: 'Desliza las pestañas de una ficha hacia un lado para verlas todas.' },
    ],
    keywords: 'mobile phone back button hp ponsel kembali tombol móvil atrás',
  },

  // ---------- workflows ----------
  {
    key: 'flow-buyer',
    section: 'workflows',
    video: '03-website-leads',
    title: { en: 'From a website enquiry to a sale', es: 'De una consulta en la web a la venta' },
    summary: {
      en: 'The whole journey of a buyer: the form on the website, the first contact, matching homes, the offer and the deed.',
      es: 'El recorrido completo de un comprador: el formulario de la web, el primer contacto, inmuebles que encajan, la oferta y la escritura.',
    },
    steps: [
      { en: 'A visitor sends a form on the website. It shows in Website leads, and the CRM creates or updates the buyer.', es: 'Un visitante envía un formulario en la web. Aparece en Leads de la web y el CRM crea o actualiza el comprador.' },
      { en: 'The buyer starts at New lead and Home lists them until someone logs a first call, WhatsApp, email or meeting.', es: 'El comprador empieza en Nuevo lead e Inicio lo muestra hasta que alguien registra una primera llamada, WhatsApp, email o reunión.' },
      { en: 'Fill in what they are looking for (budget, zones, type) in their Search tab. Their Summary then lists the homes that fit.', es: 'Rellena lo que busca (presupuesto, zonas, tipo) en su pestaña Búsqueda. Su Resumen muestra entonces los inmuebles que encajan.' },
      { en: 'Send them those properties by email or WhatsApp, and book viewings as appointments.', es: 'Envíale esos inmuebles por email o WhatsApp y reserva visitas como citas.' },
      { en: 'When they make an offer, start a deal. The buyer, owner and property then move with the deal: Negotiating, Reserved, Purchased.', es: 'Cuando hagan una oferta, abre una operación. El comprador, el propietario y el inmueble avanzan con ella: Negociando, Reservado, Comprado.' },
      { en: 'Move the deal through its steps up to Completed. The commission is worked out on the deal.', es: 'Avanza la operación por sus pasos hasta Completada. La comisión se calcula en la operación.' },
    ],
    keywords: 'workflow journey process lead to sale alur proses penjualan flujo proceso venta',
  },
  {
    key: 'flow-owner',
    section: 'workflows',
    video: '12-owners-and-owner-report',
    title: { en: 'From a valuation request to a listing', es: 'De una solicitud de valoración al anuncio' },
    summary: { en: 'How an owner who wants to sell becomes a live listing on the website.', es: 'Cómo un propietario que quiere vender se convierte en un anuncio en la web.' },
    steps: [
      { en: 'A valuation form on the website creates an owner at New lead, with the address they gave.', es: 'Un formulario de valoración en la web crea un propietario en Nuevo lead, con la dirección que indicó.' },
      { en: 'Book the valuation visit as an appointment and move the owner to Valuation scheduled, then Valuation done.', es: 'Reserva la visita de valoración como cita y pasa al propietario a Valoración programada y luego a Valoración hecha.' },
      { en: 'Send your proposal and, once the agreement is signed, record its type, fee and dates. Agreement signed asks for them.', es: 'Envía tu propuesta y, cuando se firme el acuerdo, registra su tipo, honorarios y fechas. Acuerdo firmado los pide.' },
      { en: 'Create the property from the owner, fill in the listing and photos, and publish it on the website.', es: 'Crea el inmueble desde el propietario, completa el anuncio y las fotos, y publícalo en la web.' },
      { en: 'Keep the owner informed with the owner report: visits, interest and offers for their properties.', es: 'Mantén informado al propietario con el informe de propietario: visitas, interés y ofertas de sus inmuebles.' },
    ],
    keywords: 'owner seller valuation listing pemilik penjual valuasi propietario vendedor valoración',
  },
  {
    key: 'flow-offer',
    section: 'workflows',
    video: '05-deal-steps-and-commission',
    title: { en: 'From an offer to the deed', es: 'De la oferta a la escritura' },
    summary: { en: 'The steps of a deal in Spain and what the CRM moves for you on each one.', es: 'Los pasos de una operación en España y lo que el CRM mueve por ti en cada uno.' },
    steps: [
      { en: 'Offer made: record the amount. The buyer moves to Negotiating and the owner to Offer received.', es: 'Oferta realizada: registra el importe. El comprador pasa a Negociando y el propietario a Oferta recibida.' },
      { en: 'Counter-offer and Accepted: record each offer on the deal, from the buyer or the seller.', es: 'Contraoferta y Aceptada: registra cada oferta en la operación, del comprador o del vendedor.' },
      { en: 'Reservation: the deposit takes the property off the market. Buyer, owner and property move to Reserved.', es: 'Reserva: el depósito retira el inmueble del mercado. Comprador, propietario e inmueble pasan a Reservado.' },
      { en: 'Arras signed, then Completed at the notary. The buyer becomes Purchased, the owner Sold and the property Sold.', es: 'Arras firmadas y luego Completada en el notario. El comprador pasa a Comprado, el propietario a Vendido y el inmueble a Vendido.' },
      { en: 'If it does not go ahead, use Fallen through. Everyone goes back to where they were unless another deal holds them.', es: 'Si no sale adelante, usa Caída. Todos vuelven a donde estaban salvo que otra operación los tenga.' },
    ],
    tips: [{ en: 'Admins can change which stages move which records in Settings, Pipelines.', es: 'Los administradores pueden cambiar qué etapas mueven qué registros en Ajustes, Embudos.' }],
    keywords: 'offer reservation arras notary deed completed oferta reserva notaris akta escritura',
  },

  // ---------- contacts ----------
  {
    key: 'buyers',
    section: 'contacts',
    paths: ['/buyers'],
    video: '02-buyers-and-stages',
    title: { en: 'Buyers: list, board and record', es: 'Compradores: lista, tablero y ficha' },
    summary: { en: 'Every person looking to buy, with where they are in the process and who looks after them.', es: 'Cada persona que busca comprar, en qué punto está y quién la atiende.' },
    steps: [
      { en: 'Add a buyer with New buyer. The CRM warns you if the email or phone is already in the CRM.', es: 'Añade un comprador con Nuevo comprador. El CRM te avisa si el email o el teléfono ya existe.' },
      { en: 'Switch between the list and the board at the top. On the board, drag a card to change its stage.', es: 'Cambia entre lista y tablero arriba. En el tablero, arrastra una tarjeta para cambiar su etapa.' },
      { en: 'Filter by stage, agent, source or budget, then save the filters as a view.', es: 'Filtra por etapa, agente, origen o presupuesto y guarda los filtros como vista.' },
      { en: 'Tick rows to reassign, change the stage or export several at once.', es: 'Marca filas para reasignar, cambiar la etapa o exportar varias a la vez.' },
      { en: 'On the record, the stage bar at the top moves the buyer along. Stages that need details ask for them first.', es: 'En la ficha, la barra de etapas de arriba avanza al comprador. Las etapas que necesitan datos los piden antes.' },
    ],
    tips: [
      { en: 'Negotiating, Reserved and Purchased follow the buyer’s deal. Picking one of them opens the New deal form, because the buyer gets there with a deal.', es: 'Negociando, Reservado y Comprado siguen la operación del comprador. Elegir una abre el formulario de Nueva operación, porque el comprador llega ahí con una operación.' },
    ],
    keywords: 'buyer client contact stage board kanban pembeli klien tahap comprador cliente etapa tablero',
    go: { to: '/buyers', en: 'Open buyers', es: 'Abrir compradores' },
  },
  {
    key: 'stage-deal',
    section: 'contacts',
    video: '04-new-deal-from-stage',
    title: { en: 'Moving a buyer or owner to a deal stage', es: 'Pasar un comprador o propietario a una etapa de operación' },
    summary: {
      en: 'Some stages mean there is an offer or a sale, so they follow the deal. Picking one opens the New deal form instead of an error.',
      es: 'Algunas etapas significan que hay una oferta o una venta, así que siguen la operación. Elegir una abre el formulario de Nueva operación en vez de un error.',
    },
    steps: [
      { en: 'Pick Negotiating, Reserved or Purchased on a buyer (Offer received, Reserved or Sold on an owner), on the record or on the board.', es: 'Elige Negociando, Reservado o Comprado en un comprador (Oferta recibida, Reservado o Vendido en un propietario), en la ficha o en el tablero.' },
      { en: 'The New deal form opens with the buyer filled in. Choose the property and enter the offer.', es: 'Se abre Nueva operación con el comprador ya puesto. Elige el inmueble e introduce la oferta.' },
      { en: 'Save. The buyer, owner and property move to the stage that matches the deal’s step.', es: 'Guarda. El comprador, el propietario y el inmueble pasan a la etapa que corresponde al paso de la operación.' },
      { en: 'Move the deal forward later and they move with it, so the records and the deal always agree.', es: 'Avanza la operación después y ellos avanzan con ella, así la ficha y la operación siempre coinciden.' },
    ],
    tips: [{ en: 'Which stages follow the deal is set in Settings, Pipelines, on each deal stage.', es: 'Qué etapas siguen la operación se configura en Ajustes, Embudos, en cada etapa de operación.' }],
    keywords: 'purchased reserved negotiating follows the deal error new deal modal comprado reservado tahap ikut deal',
  },
  {
    key: 'leads',
    section: 'contacts',
    paths: ['/leads'],
    video: '03-website-leads',
    title: { en: 'Website leads', es: 'Leads de la web' },
    summary: { en: 'Every form sent on the website, exactly as received, and the buyer, owner or deal it created.', es: 'Cada formulario enviado en la web, tal como llegó, y el comprador, propietario u operación que creó.' },
    steps: [
      { en: 'Open Website leads. Each row is one form: contact, property enquiry, valuation, mortgage or offer.', es: 'Abre Leads de la web. Cada fila es un formulario: contacto, consulta de inmueble, valoración, hipoteca u oferta.' },
      { en: 'A contact or property enquiry creates a buyer; a valuation creates an owner; an offer opens a deal.', es: 'Un contacto o una consulta crea un comprador; una valoración crea un propietario; una oferta abre una operación.' },
      { en: 'If the person is already in the CRM, the form is added to their record instead of a duplicate.', es: 'Si la persona ya está en el CRM, el formulario se añade a su ficha en vez de crear un duplicado.' },
      { en: 'Open a row to see the message, the page it came from and the consent the person gave.', es: 'Abre una fila para ver el mensaje, la página de origen y el consentimiento que dio la persona.' },
      { en: 'New leads are given to an agent and show on Home until someone contacts them.', es: 'Los leads nuevos se asignan a un agente y aparecen en Inicio hasta que alguien los contacta.' },
    ],
    tips: [{ en: 'If a form could not be processed, it shows here with Retry.', es: 'Si un formulario no se pudo procesar, aparece aquí con Reintentar.' }],
    keywords: 'website leads form enquiry inquiry formulir web prospek consulta formulario',
    go: { to: '/leads', en: 'Open website leads', es: 'Abrir leads de la web' },
  },
  {
    key: 'owners',
    section: 'contacts',
    paths: ['/owners'],
    video: '12-owners-and-owner-report',
    title: { en: 'Owners and the owner report', es: 'Propietarios y el informe al propietario' },
    summary: { en: 'People selling with the agency, their agreements and their properties.', es: 'Las personas que venden con la agencia, sus acuerdos y sus inmuebles.' },
    steps: [
      { en: 'Add an owner with New owner, or let a valuation form create one.', es: 'Añade un propietario con Nuevo propietario, o deja que lo cree un formulario de valoración.' },
      { en: 'Record the agreement (type, fee and dates) on the owner. Agreement signed asks for it.', es: 'Registra el acuerdo (tipo, honorarios y fechas) en el propietario. Acuerdo firmado lo pide.' },
      { en: 'Link their properties. The owner’s page lists them, with offers and visits.', es: 'Vincula sus inmuebles. La ficha del propietario los muestra, con ofertas y visitas.' },
      { en: 'Make an owner report from the owner’s “…” menu, add a personal note and print it or save it as PDF.', es: 'Crea un informe al propietario desde el menú «…» del propietario, añade una nota y imprímelo o guárdalo en PDF.' },
    ],
    tips: [{ en: 'Buyers stay anonymous in the owner report.', es: 'Los compradores son anónimos en el informe de propietario.' }],
    keywords: 'owner seller vendor report pemilik penjual laporan propietario vendedor informe',
    go: { to: '/owners', en: 'Open owners', es: 'Abrir propietarios' },
  },
  {
    key: 'contact-log',
    section: 'contacts',
    title: { en: 'Logging calls, messages and meetings', es: 'Registrar llamadas, mensajes y reuniones' },
    summary: { en: 'Keep a record of every contact so the team knows what happened last.', es: 'Guarda cada contacto para que el equipo sepa qué pasó la última vez.' },
    steps: [
      { en: 'On a buyer or owner, open Activity and choose call, WhatsApp, email or meeting.', es: 'En un comprador o propietario, abre Actividad y elige llamada, WhatsApp, email o reunión.' },
      { en: 'Write what was said and save. The first entry marks a new lead as contacted.', es: 'Escribe lo hablado y guarda. La primera entrada marca un lead nuevo como contactado.' },
      { en: 'Plan the next contact as a task so it shows on your Home on the day.', es: 'Planifica el siguiente contacto como tarea para que aparezca en tu Inicio ese día.' },
    ],
    keywords: 'log call activity timeline note catat panggilan aktivitas registrar llamada actividad',
  },
  {
    key: 'consent',
    section: 'contacts',
    title: { en: 'Privacy and marketing consent', es: 'Privacidad y consentimiento de marketing' },
    summary: { en: 'What each person agreed to, when and how, as the law asks.', es: 'Lo que cada persona aceptó, cuándo y cómo, como pide la ley.' },
    steps: [
      { en: 'Website forms record the consent ticked on the form with its exact wording.', es: 'Los formularios web registran el consentimiento marcado con su texto exacto.' },
      { en: 'Add consent given in person or by email on the record, under Consent.', es: 'Añade el consentimiento dado en persona o por email en la ficha, en Consentimiento.' },
      { en: 'Only people with marketing consent get new-listing alerts and campaigns.', es: 'Solo las personas con consentimiento de marketing reciben avisos de nuevos inmuebles y campañas.' },
    ],
    keywords: 'gdpr privacy consent rgpd persetujuan privasi consentimiento',
  },

  // ---------- properties ----------
  {
    key: 'properties',
    section: 'properties',
    paths: ['/properties'],
    video: '06-properties-and-listing',
    title: { en: 'Properties: list and record', es: 'Inmuebles: lista y ficha' },
    summary: { en: 'Every property the agency sells, with its listing, photos, buyers and deals.', es: 'Cada inmueble que vende la agencia, con su anuncio, fotos, interesados y operaciones.' },
    steps: [
      { en: 'Create one with New property. It starts as a draft with the next RV reference.', es: 'Crea uno con Nuevo inmueble. Empieza como borrador con la siguiente referencia RV.' },
      { en: 'Filter by municipality, status, price or whether it is on the website.', es: 'Filtra por municipio, estado, precio o si está en la web.' },
      { en: 'On the record, Summary shows the key facts, Listing holds the text, details and photos, and Buyers and deals shows the interest.', es: 'En la ficha, Resumen muestra lo esencial, Anuncio tiene el texto, los datos y las fotos, e Interesados muestra el interés.' },
      { en: 'Change any field and the save bar appears at the bottom. Save, or Discard to undo.', es: 'Cambia cualquier campo y aparece la barra de guardar abajo. Guarda, o Descartar para deshacer.' },
    ],
    keywords: 'property listing villa apartment inmueble anuncio properti listing rumah',
    go: { to: '/properties', en: 'Open properties', es: 'Abrir inmuebles' },
  },
  {
    key: 'history',
    section: 'properties',
    video: '07-property-version-history',
    title: { en: 'Version history: see and undo changes', es: 'Historial de versiones: ver y deshacer cambios' },
    summary: {
      en: 'Every saved change to a property, field by field, with who made it. Any change can be put back.',
      es: 'Cada cambio guardado en un inmueble, campo por campo, con quién lo hizo. Cualquier cambio se puede revertir.',
    },
    steps: [
      { en: 'Open the property and go to Activity.', es: 'Abre el inmueble y ve a Actividad.' },
      { en: 'Version history lists each change with the fields it touched. Open one to see the values before and after.', es: 'Historial de versiones lista cada cambio con los campos que tocó. Abre uno para ver los valores de antes y después.' },
      { en: 'To undo it, press Put back the earlier values and confirm. This is saved as a new version, so it can be undone too.', es: 'Para deshacerlo, pulsa Restaurar los valores anteriores y confirma. Se guarda como una versión nueva, así que también se puede deshacer.' },
      { en: 'Changes made in the website editor or by the website import show here too.', es: 'Los cambios hechos en el editor de la web o por la importación también aparecen aquí.' },
    ],
    tips: [
      { en: 'The save bar only appears when a value really changed. Switching tabs never counts as a change.', es: 'La barra de guardar solo aparece cuando un valor cambia de verdad. Cambiar de pestaña nunca cuenta como cambio.' },
      { en: 'If the listing is on the website, putting values back updates the website like any other save.', es: 'Si el anuncio está en la web, restaurar valores actualiza la web como cualquier otro guardado.' },
    ],
    keywords: 'history version undo restore revert changes unsaved riwayat versi kembalikan perubahan historial versión deshacer restaurar',
  },
  {
    key: 'publish',
    section: 'properties',
    video: '06-properties-and-listing',
    title: { en: 'Publishing a property on the website', es: 'Publicar un inmueble en la web' },
    summary: { en: 'The CRM sends the listing to the website, in English and Spanish, with its photos.', es: 'El CRM envía el anuncio a la web, en inglés y español, con sus fotos.' },
    steps: [
      { en: 'Fill in the Listing tab: titles and descriptions in both languages, details, characteristics and photos.', es: 'Completa la pestaña Anuncio: títulos y descripciones en los dos idiomas, datos, características y fotos.' },
      { en: 'Publish it from the property’s “…” menu. Agents send it for review and a manager approves it.', es: 'Publícalo desde el menú «…» del inmueble. Los agentes lo envían a revisión y un responsable lo aprueba.' },
      { en: 'Once live, every saved change goes to the website. The status shows if a change could not be sent.', es: 'Una vez publicado, cada cambio guardado va a la web. El estado indica si un cambio no se pudo enviar.' },
      { en: 'Take it off the website from the same menu. Its content is kept as a draft.', es: 'Retíralo de la web desde el mismo menú. Su contenido se guarda como borrador.' },
    ],
    keywords: 'publish website sanity live unpublish publicar web terbitkan situs',
  },
  {
    key: 'photos',
    section: 'properties',
    title: { en: 'Photos and floor plans', es: 'Fotos y planos' },
    summary: { en: 'Add, order and choose the cover photo of a listing.', es: 'Añade, ordena y elige la foto de portada de un anuncio.' },
    steps: [
      { en: 'In Listing, drop photos into the photo area or pick them from your device.', es: 'En Anuncio, suelta fotos en la zona de fotos o elígelas de tu dispositivo.' },
      { en: 'Drag photos to change their order. The first one is the cover.', es: 'Arrastra las fotos para cambiar su orden. La primera es la portada.' },
      { en: 'Save. The website gets the new photos with the next save.', es: 'Guarda. La web recibe las fotos nuevas con el siguiente guardado.' },
    ],
    keywords: 'photo image gallery cover foto gambar galeri portada',
  },
  {
    key: 'matching',
    section: 'properties',
    video: '08-matching-buyers',
    title: { en: 'Matching buyers and properties', es: 'Cruzar compradores e inmuebles' },
    summary: { en: 'The CRM scores which homes fit each buyer’s search, and which buyers fit each home.', es: 'El CRM puntúa qué inmuebles encajan con la búsqueda de cada comprador y qué compradores encajan con cada inmueble.' },
    steps: [
      { en: 'Fill in the buyer’s Search tab: budget, zones, type, bedrooms and must-haves.', es: 'Rellena la pestaña Búsqueda del comprador: presupuesto, zonas, tipo, dormitorios e imprescindibles.' },
      { en: 'The buyer’s Summary lists the homes that fit, best first.', es: 'El Resumen del comprador lista los inmuebles que encajan, los mejores primero.' },
      { en: 'Tick homes and send them by email or WhatsApp. Nothing is sent until you press a button.', es: 'Marca inmuebles y envíalos por email o WhatsApp. No se envía nada hasta que pulses un botón.' },
      { en: 'On a property, Buyers and deals lists the buyers it fits, and can send a new-listing alert to those with marketing consent.', es: 'En un inmueble, Interesados lista los compradores con los que encaja y puede enviar un aviso de novedad a los que dieron consentimiento.' },
    ],
    keywords: 'match matches matching search criteria cocok pencocokan coincidencias cruce',
  },

  // ---------- deals ----------
  {
    key: 'deals',
    section: 'deals',
    paths: ['/deals'],
    video: '05-deal-steps-and-commission',
    title: { en: 'Deals: offers to completion', es: 'Operaciones: de la oferta al cierre' },
    summary: { en: 'A deal joins a buyer, a property and its owner, from the first offer to the deed.', es: 'Una operación une a un comprador, un inmueble y su propietario, desde la primera oferta hasta la escritura.' },
    steps: [
      { en: 'Start one with New deal, from a buyer or property, or let an offer form on the website open it.', es: 'Ábrela con Nueva operación, desde un comprador o un inmueble, o deja que la abra un formulario de oferta de la web.' },
      { en: 'The button at the top right moves the deal to its next step and says what that step needs.', es: 'El botón de arriba a la derecha avanza la operación al siguiente paso y dice qué necesita.' },
      { en: 'Record each offer and counter-offer on the Summary, from the buyer or from the seller.', es: 'Registra cada oferta y contraoferta en el Resumen, del comprador o del vendedor.' },
      { en: 'Terms, bank and notary holds the deposit, dates and the people involved.', es: 'Condiciones y datos guarda el depósito, las fechas y las personas implicadas.' },
      { en: 'Missing documents show as a notice on the summary. Add them in Documents.', es: 'Los documentos que faltan aparecen como aviso en el resumen. Añádelos en Documentos.' },
    ],
    keywords: 'deal offer transaction operación oferta transaksi penawaran kesepakatan',
    go: { to: '/deals', en: 'Open deals', es: 'Abrir operaciones' },
  },
  {
    key: 'commission',
    section: 'deals',
    video: '05-deal-steps-and-commission',
    title: { en: 'Commissions', es: 'Comisiones' },
    summary: { en: 'What each deal earns for the agency and each agent, and what is still to collect.', es: 'Lo que genera cada operación para la agencia y cada agente, y lo que falta cobrar.' },
    steps: [
      { en: 'Open a deal’s Commission tab to see the fees from seller and buyer and how they are split.', es: 'Abre la pestaña Comisión de una operación para ver los honorarios del vendedor y del comprador y su reparto.' },
      { en: 'Mark the commission as invoiced and then received as the money comes in.', es: 'Marca la comisión como facturada y luego cobrada cuando entre el dinero.' },
      { en: 'Deals, Commissions shows every deal in a period, with what is still to collect.', es: 'Operaciones, Comisiones muestra cada operación de un periodo, con lo que falta cobrar.' },
    ],
    tips: [{ en: 'Admins set the tax, the default buyer fee and the splits in Settings, Commissions.', es: 'Los administradores fijan el impuesto, la comisión del comprador por defecto y los repartos en Ajustes, Comisiones.' }],
    keywords: 'commission fee split invoice komisi biaya comisión honorarios reparto',
  },
  {
    key: 'fallen',
    section: 'deals',
    title: { en: 'When a deal falls through', es: 'Cuando una operación se cae' },
    summary: { en: 'Close a deal that did not go ahead without losing its history.', es: 'Cierra una operación que no salió adelante sin perder su historial.' },
    steps: [
      { en: 'From the deal’s “…” menu, choose Fallen through and pick a reason.', es: 'En el menú «…» de la operación, elige Caída y un motivo.' },
      { en: 'The buyer, owner and property go back to their earlier stages unless another deal holds them.', es: 'El comprador, el propietario y el inmueble vuelven a sus etapas anteriores salvo que otra operación los tenga.' },
      { en: 'Delete is only for deals made by mistake.', es: 'Eliminar es solo para operaciones creadas por error.' },
    ],
    keywords: 'fallen through cancel lost deal batal gagal caída cancelar',
  },

  // ---------- work ----------
  {
    key: 'tasks',
    section: 'work',
    paths: ['/tasks', '/calendar'],
    video: '09-tasks-and-calendar',
    title: { en: 'Tasks and the calendar', es: 'Tareas y agenda' },
    summary: { en: 'What each person has to do and when, linked to the record it is about.', es: 'Lo que cada persona tiene que hacer y cuándo, enlazado al registro del que trata.' },
    steps: [
      { en: 'Add a task or an appointment from a record so it stays linked to it, or from Tasks and Calendar.', es: 'Añade una tarea o cita desde un registro para que quede enlazada, o desde Tareas y Agenda.' },
      { en: 'Home shows today’s and overdue tasks. Tick a task to close it.', es: 'Inicio muestra las tareas de hoy y las atrasadas. Marca una tarea para cerrarla.' },
      { en: 'Calendar shows your appointments and, if connected, your Google or Outlook calendar.', es: 'La agenda muestra tus citas y, si está conectado, tu calendario de Google u Outlook.' },
    ],
    keywords: 'task todo calendar appointment viewing tugas jadwal kalender janji tarea cita agenda visita',
    go: { to: '/tasks', en: 'Open tasks', es: 'Abrir tareas' },
  },
  {
    key: 'team',
    section: 'work',
    title: { en: 'Comments and mentions', es: 'Comentarios y menciones' },
    summary: { en: 'Talk about a record with colleagues, right on the record.', es: 'Habla de un registro con compañeros, en el propio registro.' },
    steps: [
      { en: 'In a record’s Activity, write a comment and type @ to bring a colleague in.', es: 'En la Actividad de un registro, escribe un comentario y usa @ para avisar a un compañero.' },
      { en: 'Only colleagues who can open the record are notified. You are told if someone was not.', es: 'Solo reciben aviso los compañeros que pueden abrir el registro. Te avisamos si alguien no lo recibió.' },
      { en: 'Notifications appear under the bell at the top.', es: 'Las notificaciones aparecen bajo la campana de arriba.' },
    ],
    keywords: 'comment mention team notify komentar sebut tim comentario mención',
  },
  {
    key: 'reports',
    section: 'work',
    paths: ['/dashboard'],
    title: { en: 'Dashboard and reports', es: 'Panel e informes' },
    summary: { en: 'How the agency is doing: leads, listings, deals and commissions.', es: 'Cómo va la agencia: leads, inmuebles, operaciones y comisiones.' },
    steps: [
      { en: 'Open Dashboard and pick a period.', es: 'Abre Panel y elige un periodo.' },
      { en: 'Click a figure to see the records behind it.', es: 'Haz clic en una cifra para ver los registros que hay detrás.' },
    ],
    keywords: 'dashboard report stats kpi laporan statistik panel informe',
  },

  // ---------- documents ----------
  {
    key: 'documents',
    section: 'documents',
    paths: ['/documents'],
    video: '10-documents-and-templates',
    title: { en: 'Documents and templates', es: 'Documentos y plantillas' },
    summary: { en: 'Every file of a buyer, owner, property or deal, with expiry dates and versions.', es: 'Cada archivo de un comprador, propietario, inmueble u operación, con caducidad y versiones.' },
    steps: [
      { en: 'Add documents from the record they belong to, in its Documents tab.', es: 'Añade documentos desde el registro al que pertenecen, en su pestaña Documentos.' },
      { en: 'Create one from a template: the CRM fills in names, prices and dates from the record and saves a PDF.', es: 'Crea uno desde una plantilla: el CRM rellena nombres, precios y fechas del registro y guarda un PDF.' },
      { en: 'Documents lists everything, and can show what expires in the next 30 or 90 days.', es: 'Documentos lo lista todo y puede mostrar lo que caduca en los próximos 30 o 90 días.' },
    ],
    tips: [{ en: 'Templates with sample wording need the agency’s lawyer to replace it before use with clients.', es: 'Las plantillas con texto de ejemplo necesitan que el abogado de la agencia lo sustituya antes de usarlas con clientes.' }],
    keywords: 'document file pdf template contract dokumen berkas templat kontrak documento plantilla contrato',
    go: { to: '/documents', en: 'Open documents', es: 'Abrir documentos' },
  },
  {
    key: 'esign',
    section: 'documents',
    title: { en: 'Sending a document for signature', es: 'Enviar un documento a firmar' },
    summary: { en: 'Each signer gets an email with a link to sign. The signed copy is saved as a new version.', es: 'Cada firmante recibe un email con un enlace para firmar. La copia firmada se guarda como nueva versión.' },
    steps: [
      { en: 'Open a document and choose Send for signature.', es: 'Abre un documento y elige Enviar a firmar.' },
      { en: 'Add each person and an optional message, then send.', es: 'Añade a cada persona y un mensaje opcional, y envía.' },
      { en: 'Follow the status on the document. The signed copy appears when everyone has signed.', es: 'Sigue el estado en el documento. La copia firmada aparece cuando todos han firmado.' },
    ],
    tips: [{ en: 'This needs the signature service set up in Settings, Agency integrations.', es: 'Necesita el servicio de firma configurado en Ajustes, Integraciones de la agencia.' }],
    keywords: 'sign signature esign firma tanda tangan',
  },

  // ---------- marketing ----------
  {
    key: 'marketing',
    section: 'marketing',
    paths: ['/marketing'],
    video: '11-marketing-studio',
    title: { en: 'Marketing studio', es: 'Estudio de marketing' },
    summary: { en: 'Posts, stories, brochures and valuation packs made from your properties, in the agency’s brand.', es: 'Publicaciones, historias, folletos y dosieres de valoración hechos con tus inmuebles, con la imagen de la agencia.' },
    steps: [
      { en: 'Open Marketing, choose the property and press Open the studio.', es: 'Abre Marketing, elige el inmueble y pulsa Abrir el estudio.' },
      { en: 'Pick a template, the photos and the headline. The caption is written for you in both languages.', es: 'Elige una plantilla, las fotos y el titular. El texto se escribe por ti en los dos idiomas.' },
      { en: 'Save to the library. Material made by agents may wait for approval before it can be downloaded.', es: 'Guarda en la biblioteca. El material de los agentes puede esperar aprobación antes de descargarse.' },
      { en: 'In the library, press Publish on approved material to post it on the agency’s Instagram and Facebook now, or choose Later and a date and time.', es: 'En la biblioteca, pulsa Publicar en el material aprobado para publicarlo en el Instagram y el Facebook de la agencia ahora, o elige Más tarde y una fecha y hora.' },
      { en: 'A story goes out as a story on Instagram, Facebook or both. Stories carry no caption and disappear after a day.', es: 'Una historia se publica como historia en Instagram, Facebook o los dos. Las historias no llevan texto y desaparecen al cabo de un día.' },
      { en: 'Scheduled posts go out within about half an hour of the time you chose. A failed post can be tried again from the library.', es: 'Las publicaciones programadas salen como mucho media hora después de la hora elegida. Una publicación fallida se puede reintentar desde la biblioteca.' },
      { en: 'You can always download the picture and paste the caption to post it yourself.', es: 'Siempre puedes descargar la imagen y pegar el texto para publicarla tú.' },
    ],
    tips: [{ en: 'The brand kit (logo, colours, contact) is set by people who edit brand templates.', es: 'La imagen de marca (logo, colores, contacto) la configura quien edita las plantillas de marca.' }],
    keywords: 'marketing social instagram facebook brochure post story folleto publicación pemasaran brosur stories historias cerita jadwal schedule programar',
    go: { to: '/marketing', en: 'Open marketing', es: 'Abrir marketing' },
  },

  // ---------- messaging ----------
  {
    key: 'whatsapp',
    section: 'messaging',
    paths: ['/whatsapp'],
    video: '17-integrations-and-whatsapp',
    title: { en: 'WhatsApp inbox', es: 'Bandeja de WhatsApp' },
    summary: { en: 'Messages to the agency’s WhatsApp Business number, linked to the buyer or owner who wrote.', es: 'Mensajes al número de WhatsApp Business de la agencia, enlazados al comprador o propietario que escribió.' },
    steps: [
      { en: 'Open WhatsApp and pick a conversation on the left.', es: 'Abre WhatsApp y elige una conversación a la izquierda.' },
      { en: 'Within 24 hours of their last message you can write freely. Enter sends, Shift+Enter adds a line.', es: 'En las 24 horas siguientes a su último mensaje puedes escribir libremente. Intro envía, Mayús+Intro añade una línea.' },
      { en: 'After that, send an approved template. You can write freely again once they answer.', es: 'Después, envía una plantilla aprobada. Podrás escribir libremente cuando respondan.' },
    ],
    tips: [{ en: 'An admin connects the agency number in Settings, Agency integrations, following the steps on the WhatsApp card.', es: 'Un administrador conecta el número de la agencia en Ajustes, Integraciones de la agencia, siguiendo los pasos de la tarjeta de WhatsApp.' }],
    keywords: 'whatsapp chat message inbox template pesan obrolan mensaje plantilla',
    go: { to: '/whatsapp', en: 'Open WhatsApp', es: 'Abrir WhatsApp' },
  },
  {
    key: 'connections',
    section: 'messaging',
    title: { en: 'Connecting your own email and calendar', es: 'Conectar tu email y tu calendario' },
    summary: { en: 'Each person can connect their Google or Microsoft account for email and calendar.', es: 'Cada persona puede conectar su cuenta de Google o Microsoft para email y agenda.' },
    steps: [
      { en: 'Open Settings, My connections.', es: 'Abre Ajustes, Mis conexiones.' },
      { en: 'Press Connect on Google or Microsoft and sign in with your work account.', es: 'Pulsa Conectar en Google o Microsoft e inicia sesión con tu cuenta de trabajo.' },
      { en: 'Your appointments then show in both places.', es: 'Tus citas aparecerán entonces en los dos sitios.' },
    ],
    keywords: 'connect google outlook microsoft calendar email sync hubungkan sambungkan conectar',
    go: { to: '/settings/connections', en: 'Open my connections', es: 'Abrir mis conexiones' },
  },

  // ---------- admin ----------
  {
    key: 'pipelines',
    section: 'admin',
    paths: ['/settings/pipelines'],
    video: '13-pipelines-settings',
    title: { en: 'Pipelines and stages', es: 'Embudos y etapas' },
    summary: { en: 'The stages each buyer, owner, property and deal goes through, and what each stage asks for.', es: 'Las etapas por las que pasa cada comprador, propietario, inmueble y operación, y lo que pide cada una.' },
    steps: [
      { en: 'Open Settings, Pipelines and choose the pipeline.', es: 'Abre Ajustes, Embudos y elige el embudo.' },
      { en: 'Rename, recolour, reorder or hide stages. Hidden stages keep their history.', es: 'Renombra, cambia el color, reordena u oculta etapas. Las ocultas conservan su historial.' },
      { en: 'Choose the fields that must be filled before a record can move into a stage, and whether it needs a reason.', es: 'Elige los campos que deben rellenarse antes de pasar a una etapa y si necesita un motivo.' },
      { en: 'On deal stages, choose where the buyer, owner and property move when a deal reaches that stage.', es: 'En las etapas de operación, elige a dónde pasan el comprador, el propietario y el inmueble cuando la operación llega a esa etapa.' },
    ],
    tips: [{ en: 'Records only move forward with a deal. One that is already further along stays where it is.', es: 'Los registros solo avanzan con una operación. Uno que ya está más adelante se queda donde está.' }],
    keywords: 'pipeline stage settings cascade customise tahap pengaturan embudo etapa ajustes',
    go: { to: '/settings/pipelines', en: 'Open pipelines', es: 'Abrir embudos' },
  },
  {
    key: 'users',
    section: 'admin',
    paths: ['/settings/users', '/settings/roles'],
    video: '14-users-and-roles',
    title: { en: 'Users and roles', es: 'Usuarios y roles' },
    summary: { en: 'Who can sign in and what each role can see and do.', es: 'Quién puede entrar y qué puede ver y hacer cada rol.' },
    steps: [
      { en: 'Invite someone in Settings, Users. They get an email with a link that works for 7 days.', es: 'Invita a alguien en Ajustes, Usuarios. Recibe un email con un enlace válido 7 días.' },
      { en: 'Give each person one role. Changing the role signs them out so it applies at once.', es: 'Da a cada persona un rol. Cambiar el rol cierra su sesión para que se aplique al momento.' },
      { en: 'In Roles, set what each role can view, create, edit and delete: all records, own, or own and shared.', es: 'En Roles, define qué puede ver, crear, editar y eliminar cada rol: todo, lo suyo, o lo suyo y lo compartido.' },
      { en: 'Field groups limit what a role sees inside a record, such as financial details.', es: 'Los grupos de campos limitan lo que un rol ve dentro de un registro, como los datos financieros.' },
      { en: 'Deactivate someone who leaves. Their records stay and can be reassigned.', es: 'Desactiva a quien se va. Sus registros se quedan y se pueden reasignar.' },
    ],
    keywords: 'user role permission invite access pengguna peran izin undang usuario rol permiso invitar',
    go: { to: '/settings/users', en: 'Open users', es: 'Abrir usuarios' },
  },
  {
    key: 'fields',
    section: 'admin',
    paths: ['/settings/fields', '/settings/lists', '/settings/tags'],
    title: { en: 'Fields, lists and tags', es: 'Campos, listas y etiquetas' },
    summary: { en: 'Add your own fields and choices so the CRM holds what your agency needs.', es: 'Añade tus propios campos y opciones para que el CRM guarde lo que tu agencia necesita.' },
    steps: [
      { en: 'Settings, Fields: add a field to buyers, owners, properties or deals, in a group of your choice.', es: 'Ajustes, Campos: añade un campo a compradores, propietarios, inmuebles u operaciones, en el grupo que quieras.' },
      { en: 'Settings, Lists: change the choices people pick from, such as lead sources.', es: 'Ajustes, Listas: cambia las opciones que se eligen, como los orígenes de lead.' },
      { en: 'Settings, Tags: labels any record can carry, such as VIP or Investor.', es: 'Ajustes, Etiquetas: marcas que cualquier registro puede llevar, como VIP o Inversor.' },
    ],
    keywords: 'custom field list option tag kolom daftar label campo lista etiqueta',
  },
  {
    key: 'import',
    section: 'admin',
    paths: ['/settings/import'],
    video: '15-import-contacts',
    title: { en: 'Importing buyers and owners', es: 'Importar compradores y propietarios' },
    summary: { en: 'Bring people in from Excel or CSV. Nothing is saved until you press Import.', es: 'Trae personas desde Excel o CSV. No se guarda nada hasta pulsar Importar.' },
    steps: [
      { en: 'Open Settings, Import contacts and choose buyers or owners.', es: 'Abre Ajustes, Importar contactos y elige compradores o propietarios.' },
      { en: 'Upload a .xlsx or .csv file with column titles in the first row.', es: 'Sube un .xlsx o .csv con los títulos de columna en la primera fila.' },
      { en: 'Match each column to a CRM field and choose what to do with people already in the CRM.', es: 'Relaciona cada columna con un campo del CRM y elige qué hacer con las personas que ya están.' },
      { en: 'Check the preview, then press Import.', es: 'Revisa la vista previa y pulsa Importar.' },
    ],
    tips: [{ en: 'Export any list to CSV from its “…” menu, or only the rows you ticked.', es: 'Exporta cualquier lista a CSV desde su menú «…», o solo las filas marcadas.' }],
    keywords: 'import export excel csv spreadsheet impor ekspor importar exportar',
    go: { to: '/settings/import', en: 'Open import', es: 'Abrir importar' },
  },
  {
    key: 'website-settings',
    section: 'admin',
    paths: ['/settings/website'],
    video: '16-website-sync-settings',
    title: { en: 'Website connection', es: 'Conexión con la web' },
    summary: { en: 'How the CRM and the website stay in step, and loading listings from the website.', es: 'Cómo se mantienen sincronizados el CRM y la web, y cómo cargar los anuncios de la web.' },
    steps: [
      { en: 'Settings, Website shows whether the CRM writes to the website and whether the website’s changes arrive.', es: 'Ajustes, Web muestra si el CRM escribe en la web y si llegan los cambios de la web.' },
      { en: 'Import from the website loads every listing into the CRM, merging both languages. It never writes to the website.', es: 'Importar desde la web carga cada anuncio en el CRM, uniendo los dos idiomas. Nunca escribe en la web.' },
      { en: 'Reload types and attributes brings in new property types and characteristics added on the website.', es: 'Recargar tipos y atributos trae los tipos y características nuevos añadidos en la web.' },
    ],
    keywords: 'website sanity sync import listings sinkron impor situs web sincronizar importar',
    go: { to: '/settings/website', en: 'Open website settings', es: 'Abrir ajustes de la web' },
  },
  {
    key: 'integrations',
    section: 'admin',
    paths: ['/settings/integrations'],
    video: '17-integrations-and-whatsapp',
    title: { en: 'Agency integrations', es: 'Integraciones de la agencia' },
    summary: { en: 'Services set up once for everyone: WhatsApp, portals, e-signature, email and calendars.', es: 'Servicios configurados una vez para todos: WhatsApp, portales, firma electrónica, email y calendarios.' },
    steps: [
      { en: 'Open Settings, Agency integrations. Each card says what it needs and has How to set it up.', es: 'Abre Ajustes, Integraciones de la agencia. Cada tarjeta dice qué necesita y tiene Cómo configurarlo.' },
      { en: 'Paste the keys from the service and press Test. Nobody sees its buttons until the test passes.', es: 'Pega las claves del servicio y pulsa Probar. Nadie ve sus botones hasta que la prueba pasa.' },
      { en: 'Portal feeds give each portal its own address to read your listings from.', es: 'Los feeds de portales dan a cada portal su propia dirección para leer tus anuncios.' },
    ],
    keywords: 'integration whatsapp portal idealista fotocasa api key integrasi kunci integración clave',
    go: { to: '/settings/integrations', en: 'Open integrations', es: 'Abrir integraciones' },
  },
  {
    key: 'automations',
    section: 'admin',
    paths: ['/settings/automations'],
    title: { en: 'Automations and reminders', es: 'Automatizaciones y recordatorios' },
    summary: { en: 'Rules the CRM follows by itself, such as reminding an agent about an uncontacted lead.', es: 'Reglas que el CRM sigue por sí solo, como recordar a un agente un lead sin contactar.' },
    steps: [
      { en: 'Open Settings, Automations to switch rules on or off and set their timings.', es: 'Abre Ajustes, Automatizaciones para activar o desactivar reglas y fijar sus tiempos.' },
      { en: 'A lead not contacted in time is shown to a manager.', es: 'Un lead no contactado a tiempo se muestra a un responsable.' },
    ],
    keywords: 'automation reminder rule otomatis pengingat automatización recordatorio',
  },
  {
    key: 'audit',
    section: 'admin',
    paths: ['/settings/audit'],
    title: { en: 'Activity log', es: 'Registro de actividad' },
    summary: { en: 'Who did what and when, across the whole CRM.', es: 'Quién hizo qué y cuándo, en todo el CRM.' },
    steps: [
      { en: 'Open Settings, Activity log and filter by person, record or date.', es: 'Abre Ajustes, Registro de actividad y filtra por persona, registro o fecha.' },
      { en: 'For one property’s changes, its version history is easier to read.', es: 'Para los cambios de un inmueble, su historial de versiones es más fácil de leer.' },
    ],
    keywords: 'audit log who changed history jejak audit auditoría registro',
  },

  // ---------- account ----------
  {
    key: 'account',
    section: 'account',
    paths: ['/settings/profile'],
    title: { en: 'Your profile and security', es: 'Tu perfil y seguridad' },
    summary: { en: 'Your photo, language, notifications and sign-in.', es: 'Tu foto, idioma, notificaciones e inicio de sesión.' },
    steps: [
      { en: 'Change your photo, language and notifications in Settings, Profile and security.', es: 'Cambia tu foto, idioma y notificaciones en Ajustes, Perfil y seguridad.' },
      { en: 'Turn on two-step sign-in and close sessions on other devices in Security.', es: 'Activa la verificación en dos pasos y cierra sesiones en otros dispositivos en Seguridad.' },
      { en: 'Dark mode and the language switch are in the menu under your name.', es: 'El modo oscuro y el idioma están en el menú bajo tu nombre.' },
    ],
    keywords: 'profile password two-step 2fa dark mode language profil kata sandi bahasa perfil contraseña idioma',
    go: { to: '/settings/profile', en: 'Open my profile', es: 'Abrir mi perfil' },
  },
];

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Every word of the query must appear somewhere in the guide; title hits rank first. */
export function searchGuides(query: string, pick: (en: string, es: string) => string): Guide[] {
  const words = fold(query).split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return GUIDES;
  const scored: { g: Guide; score: number }[] = [];
  for (const g of GUIDES) {
    const title = fold(`${g.title.en} ${g.title.es}`);
    const body = fold(
      [g.summary.en, g.summary.es, ...g.steps.flatMap((s) => [s.en, s.es]), ...(g.tips ?? []).flatMap((s) => [s.en, s.es]), g.keywords ?? ''].join(' '),
    );
    let score = 0;
    let all = true;
    for (const w of words) {
      if (title.includes(w)) score += 3;
      else if (body.includes(w)) score += 1;
      else {
        all = false;
        break;
      }
    }
    if (all) scored.push({ g, score: score + (fold(pick(g.title.en, g.title.es)).startsWith(words[0]) ? 2 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.g);
}

export const guideForPath = (path: string) =>
  GUIDES.find((g) => g.paths?.some((p) => (p === '/' ? path === '/' : path === p || path.startsWith(`${p}/`))))?.key ?? 'tour';
