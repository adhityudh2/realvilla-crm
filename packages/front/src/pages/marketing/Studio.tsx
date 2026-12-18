import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  KIND_FORMATS,
  LAYOUT_LABELS,
  MARKETING_FORMATS,
  TEMPLATE_KIND_LABELS,
  TEMPLATE_LAYOUTS,
  THEME_HEADLINES,
  TEMPLATE_THEMES,
  TEXT_CASES,
  TEXT_CASE_LABELS,
  fillCaption,
  withTemplateOptions,
  type MarketingFormat,
  type TemplateKind,
  type TemplateLayout,
  type TemplateTheme,
  type TextCase,
} from '@realvilla/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Segmented, SelectField } from '@/components/select-field';
import { MARKETING_KIND_ICON, THEME_ICON } from './icons';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading, useToast } from '../../ui';
import { installBrandFonts } from './brand';
import { captionValues, designPages, type DesignInput } from './designs';
import { MissingPhotosError, downloadBlob, downloadFiles, exportPages, type ExportedFile } from './exporter';
import { ASSETS_KEY, OPTION_LABELS, logoUrl, useFormatLabel, useMarketingSettings, useTemplates, type ShowOption } from './shared';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import type { AssetView, Comparables, StudioContext } from './types';

const PREVIEW_WIDTH: Record<'image' | 'images' | 'pdf', number> = { image: 460, images: 300, pdf: 300 };
const MAX_PHOTOS = 12;

/** The QR code that leads to the listing on the website. */
function useQr(url: string | null, color: string) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!url) return setQr(null);
    import('qrcode')
      .then((m) => m.toDataURL(url, { margin: 0, width: 360, errorCorrectionLevel: 'M', color: { dark: color, light: '#ffffff' } }))
      .then((d) => live && setQr(d))
      .catch(() => live && setQr(null));
    return () => {
      live = false;
    };
  }, [url, color]);
  return qr;
}

export interface StudioProps {
  propertyId: string;
  kind?: TemplateKind;
  onClose: () => void;
}

/**
 * The marketing studio: pick a template and a size, the photos and the language, see it drawn with the property's
 * data and the brand kit, then download it or keep it in the library.
 */
