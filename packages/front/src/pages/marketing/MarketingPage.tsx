import { PlusIcon, UserIcon, UsersIcon } from 'lucide-react';
import { MARKETING_KIND_ICON, THEME_ICON } from './icons';
import { Segmented, SelectField } from '@/components/select-field';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BRAND_FONTS,
  CAPTION_FIELDS,
  DEFAULT_TEMPLATE_OPTIONS,
  HEX_COLOR,
  KIND_FORMATS,
  LAYOUT_LABELS,
  TEMPLATE_KIND_LABELS,
  TEMPLATE_KINDS,
  TEMPLATE_LAYOUTS,
  TEMPLATE_THEMES,
  THEME_HEADLINES,
  TEXT_CASES,
  TEXT_CASE_LABELS,
  type BrandKit,
  type MarketingFormat,
  type TemplateKind,
  type TemplateLayout,
  type TemplateOptions,
  type TemplateScope,
  type TemplateTheme,
  type TextCase,
} from '@realvilla/shared';
import { lazy, Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { BrandMark, fontStack, installBrandFonts } from './brand';
import { AssetLibrary } from './Library';
import { RecordPicker, type PickResult } from '../work/shared';
import { MARKETING_SETTINGS_KEY, TEMPLATES_KEY, useFormatLabel, useMarketingSettings, useTemplates } from './shared';
import type { StudioSettings, TemplateView } from './types';

const fontOptions = BRAND_FONTS.map((f) => ({ value: f, label: f, icon: <span className="text-sm leading-none font-semibold" style={{ fontFamily: fontStack(f) }}>Aa</span> }));

interface Draft {
  name: string;
  scope: TemplateScope;
  kind: TemplateKind;
  theme: TemplateTheme;
  layout: TemplateLayout;
  formats: MarketingFormat[];
  options: TemplateOptions;
  captionEn: string;
  captionEs: string;
}

const OPTION_LABELS: [keyof TemplateOptions, string, string][] = [
  ['showPrice', 'Price', 'Precio'],
  ['showEnergy', 'Energy rating', 'Certificado energético'],
  ['showAgent', 'Agent contact', 'Contacto del agente'],
  ['showQr', 'QR code to the listing', 'Código QR al anuncio'],
  ['showReference', 'Reference', 'Referencia'],
  ['showFeatures', 'Rooms, size and features', 'Habitaciones, superficie y características'],
];

function TemplateEditor({ start, canAgency, onClose }: { start: TemplateView | null; canAgency: boolean; onClose: () => void }) {
  const { tx, pick } = useI18n();
  const qc = useQueryClient();
  const formatLabel = useFormatLabel();
  const [d, setD] = useState<Draft>(
    start
      ? { name: start.name, scope: start.scope, kind: start.kind, theme: start.theme, layout: start.layout, formats: start.formats, options: start.options, captionEn: start.captionEn, captionEs: start.captionEs }
      : { name: '', scope: 'personal', kind: 'social', theme: 'just_listed', layout: 'classic', formats: KIND_FORMATS.social, options: DEFAULT_TEMPLATE_OPTIONS, captionEn: '', captionEs: '' },
  );
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const save = useMutation({
    mutationFn: () => {
      const { scope, ...rest } = d;
      return start ? api.patch(`/marketing/templates/${start.id}`, rest) : api.post('/marketing/templates', { ...rest, scope });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
      onClose();
    },
  });
  const allowed = KIND_FORMATS[d.kind];
  return (
    <Modal
      wide
      title={start ? tx('Edit template', 'Editar plantilla') : tx('New template', 'Nueva plantilla')}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>{tx('Cancel', 'Cancelar')}</button>
          <button className="btn primary" disabled={save.isPending || !d.name.trim() || !d.formats.length} onClick={() => save.mutate()}>{tx('Save', 'Guardar')}</button>
        </>
      }
    >
      <div className="stack">
        <div className="grid2">
          <Field label={tx('Name', 'Nombre')}>
            <input className="input" value={d.name} maxLength={120} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label={tx('Who uses it', 'Quién la usa')}>
            <Segmented
              className="self-start"
              value={d.scope}
              disabled={!!start || !canAgency}
              onChange={(v) => set('scope', v)}
              options={[
                { value: 'personal' as TemplateScope, label: tx('Only me', 'Solo yo'), icon: <UserIcon /> },
                ...(canAgency ? [{ value: 'agency' as TemplateScope, label: tx('The whole agency', 'Toda la agencia'), icon: <UsersIcon /> }] : []),
              ]}
            />
          </Field>
          <Field label={tx('Kind', 'Tipo')}>
            <SelectField
              value={d.kind}
              onChange={(v) => {
                const k = v as TemplateKind;
                setD((x) => ({ ...x, kind: k, formats: KIND_FORMATS[k] }));
              }}
              options={TEMPLATE_KINDS.map((k) => ({ value: k, label: pick(TEMPLATE_KIND_LABELS[k].en, TEMPLATE_KIND_LABELS[k].es), icon: MARKETING_KIND_ICON[k] }))}
            />
          </Field>
          <Field label={tx('Message', 'Mensaje')}>
            <SelectField value={d.theme} onChange={(v) => set('theme', v as TemplateTheme)} options={TEMPLATE_THEMES.map((t) => ({ value: t, label: pick(THEME_HEADLINES[t].en, THEME_HEADLINES[t].es), icon: THEME_ICON[t] }))} />
          </Field>
          {d.kind === 'social' && (
            <Field label={tx('Design', 'Diseño')}>
              <Segmented className="self-start" value={d.layout} onChange={(v) => set('layout', v)} options={TEMPLATE_LAYOUTS.map((l) => ({ value: l, label: pick(LAYOUT_LABELS[l].en, LAYOUT_LABELS[l].es) }))} />
            </Field>
          )}
        </div>
        {allowed.length > 1 && (
          <div className="field">
            <span>{tx('Sizes', 'Tamaños')}</span>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              {allowed.map((f) => (
                <label key={f} className="chip">
                  <input type="checkbox" checked={d.formats.includes(f)} onChange={(e) => set('formats', e.target.checked ? allowed.filter((x) => x === f || d.formats.includes(x)) : d.formats.filter((x) => x !== f))} />
                  {formatLabel(f)}
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="field">
          <span>{tx('Show', 'Mostrar')}</span>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {OPTION_LABELS.map(([k, en, es]) => (
              <label key={k} className="chip">
                <input type="checkbox" checked={!!d.options[k]} onChange={(e) => set('options', { ...d.options, [k]: e.target.checked })} />
                {tx(en, es)}
              </label>
            ))}
          </div>
          {!d.options.showEnergy && <small className="muted">{tx('Spanish rules generally ask for the energy rating in property adverts.', 'La normativa suele exigir el certificado energético en los anuncios de inmuebles.')}</small>}
        </div>
        <div className="grid2">
          <Field label={tx('Title letters', 'Letras del título')}>
            <SelectField value={d.options.titleCase} onChange={(v) => set('options', { ...d.options, titleCase: v as TextCase })} options={TEXT_CASES.map((c) => ({ value: c, label: pick(TEXT_CASE_LABELS[c].en, TEXT_CASE_LABELS[c].es) }))} />
          </Field>
          <Field label={tx('Headline letters', 'Letras del titular')}>
            <SelectField value={d.options.headlineCase} onChange={(v) => set('options', { ...d.options, headlineCase: v as TextCase })} options={TEXT_CASES.map((c) => ({ value: c, label: pick(TEXT_CASE_LABELS[c].en, TEXT_CASE_LABELS[c].es) }))} />
          </Field>
        </div>
        <div className="grid2">
          <Field label={tx('Own headline, Spanish', 'Titular propio, español')}>
            <input className="input" value={d.options.headlineEs} maxLength={80} placeholder={THEME_HEADLINES[d.theme].es} onChange={(e) => set('options', { ...d.options, headlineEs: e.target.value })} />
          </Field>
          <Field label={tx('Own headline, English', 'Titular propio, inglés')}>
            <input className="input" value={d.options.headlineEn} maxLength={80} placeholder={THEME_HEADLINES[d.theme].en} onChange={(e) => set('options', { ...d.options, headlineEn: e.target.value })} />
          </Field>
        </div>
        {d.kind === 'social' && (
          <>
            <div className="grid2">
              <Field label={tx('Caption, Spanish', 'Texto, español')}>
                <textarea className="input" rows={8} value={d.captionEs} maxLength={2200} onChange={(e) => set('captionEs', e.target.value)} />
              </Field>
              <Field label={tx('Caption, English', 'Texto, inglés')}>
                <textarea className="input" rows={8} value={d.captionEn} maxLength={2200} onChange={(e) => set('captionEn', e.target.value)} />
              </Field>
            </div>
            <small className="muted">
              {tx('Words in braces are filled from the property:', 'Las palabras entre llaves se rellenan con el inmueble:')} {CAPTION_FIELDS.map((f) => `{${f}}`).join(' ')}
            </small>
          </>
        )}
        <ErrorAlert error={save.error} />
      </div>
    </Modal>
  );
}

function TemplatesTab({ settings }: { settings: StudioSettings }) {
  const { tx, pick } = useI18n();
  const { me, can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const formatLabel = useFormatLabel();
  const list = useTemplates();
  const [editing, setEditing] = useState<TemplateView | 'new' | null>(null);
  const [deleting, setDeleting] = useState<TemplateView | null>(null);
  const copy = useMutation({
    mutationFn: (t: TemplateView) => api.post<TemplateView>(`/marketing/templates/${t.id}/copy`),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
      toast(tx('Copied to your templates', 'Copiada a tus plantillas'));
      setEditing(t);
    },
  });
  const remove = useMutation({
    mutationFn: (t: TemplateView) => api.del(`/marketing/templates/${t.id}`),
    onSuccess: () => {
      setDeleting(null);
      qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
    },
  });
  if (list.isLoading) return <Loading />;
  const all = list.data ?? [];
  const groups: [string, TemplateView[]][] = [
    [tx('Agency templates', 'Plantillas de la agencia'), all.filter((t) => t.scope === 'agency')],
    [tx('My templates', 'Mis plantillas'), all.filter((t) => t.scope === 'personal' && t.ownerUserId === me?.user.id)],
    [tx('Colleagues’ templates', 'Plantillas de compañeros'), all.filter((t) => t.scope === 'personal' && t.ownerUserId !== me?.user.id)],
  ];
  const canCreate = can('template', 'create');
  return (
    <div className="stack">
      <ErrorAlert error={list.error || copy.error} />
      {canCreate && (
        <div>
          <button className="btn primary" onClick={() => setEditing('new')}>{tx('New template', 'Nueva plantilla')}</button>
        </div>
      )}
      {groups
        .filter(([, items], n) => items.length || n < 2)
        .map(([title, items]) => (
          <div key={title} className="card">
            <div className="card-pad" style={{ paddingBottom: 0 }}>
              <h3 style={{ margin: 0 }}>{title}</h3>
            </div>
            {!items.length ? (
              <div className="empty small">{tx('None yet. Copy an agency template to adjust it for yourself.', 'Aún ninguna. Copia una plantilla de la agencia para adaptarla.')}</div>
            ) : (
              <table className="table">
                <tbody>
                  {items.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <strong>{t.name}</strong>
                        {t.scope === 'personal' && t.ownerUserId !== me?.user.id && <div className="small muted">{t.ownerName}</div>}
                      </td>
                      <td className="small">{pick(TEMPLATE_KIND_LABELS[t.kind].en, TEMPLATE_KIND_LABELS[t.kind].es)} · {pick(THEME_HEADLINES[t.theme].en, THEME_HEADLINES[t.theme].es)}</td>
                      <td className="small muted">{t.formats.map(formatLabel).join(', ')}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {t.canEdit && <button className="btn small ghost" onClick={() => setEditing(t)}>{tx('Edit', 'Editar')}</button>}
                        {canCreate && <button className="btn small ghost" disabled={copy.isPending} onClick={() => copy.mutate(t)}>{tx('Make my copy', 'Hacer mi copia')}</button>}
                        {t.canDelete && <button className="btn small ghost danger" onClick={() => setDeleting(t)}>{tx('Delete', 'Eliminar')}</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      {editing && <TemplateEditor start={editing === 'new' ? null : editing} canAgency={settings.canEditBrand} onClose={() => setEditing(null)} />}
      {deleting && (
        <Modal
          title={tx('Delete this template?', '¿Eliminar esta plantilla?')}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button className="btn" onClick={() => setDeleting(null)}>{tx('Cancel', 'Cancelar')}</button>
              <button className="btn danger solid" disabled={remove.isPending} onClick={() => remove.mutate(deleting)}>{tx('Delete', 'Eliminar')}</button>
            </>
          }
        >
          <p>{tx('What was already made with it stays in the library.', 'Lo que ya se creó con ella sigue en la biblioteca.')}</p>
          <ErrorAlert error={remove.error} />
        </Modal>
      )}
    </div>
  );
}

function ColorField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled: boolean }) {
  return (
    <Field label={label}>
      <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
        <input type="color" value={HEX_COLOR.test(value) ? value : '#000000'} disabled={disabled} onChange={(e) => onChange(e.target.value.toUpperCase())} style={{ flex: 'none', width: 44, height: 38, padding: 2, border: '1px solid var(--line)', borderRadius: 8, background: '#fff' }} />
        <input className="input" style={{ flex: 1, minWidth: 0 }} value={value} disabled={disabled} maxLength={7} onChange={(e) => onChange(e.target.value)} />
      </div>
    </Field>
  );
}

function BrandTab({ settings }: { settings: StudioSettings }) {
  const { tx } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [brand, setBrand] = useState<BrandKit>(settings.brand);
  const [approval, setApproval] = useState(settings.approvalRequired);
  useEffect(() => {
    setBrand(settings.brand);
    setApproval(settings.approvalRequired);
  }, [settings]);
  const editable = settings.canEditBrand;
  const set = <K extends keyof BrandKit>(k: K, v: BrandKit[K]) => setBrand((b) => ({ ...b, [k]: v }));
  const save = useMutation({
    mutationFn: () => api.patch<StudioSettings>('/marketing/settings', { brand, ...(settings.canChangeApproval ? { approvalRequired: approval } : {}) }),
    onSuccess: (data) => {
      qc.setQueryData(MARKETING_SETTINGS_KEY, data);
      toast(tx('Saved', 'Guardado'));
    },
  });
  const upload = useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append('file', file);
      return api.form<{ id: string }>('/marketing/logo', body);
    },
    onSuccess: (r) => set('logoFileId', r.id),
  });
  const valid = [brand.primaryColor, brand.accentColor, brand.backgroundColor].every((c) => HEX_COLOR.test(c));
  return (
    <div className="stack">
      {!editable && <div className="alert">{tx('Only people who edit brand templates can change the brand kit.', 'Solo quien edita las plantillas de marca puede cambiar el kit de marca.')}</div>}
      <div className="card card-pad stack">
        <h3 style={{ margin: 0 }}>{tx('Logo and colours', 'Logo y colores')}</h3>
        <div className="brand-preview" style={{ background: brand.backgroundColor, color: brand.primaryColor }}>
          <BrandMark height={30} accent={brand.accentColor} dark={brand.primaryColor} logoUrl={brand.logoFileId ? `/api/media/${brand.logoFileId}` : null} />
          <div style={{ fontFamily: fontStack(brand.headingFont), fontSize: 30, marginTop: 14 }}>{tx('Villa with sea views', 'Villa con vistas al mar')}</div>
          <div style={{ fontFamily: fontStack(brand.bodyFont), fontSize: 14, opacity: 0.75 }}>Adeje · 4 {tx('bedrooms', 'dormitorios')} · 250 m²</div>
          <div style={{ fontFamily: fontStack(brand.headingFont), fontSize: 26, color: brand.accentColor, marginTop: 6 }}>1.250.000 €</div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <label className={`btn small${editable ? '' : ' disabled'}`}>
            {tx('Upload a logo (PNG or JPG)', 'Subir un logo (PNG o JPG)')}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={!editable} onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])} />
          </label>
          {brand.logoFileId && editable && <button className="btn small ghost" onClick={() => set('logoFileId', null)}>{tx('Use the REALVILLA lettering', 'Usar las letras de REALVILLA')}</button>}
        </div>
        <ErrorAlert error={upload.error} />
        <div className="grid2">
          <ColorField label={tx('Dark colour', 'Color oscuro')} value={brand.primaryColor} onChange={(v) => set('primaryColor', v)} disabled={!editable} />
          <ColorField label={tx('Accent colour', 'Color de acento')} value={brand.accentColor} onChange={(v) => set('accentColor', v)} disabled={!editable} />
          <ColorField label={tx('Light background', 'Fondo claro')} value={brand.backgroundColor} onChange={(v) => set('backgroundColor', v)} disabled={!editable} />
          <div />
          <Field label={tx('Heading font', 'Fuente de títulos')}>
            <SelectField value={brand.headingFont} disabled={!editable} onChange={(v) => set('headingFont', v as BrandKit['headingFont'])} options={fontOptions} />
          </Field>
          <Field label={tx('Text font', 'Fuente del texto')}>
            <SelectField value={brand.bodyFont} disabled={!editable} onChange={(v) => set('bodyFont', v as BrandKit['bodyFont'])} options={fontOptions} />
          </Field>
        </div>
      </div>
      <div className="card card-pad stack">
        <h3 style={{ margin: 0 }}>{tx('Agency contact on the material', 'Contacto de la agencia en el material')}</h3>
        <div className="grid2">
          <Field label={tx('Phone', 'Teléfono')}>
            <input className="input" value={brand.phone} maxLength={40} disabled={!editable} onChange={(e) => set('phone', e.target.value)} />
          </Field>
          <Field label="Email">
            <input className="input" type="email" value={brand.email} maxLength={200} disabled={!editable} onChange={(e) => set('email', e.target.value)} />
          </Field>
          <Field label={tx('Tagline, Spanish', 'Lema, español')}>
            <input className="input" value={brand.taglineEs} maxLength={140} disabled={!editable} onChange={(e) => set('taglineEs', e.target.value)} />
          </Field>
          <Field label={tx('Tagline, English', 'Lema, inglés')}>
            <input className="input" value={brand.taglineEn} maxLength={140} disabled={!editable} onChange={(e) => set('taglineEn', e.target.value)} />
          </Field>
        </div>
      </div>
      <div className="card card-pad stack">
        <h3 style={{ margin: 0 }}>{tx('Approval', 'Aprobación')}</h3>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={approval} disabled={!settings.canChangeApproval} onChange={(e) => setApproval(e.target.checked)} />
          {tx('Material made by agents waits for approval before it can be downloaded', 'El material de los agentes queda pendiente de aprobación antes de poder descargarse')}
        </label>
        <small className="muted">{tx('Approvers are the admin and the roles that edit brand templates. Only an admin can change this.', 'Aprueban el administrador y los roles que editan las plantillas de marca. Solo un administrador puede cambiar esto.')}</small>
      </div>
      <ErrorAlert error={save.error} />
      {(editable || settings.canChangeApproval) && (
        <div>
          <button className="btn primary" disabled={save.isPending || !valid} onClick={() => save.mutate()}>{tx('Save', 'Guardar')}</button>
        </div>
      )}
    </div>
  );
}

const TABS = [
  { key: 'library', en: 'Library', es: 'Biblioteca' },
  { key: 'templates', en: 'Templates', es: 'Plantillas' },
  { key: 'brand', en: 'Brand kit', es: 'Kit de marca' },
] as const;

/** Asks which property and what to make, then opens the studio (audit, "Marketing"). */
function CreatePicker({ onPick, onClose }: { onPick: (propertyId: string, kind: TemplateKind) => void; onClose: () => void }) {
  const { tx, pick } = useI18n();
  const [property, setProperty] = useState<PickResult | null>(null);
  const [kind, setKind] = useState<TemplateKind>('social');
  return (
    <Modal
      title={tx('Create marketing material', 'Crear material de marketing')}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>{tx('Cancel', 'Cancelar')}</button>
          <button className="btn primary" disabled={!property} onClick={() => property && onPick(property.id, kind)}>{tx('Open the studio', 'Abrir el estudio')}</button>
        </>
      }
    >
      <div className="stack">
        <Field label={tx('Which property', 'Qué inmueble')}>
          <RecordPicker object="property" value={property} onPick={setProperty} onClear={() => setProperty(null)} placeholder={tx('Reference or title', 'Referencia o título')} />
        </Field>
        <Field label={tx('What to make', 'Qué crear')}>
          <ToggleGroup type="single" variant="outline" value={kind} onValueChange={(v) => v && setKind(v as TemplateKind)} className="flex-wrap">
            {TEMPLATE_KINDS.map((k) => <ToggleGroupItem key={k} value={k}>{pick(TEMPLATE_KIND_LABELS[k].en, TEMPLATE_KIND_LABELS[k].es)}</ToggleGroupItem>)}
          </ToggleGroup>
        </Field>
      </div>
    </Modal>
  );
}

const Studio = lazy(() => import('./Studio').then((m) => ({ default: m.Studio })));

/** Marketing: the library of what was made, the templates and the brand kit. */
export function MarketingPage() {
  const { tx } = useI18n();
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.key === params.get('tab'))?.key ?? 'library') as (typeof TABS)[number]['key'];
  const settings = useMarketingSettings();
  const [picking, setPicking] = useState(false);
  const [studio, setStudio] = useState<{ propertyId: string; kind: TemplateKind } | null>(null);
  useEffect(() => installBrandFonts(), []);
  const canCreate = can('template', 'view') && can('property', 'view');
  return (
    <div className="page">
      <PageHeader
        title="Marketing"
        description={tx('Posts, stories, brochures and valuation packs made from your properties.', 'Posts, historias, folletos y dossieres de valoración creados a partir de tus inmuebles.')}
        actions={canCreate && <Button onClick={() => setPicking(true)}><PlusIcon />{tx('Create', 'Crear')}</Button>}
      />
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'library' ? {} : { tab: v }, { replace: true })} className="mb-4">
        <TabsList>
          {TABS.map((t) => <TabsTrigger key={t.key} value={t.key}>{tx(t.en, t.es)}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      <ErrorAlert error={settings.error} />
      {tab === 'library' && <AssetLibrary onCreate={canCreate ? () => setPicking(true) : undefined} />}
      {tab === 'templates' && settings.data && <TemplatesTab settings={settings.data} />}
      {tab === 'brand' && settings.data && <BrandTab settings={settings.data} />}
      {settings.isLoading && tab !== 'library' && <Loading />}
      {picking && <CreatePicker onClose={() => setPicking(false)} onPick={(propertyId, kind) => (setPicking(false), setStudio({ propertyId, kind }))} />}
      {studio && (
        <Suspense fallback={<div className="studio"><Loading /></div>}>
          <Studio propertyId={studio.propertyId} kind={studio.kind} onClose={() => setStudio(null)} />
        </Suspense>
      )}
    </div>
  );
}
