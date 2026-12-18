import { ArrowLeftIcon, BookOpenIcon, ChevronRightIcon, KeyboardIcon, LifeBuoyIcon, PlayCircleIcon, SearchIcon, XIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { GUIDES, SECTIONS, guideForPath, searchGuides, type Guide } from '../help/guides';
import { useI18n } from '../i18n';

const OPEN_EVENT = 'rv:open-help';

/** Opens the help panel from anywhere (profile menu, command palette), on one guide if a key is given. */
export const openHelp = (guide?: string) => window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: guide }));

const videoUrl = (name: string) => `/tutorials/${name}.mp4`;

/**
 * Guides to every part of the CRM and to the everyday workflows, opened from the profile menu or the command
 * palette. A search box finds a guide by any word in it; the guide for the page you are on is offered first.
 */
export function HelpCenter({ onShortcuts }: { onShortcuts: () => void }) {
  const { tx, pick } = useI18n();
  const L = (x: { en: string; es: string }) => pick(x.en, x.es);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [guideKey, setGuideKey] = useState<string | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const search = useRef<HTMLInputElement>(null);

  const here = useMemo(() => guideForPath(location.pathname), [location.pathname]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const key = (e as CustomEvent<string | undefined>).detail;
      setGuideKey(key && GUIDES.some((g) => g.key === key) ? key : null);
      setQ('');
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  const guide = guideKey ? GUIDES.find((g) => g.key === guideKey) : undefined;
  const results = useMemo(() => (q.trim() ? searchGuides(q, pick) : null), [q, pick]);
  const hereGuide = GUIDES.find((g) => g.key === here);

  const row = (g: Guide) => (
    <li key={g.key}>
      <button
        type="button"
        className="flex w-full items-start gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
        onClick={() => setGuideKey(g.key)}
      >
        {g.video ? <PlayCircleIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-label={tx('Has a video', 'Con vídeo')} /> : <BookOpenIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{L(g.title)}</span>
          <span className="block text-xs text-muted-foreground line-clamp-2">{L(g.summary)}</span>
        </span>
        <ChevronRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </li>
  );

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent className="w-full gap-0 sm:max-w-lg">
        <SheetHeader className="border-b">
          <SheetTitle className="flex items-center gap-2">
            <LifeBuoyIcon className="size-4" />
            {tx('Help and guides', 'Ayuda y guías')}
          </SheetTitle>
          <SheetDescription>{tx('How each part of the CRM works, step by step, with short videos.', 'Cómo funciona cada parte del CRM, paso a paso, con vídeos cortos.')}</SheetDescription>
          {!guide && (
            <div className="relative mt-2">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                ref={search}
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={tx('Search the guides, such as “new deal” or “undo a change”', 'Busca en las guías, como «nueva operación» o «deshacer un cambio»')}
                aria-label={tx('Search the guides', 'Buscar en las guías')}
                className="pr-8 pl-8"
              />
              {q && (
                <button type="button" className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground" onClick={() => (setQ(''), search.current?.focus())} aria-label={tx('Clear the search', 'Borrar la búsqueda')}>
                  <XIcon className="size-4" />
                </button>
              )}
            </div>
          )}
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-3 py-3">
          {guide ? (
            <GuideView guide={guide} onBack={() => setGuideKey(null)} onGo={(to) => (setOpen(false), navigate(to))} onOpen={setGuideKey} />
          ) : results ? (
            results.length ? (
              <>
                <p className="px-2 pb-1 text-xs text-muted-foreground">{tx(`${results.length} guides`, `${results.length} guías`)}</p>
                <ul className="m-0 list-none p-0">{results.map(row)}</ul>
              </>
            ) : (
              <p className="px-2 text-sm text-muted-foreground">{tx('No guide matches. Try fewer or other words.', 'Ninguna guía coincide. Prueba con menos palabras u otras.')}</p>
            )
          ) : (
            <div className="flex flex-col gap-4">
              {hereGuide && (
                <section>
                  <h3 className="m-0 px-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{tx('For this page', 'Para esta página')}</h3>
                  <ul className="m-0 list-none p-0">{row(hereGuide)}</ul>
                </section>
              )}
              {SECTIONS.map((s) => {
                const list = GUIDES.filter((g) => g.section === s.key);
                if (!list.length) return null;
                return (
                  <section key={s.key}>
                    <h3 className="m-0 px-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{L(s.title)}</h3>
                    <ul className="m-0 list-none p-0">{list.map(row)}</ul>
                  </section>
                );
              })}
            </div>
          )}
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

function GuideView({ guide, onBack, onGo, onOpen }: { guide: Guide; onBack: () => void; onGo: (to: string) => void; onOpen: (key: string) => void }) {
  const { tx, pick } = useI18n();
  const L = (x: { en: string; es: string }) => pick(x.en, x.es);
  const [videoFailed, setVideoFailed] = useState(false);
  useEffect(() => setVideoFailed(false), [guide.key]);
  const related = GUIDES.filter((g) => g.section === guide.section && g.key !== guide.key).slice(0, 4);
  return (
    <article className="flex flex-col gap-3 px-1">
      <Button variant="ghost" size="sm" className="-ml-2 w-fit" onClick={onBack}>
        <ArrowLeftIcon />
        {tx('All guides', 'Todas las guías')}
      </Button>
      <h2 className="m-0 text-lg font-semibold">{L(guide.title)}</h2>
      <p className="m-0 text-sm text-muted-foreground">{L(guide.summary)}</p>
      {guide.video && !videoFailed && (
        <video
          key={guide.video}
          className="w-full rounded-md border bg-muted"
          src={videoUrl(guide.video)}
          controls
          playsInline
          preload="metadata"
          onError={() => setVideoFailed(true)}
        />
      )}
      <ol className="m-0 flex list-decimal flex-col gap-2 pl-5 text-sm">
        {guide.steps.map((s, i) => <li key={i}>{L(s)}</li>)}
      </ol>
      {guide.tips?.length ? (
        <div className="rounded-md border bg-muted/40 p-3 text-sm">
          <p className="m-0 mb-1 font-medium">{tx('Good to know', 'Conviene saber')}</p>
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5">{guide.tips.map((t, i) => <li key={i}>{L(t)}</li>)}</ul>
        </div>
      ) : null}
      {guide.go && (
        <Button variant="outline" size="sm" className="w-fit" onClick={() => onGo(guide.go!.to)}>
          {L(guide.go)}
        </Button>
      )}
      {related.length > 0 && (
        <div className="mt-2 border-t pt-3">
          <p className="m-0 mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{tx('Related guides', 'Guías relacionadas')}</p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {related.map((g) => (
              <li key={g.key}>
                <button type="button" className="text-left text-sm text-primary underline-offset-4 hover:underline" onClick={() => onOpen(g.key)}>
                  {L(g.title)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}