export function Studio({ propertyId, kind: startKind = 'social', onClose }: StudioProps) {
  const { tx, pick, locale: uiLocale } = useI18n();
  const caseOptions = TEXT_CASES.map((c) => ({ value: c, label: pick(TEXT_CASE_LABELS[c].en, TEXT_CASE_LABELS[c].es) }));
  const toast = useToast();
  const qc = useQueryClient();
  const formatLabel = useFormatLabel();
  const ctxQ = useQuery({ queryKey: ['marketing', 'context', propertyId], queryFn: () => api.get<StudioContext>(`/marketing/properties/${propertyId}/context`) });
  const settingsQ = useMarketingSettings();
  const templatesQ = useTemplates();
  const [kind, setKind] = useState<TemplateKind>(startKind);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [format, setFormat] = useState<MarketingFormat>(KIND_FORMATS[startKind][0]!);
  const [locale, setLocale] = useState<'en' | 'es'>(uiLocale === 'en' ? 'en' : 'es');
  const [theme, setTheme] = useState<TemplateTheme>('just_listed');
  const [layout, setLayout] = useState<TemplateLayout>('classic');
  const [headline, setHeadline] = useState('');
  // Letter case of the title and headline; null follows the template.
  const [titleCase, setTitleCase] = useState<TextCase | null>(null);
  const [headlineCase, setHeadlineCase] = useState<TextCase | null>(null);
  // What to show on the design, changed here for this one design; missing keys follow the template.
  const [shows, setShows] = useState<Partial<Record<ShowOption, boolean>>>({});
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [caption, setCaption] = useState<string | null>(null);
  const [busy, setBusy] = useState<'download' | 'save' | null>(null);
  const pagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => installBrandFonts(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const ctx = ctxQ.data;
  const settings = settingsQ.data;
  const templates = useMemo(() => (templatesQ.data ?? []).filter((t) => t.kind === kind), [templatesQ.data, kind]);
  const template = templates.find((t) => t.id === templateId) ?? templates[0] ?? null;

  // A new template brings its theme, layout and sizes.
  useEffect(() => {
    if (!template) return;
    setTemplateId(template.id);
    setTheme(template.theme);
    setLayout(template.layout);
    setHeadline('');
    setTitleCase(null);
    setHeadlineCase(null);
    setShows({});
    setCaption(null);
    if (!template.formats.includes(format)) setFormat(template.formats[0] ?? KIND_FORMATS[kind][0]!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template?.id]);

  const comparablesQ = useQuery({
    queryKey: ['marketing', 'comparables', propertyId],
    queryFn: () => api.get<Comparables>(`/marketing/properties/${propertyId}/comparables`),
    enabled: format === 'valuation',
  });

  const photos = ctx?.photos ?? [];
  const order = chosen ?? photos.slice(0, 8).map((p) => p.key);
  const photoUrls = order.map((k) => photos.find((p) => p.key === k)).filter((p): p is NonNullable<typeof p> => !!p).map((p) => `${p.url}?w=1600`);
  const url = ctx?.property.websiteUrl ? ctx.property.websiteUrl[locale] : null;
  const qr = useQr(url, settings?.brand.primaryColor ?? '#111111');

  const base = template ? withTemplateOptions(template.options) : null;
  const templateHeadline = base ? (locale === 'es' ? base.headlineEs : base.headlineEn) : '';
  const resetToTemplate = () => {
    if (!template) return;
    setTheme(template.theme);
    setLayout(template.layout);
    setHeadline('');
    setTitleCase(null);
    setHeadlineCase(null);
    setShows({});
    setCaption(null);
  };

  const input: DesignInput | null =
    ctx && settings && template
      ? {
          ctx,
          brand: settings.brand,
          agencyName: settings.agencyName,
          logoUrl: logoUrl(settings),
          theme,
          layout,
          options: {
            ...withTemplateOptions(template.options),
            ...shows,
            ...(headline ? (locale === 'es' ? { headlineEs: headline } : { headlineEn: headline }) : {}),
            ...(titleCase ? { titleCase } : {}),
            ...(headlineCase ? { headlineCase } : {}),
          },
          locale,
          photos: photoUrls,
          qr,
          url,
          comparables: comparablesQ.data ?? null,
        }
      : null;
  const pages = input ? designPages(format, input) : [];
  const f = MARKETING_FORMATS[format];
  const scale = PREVIEW_WIDTH[f.output] / f.width;
  const pattern = template ? (locale === 'es' ? template.captionEs : template.captionEn) : '';
  const filledCaption = input && pattern ? fillCaption(pattern, captionValues(input)) : '';
  const text = caption ?? filledCaption;
  // Anything set here that differs from the template makes this design a custom one.
  const custom =
    !!template &&
    !!base &&
    (theme !== template.theme ||
      (kind === 'social' && layout !== template.layout) ||
      (!!headline && headline !== templateHeadline) ||
      (!!titleCase && titleCase !== base.titleCase) ||
      (!!headlineCase && headlineCase !== base.headlineCase) ||
      OPTION_LABELS.some(([k]) => shows[k] !== undefined && shows[k] !== base[k]) ||
      (caption !== null && caption !== filledCaption));
  const baseName = ctx ? `${ctx.property.reference}-${format}-${locale}` : 'marketing';
  const templateName = template ? (custom ? `${template.name} (${tx('custom', 'personalizada')})` : template.name) : '';
  const title = ctx && template ? `${pick(TEMPLATE_KIND_LABELS[kind].en, TEMPLATE_KIND_LABELS[kind].es)} · ${templateName} · ${ctx.property.reference}` : '';

  const render = async (): Promise<ExportedFile[]> => {
    const nodes = Array.from(pagesRef.current?.querySelectorAll<HTMLElement>('[data-page] > div > div > div') ?? []);
    return exportPages(format, nodes, baseName);
  };

  const download = async () => {
    setBusy('download');
    try {
      const files = await render();
      if (files.length === 1) downloadBlob(files[0]!.blob, files[0]!.name);
      else await downloadFiles(files, baseName, text || undefined);
    } catch (e) {
      toast(
        e instanceof MissingPhotosError
          ? tx(`${e.count} picture(s) did not load, so the file was not made. Try again in a moment.`, `${e.count} imagen(es) no se han cargado, así que no se ha creado el archivo. Inténtalo de nuevo en un momento.`)
          : tx('Could not make the file. Try again.', 'No se ha podido crear el archivo. Inténtalo de nuevo.'),
        true,
      );
    } finally {
      setBusy(null);
    }
  };

  const save = useMutation({
    mutationFn: async () => {
      setBusy('save');
      try {
        const files = await render();
        const body = new FormData();
        body.append('meta', JSON.stringify({ propertyId, templateId: template?.id ?? null, format, locale, title, caption: text, width: f.width, height: f.height, pages: f.output === 'pdf' ? pages.length : null }));
        for (const file of files) body.append('files', file.blob, file.name);
        return await api.form<AssetView[]>('/marketing/assets', body);
      } finally {
        setBusy(null);
      }
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ASSETS_KEY });
      toast(saved[0]?.status === 'pending' ? tx('Saved. It waits for approval before it can be downloaded.', 'Guardado. Queda pendiente de aprobación antes de poder descargarse.') : tx('Saved to the library', 'Guardado en la biblioteca'));
    },
  });

  const copyCaption = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast(tx('Caption copied', 'Texto copiado'));
    } catch {
      toast(tx('Select the text and copy it.', 'Selecciona el texto y cópialo.'), true);
    }
  };

  const togglePhoto = (key: string) => {
    const now = order.includes(key) ? order.filter((k) => k !== key) : order.length < MAX_PHOTOS ? [...order, key] : order;
    setChosen(now);
  };
  const moveFirst = (key: string) => setChosen([key, ...order.filter((k) => k !== key)]);

  const loading = ctxQ.isLoading || settingsQ.isLoading || templatesQ.isLoading;
  const error = ctxQ.error || settingsQ.error || templatesQ.error;

  return (
    <div className="studio" role="dialog" aria-modal="true" aria-label={tx('Marketing studio', 'Estudio de marketing')}>
      <aside className="studio-side">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>{tx('Marketing studio', 'Estudio de marketing')}</h2>
          <button className="btn ghost small" onClick={onClose} disabled={!!busy} aria-label={tx('Close', 'Cerrar')}>✕</button>
        </div>
        {ctx && <div className="small muted">{ctx.property.reference} · {pick(ctx.property.title.en, ctx.property.title.es)}</div>}
        <ErrorAlert error={error} />
        {loading && <Loading />}
        {ctx && settings && (
          <>
            <div className="seg" role="group" aria-label={tx('What to make', 'Qué crear')} style={{ flexWrap: 'wrap' }}>
              {(Object.keys(KIND_FORMATS) as TemplateKind[]).map((k) => (
                <button
                  key={k}
                  className={kind === k ? 'active' : ''}
                  onClick={() => {
                    setKind(k);
                    setTemplateId(null);
                    setFormat(KIND_FORMATS[k][0]!);
                  }}
                >
                  {pick(TEMPLATE_KIND_LABELS[k].en, TEMPLATE_KIND_LABELS[k].es)}
                </button>
              ))}
            </div>
            <label className="field">
              <span className="flex items-center gap-2">
                {tx('Template', 'Plantilla')}
                {custom && <Badge variant="secondary">{tx('Custom', 'Personalizada')}</Badge>}
              </span>
              <SelectField
                value={template?.id ?? ''}
                onChange={setTemplateId}
                placeholder={tx('Choose a template', 'Elige una plantilla')}
                options={templates.map((t) => ({
                  value: t.id,
                  label: t.name,
                  icon: MARKETING_KIND_ICON[t.kind],
                  description: `${pick(THEME_HEADLINES[t.theme].en, THEME_HEADLINES[t.theme].es)} · ${t.scope === 'personal' ? tx('only me', 'solo yo') : tx('whole agency', 'toda la agencia')}`,
                }))}
              />
            </label>
            {!template && <p className="small muted">{tx('There is no template of this kind yet.', 'Aún no hay plantillas de este tipo.')}</p>}
            {custom && (
              <div className="flex items-start justify-between gap-3 text-xs text-muted-foreground">
                <span>{tx('Changed here for this design. The template itself stays as it is.', 'Cambiado aquí para este diseño. La plantilla no cambia.')}</span>
                <button type="button" className="btn ghost small shrink-0" onClick={resetToTemplate}>{tx('Reset to template', 'Volver a la plantilla')}</button>
              </div>
            )}
            {template && <Separator className="my-1" />}
            {template && kind === 'social' && (
              <label className="field">
                <span>{tx('Size', 'Tamaño')}</span>
                <SelectField
                  value={format}
                  onChange={(v) => setFormat(v as MarketingFormat)}
                  options={template.formats.map((fm) => ({
                    value: fm,
                    label: formatLabel(fm),
                    description: `${MARKETING_FORMATS[fm].width}×${MARKETING_FORMATS[fm].height}`,
                    icon: <span className="block rounded-[2px] border-2 border-current" style={{ width: 14 * Math.min(1, MARKETING_FORMATS[fm].width / MARKETING_FORMATS[fm].height), height: 14 * Math.min(1, MARKETING_FORMATS[fm].height / MARKETING_FORMATS[fm].width) }} />,
                  }))}
                />
              </label>
            )}
            <div className="grid2" style={{ gap: 10 }}>
              <label className="field">
                <span>{tx('Language', 'Idioma')}</span>
                <Segmented value={locale} onChange={setLocale} options={[{ value: 'es' as const, label: '🇪🇸 Español' }, { value: 'en' as const, label: '🇬🇧 English' }]} />
              </label>
              {kind === 'social' && (
                <label className="field">
                  <span>{tx('Design', 'Diseño')}</span>
                  <SelectField value={layout} onChange={(v) => setLayout(v as TemplateLayout)} options={TEMPLATE_LAYOUTS.map((l) => ({ value: l, label: pick(LAYOUT_LABELS[l].en, LAYOUT_LABELS[l].es) }))} />
                </label>
              )}
            </div>
            {kind !== 'valuation' && (
              <div className="grid2" style={{ gap: 10 }}>
                <label className="field">
                  <span>{tx('Message', 'Mensaje')}</span>
                  <SelectField value={theme} onChange={(v) => setTheme(v as TemplateTheme)} options={TEMPLATE_THEMES.map((th) => ({ value: th, label: pick(THEME_HEADLINES[th].en, THEME_HEADLINES[th].es), icon: THEME_ICON[th] }))} />
                </label>
                <label className="field">
                  <span>{tx('Own headline', 'Titular propio')}</span>
                  <input className="input" value={headline} maxLength={80} placeholder={templateHeadline || pick(THEME_HEADLINES[theme].en, THEME_HEADLINES[theme].es)} onChange={(e) => setHeadline(e.target.value)} />
                </label>
              </div>
            )}
            {template && (
              <div className="grid2" style={{ gap: 10 }}>
                <label className="field">
                  <span>{tx('Title letters', 'Letras del título')}</span>
                  <SelectField value={titleCase ?? withTemplateOptions(template.options).titleCase} onChange={(v) => setTitleCase(v as TextCase)} options={caseOptions} />
                </label>
                {kind !== 'valuation' && (
                  <label className="field">
                    <span>{tx('Headline letters', 'Letras del titular')}</span>
                    <SelectField value={headlineCase ?? withTemplateOptions(template.options).headlineCase} onChange={(v) => setHeadlineCase(v as TextCase)} options={caseOptions} />
                  </label>
                )}
              </div>
            )}
            {template && base && (
              <div className="field">
                <span>{tx('Show', 'Mostrar')}</span>
                <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  {OPTION_LABELS.map(([k, en, es]) => {
                    const on = shows[k] ?? base[k];
                    return (
                      <label key={k} className={on ? 'chip on' : 'chip'}>
                        <input type="checkbox" checked={on} onChange={(e) => setShows((s) => ({ ...s, [k]: e.target.checked }))} />
                        {tx(en, es)}
                      </label>
                    );
                  })}
                </div>
                {!(shows.showEnergy ?? base.showEnergy) && <small className="muted">{tx('Spanish rules generally ask for the energy rating in property adverts.', 'La normativa suele exigir el certificado energético en los anuncios de inmuebles.')}</small>}
              </div>
            )}
            <div className="field">
              <span>
                {tx('Photos', 'Fotos')} <small className="muted">{tx('Tap to add or remove. The first is the main one; double tap to make it first.', 'Toca para añadir o quitar. La primera es la principal; doble toque para ponerla primera.')}</small>
              </span>
              {photos.length === 0 ? (
                <p className="small muted">{tx('This property has no photos yet.', 'Este inmueble aún no tiene fotos.')}</p>
              ) : (
                <div className="photo-pick">
                  {photos.map((p) => {
                    const n = order.indexOf(p.key);
                    return (
                      <button key={p.key} type="button" className={n >= 0 ? 'on' : ''} onClick={() => togglePhoto(p.key)} onDoubleClick={() => moveFirst(p.key)} aria-pressed={n >= 0}>
                        <img src={`${p.url}?w=300`} alt="" loading="lazy" />
                        {n >= 0 && <span className="n">{n + 1}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {!url && <p className="small muted">{tx('The QR code and link appear once the listing is live on the website.', 'El código QR y el enlace aparecen cuando el anuncio está publicado en la web.')}</p>}
            {kind === 'social' && (
              <label className="field">
                <span>{tx('Caption', 'Texto de la publicación')}</span>
                <textarea className="input" rows={8} value={text} onChange={(e) => setCaption(e.target.value)} />
              </label>
            )}
            {format === 'valuation' && comparablesQ.data && !comparablesQ.data.comparables.length && (
              <p className="small muted">{tx('No similar properties found yet, so the pack shows no price range.', 'Aún no hay inmuebles parecidos, así que el dossier no muestra un rango de precio.')}</p>
            )}
            <ErrorAlert error={save.error} />
            <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 'auto' }}>
              <button className="btn primary" disabled={!input || !!busy} onClick={download}>
                {busy === 'download' ? tx('Making…', 'Creando…') : f.output === 'pdf' ? tx('Download PDF', 'Descargar PDF') : tx('Download', 'Descargar')}
              </button>
              <button className="btn" disabled={!input || !!busy} onClick={() => save.mutate()}>
                {busy === 'save' ? tx('Saving…', 'Guardando…') : tx('Save to library', 'Guardar en la biblioteca')}
              </button>
              {kind === 'social' && text && (
                <button className="btn ghost" onClick={copyCaption}>
                  {tx('Copy caption', 'Copiar texto')}
                </button>
              )}
            </div>
            {kind === 'social' && (
              <p className="small muted">
                {tx('Save it to the library to publish it on the agency’s Instagram and Facebook, now or at a set time, once it is approved. You can also download the picture and paste the caption to post it yourself.', 'Guárdalo en la biblioteca para publicarlo en el Instagram y el Facebook de la agencia, ahora o a una hora fijada, una vez aprobado. También puedes descargar la imagen y pegar el texto para publicarlo tú.')}
              </p>
            )}
          </>
        )}
      </aside>
      <main className="studio-main" ref={pagesRef}>
        {input && (
          <div className="studio-pages">
            {pages.map((p, n) => (
              <div key={n} data-page className="studio-page" style={{ width: p.width * scale, height: p.height * scale }}>
                <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0', width: p.width, height: p.height }}>
                  <div>{p.node}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
