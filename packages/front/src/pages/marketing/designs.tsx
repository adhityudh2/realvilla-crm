import { PropertyTitle } from './PropertyTitle';
import { MARKETING_FORMATS, THEME_HEADLINES, applyTextCase, type BrandKit, type MarketingFormat, type TemplateLayout, type TemplateOptions, type TemplateTheme } from '@realvilla/shared';
import type { CSSProperties, ReactNode } from 'react';
import { BrandMark, fontStack } from './brand';
import type { Comparables, StudioContext } from './types';

/** Everything a design needs; the same input always draws the same picture. */
export interface DesignInput {
  ctx: StudioContext;
  brand: BrandKit;
  agencyName: string;
  logoUrl: string | null;
  theme: TemplateTheme;
  layout: TemplateLayout;
  options: TemplateOptions;
  locale: 'en' | 'es';
  /** Photo addresses in the order chosen. */
  photos: string[];
  /** QR code picture pointing at the listing on the website. */
  qr: string | null;
  url: string | null;
  comparables?: Comparables | null;
}

export interface DesignPage {
  width: number;
  height: number;
  node: ReactNode;
}

const MAX_SLIDE_PHOTOS = 8;

// ---------- small helpers ----------

const t = (i: DesignInput, en: string, es: string) => (i.locale === 'es' ? es : en);
const pick = (i: DesignInput, v: { en: string; es: string }) => (i.locale === 'es' ? v.es || v.en : v.en || v.es);

/** The website descriptions are written with Markdown marks; the printed page shows the words only. */
export const plainText = (text: string) =>
  text
    .split('\n')
    .filter((line) => !/^\s*[-*_=]{2,}\s*$/.test(line))
    .map((line) =>
      line
        .replace(/^\s*#{1,6}\s+/, '')
        .replace(/^\s*[-*+]\s+/, '• ')
        .replace(/(\*\*|__)(.+?)\1/g, '$2')
        // Bold that runs over a line break leaves its marks behind on each line.
        .replace(/\*\*/g, '')
        .replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
const num = (i: DesignInput, n: number) => new Intl.NumberFormat(i.locale === 'es' ? 'es-ES' : 'en-GB', { maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean }).format(n);
export const priceText = (i: DesignInput) => (i.ctx.property.price !== null ? `${num(i, i.ctx.property.price)} €` : t(i, 'Price on request', 'Precio a consultar'));
export const headlineOf = (i: DesignInput) => (i.locale === 'es' ? i.options.headlineEs : i.options.headlineEn) || pick(i, THEME_HEADLINES[i.theme]);
const titleOf = (i: DesignInput) => pick(i, i.ctx.property.title) || pick(i, i.ctx.property.propertyType);
/** The title and headline as the design shows them, in the letter case the template asks for. */
const shownTitle = (i: DesignInput) => applyTextCase(titleOf(i), i.options.titleCase, i.locale);
const shownHeadline = (i: DesignInput) => applyTextCase(headlineOf(i), i.options.headlineCase, i.locale);
const placeOf = (i: DesignInput) => [pick(i, i.ctx.property.propertyType), pick(i, i.ctx.property.town)].filter(Boolean).join(' · ');
const energyOf = (i: DesignInput) => i.ctx.property.energyRating || t(i, 'pending', 'en trámite');
const isStamp = (i: DesignInput) => i.theme === 'sold' || i.theme === 'reserved';
const showPrice = (i: DesignInput) => i.options.showPrice && !isStamp(i);

interface Fact {
  value: string;
  label: string;
}
const facts = (i: DesignInput, withEnergy = i.options.showEnergy): Fact[] => {
  const p = i.ctx.property;
  const out: Fact[] = [];
  if (p.bedrooms) out.push({ value: String(p.bedrooms), label: t(i, p.bedrooms === 1 ? 'bedroom' : 'bedrooms', p.bedrooms === 1 ? 'dormitorio' : 'dormitorios') });
  if (p.bathrooms) out.push({ value: String(p.bathrooms), label: t(i, p.bathrooms === 1 ? 'bathroom' : 'bathrooms', p.bathrooms === 1 ? 'baño' : 'baños') });
  if (p.builtArea) out.push({ value: `${num(i, p.builtArea)} m²`, label: t(i, 'built', 'construidos') });
  if (p.plotArea) out.push({ value: `${num(i, p.plotArea)} m²`, label: t(i, 'plot', 'parcela') });
  if (withEnergy) out.push({ value: energyOf(i), label: t(i, 'energy rating', 'certificado energético') });
  return out;
};
const factLine = (i: DesignInput) =>
  facts(i, false)
    .map((f) => `${f.value} ${f.label}`)
    .join('  ·  ');

const clamp = (lines: number): CSSProperties => ({ display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical', overflow: 'hidden' });
const heading = (i: DesignInput): CSSProperties => ({ fontFamily: fontStack(i.brand.headingFont), fontWeight: 500, letterSpacing: '0.01em' });
const body = (i: DesignInput): CSSProperties => ({ fontFamily: fontStack(i.brand.bodyFont) });
const kicker = (i: DesignInput, size: number, color = i.brand.accentColor): CSSProperties => ({ ...body(i), fontSize: size, fontWeight: 600, letterSpacing: '0.22em', textTransform: 'uppercase', color });
/** The headline's label style: wide spacing as before, with the letters as the chosen case writes them. */
const headlineKicker = (i: DesignInput, size: number, color = i.brand.accentColor): CSSProperties => ({
  ...kicker(i, size, color),
  textTransform: 'none',
  letterSpacing: i.options.headlineCase === 'upper' ? '0.22em' : '0.06em',
});

function Page({ w, h, bg, i, children }: { w: number; h: number; bg: string; i: DesignInput; children: ReactNode }) {
  return <div style={{ width: w, height: h, position: 'relative', overflow: 'hidden', background: bg, color: i.brand.primaryColor, ...body(i), lineHeight: 1.25, boxSizing: 'border-box' }}>{children}</div>;
}

function Photo({ src, style }: { src: string | undefined; style: CSSProperties }) {
  if (!src) return <div style={{ position: 'absolute', background: 'linear-gradient(135deg,#d9d3c4,#efebe2)', ...style }} />;
  return <img src={src} alt="" crossOrigin="anonymous" style={{ position: 'absolute', objectFit: 'cover', display: 'block', ...style }} />;
}

function Qr({ i, size, label = true, light = false }: { i: DesignInput; size: number; label?: boolean; light?: boolean }) {
  if (!i.options.showQr || !i.qr) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: size * 0.06 }}>
      <div style={{ background: '#fff', padding: size * 0.07, borderRadius: size * 0.04, lineHeight: 0 }}>
        <img src={i.qr} alt="" style={{ width: size, height: size, display: 'block' }} />
      </div>
      {label && <div style={{ ...body(i), fontSize: size * 0.11, letterSpacing: '0.08em', color: light ? '#fff' : i.brand.primaryColor, opacity: 0.8 }}>{t(i, 'Scan to view', 'Escanea para verla')}</div>}
    </div>
  );
}

function Energy({ i, size, light }: { i: DesignInput; size: number; light?: boolean }) {
  if (!i.options.showEnergy) return null;
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.4, fontSize: size, color: light ? '#fff' : i.brand.primaryColor, ...body(i) }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: size * 1.7, height: size * 1.7, padding: `0 ${size * 0.3}px`, borderRadius: size * 0.25, background: i.brand.accentColor, color: i.brand.primaryColor, fontWeight: 700 }}>
        {energyOf(i).length <= 2 ? energyOf(i) : '·'}
      </span>
      {t(i, 'Energy rating', 'Certificado energético')}
      {energyOf(i).length > 2 ? ` ${energyOf(i)}` : ''}
    </div>
  );
}

function Stamp({ i, w }: { i: DesignInput; w: number }) {
  if (!isStamp(i)) return null;
  const band = w * 0.62;
  return (
    <div
      style={{
        position: 'absolute',
        top: w * 0.12,
        right: -band * 0.26,
        width: band,
        transform: 'rotate(35deg)',
        background: i.brand.accentColor,
        color: i.brand.primaryColor,
        textAlign: 'center',
        padding: `${w * 0.018}px 0`,
        ...kicker(i, w * 0.04, i.brand.primaryColor),
        letterSpacing: '0.3em',
        boxShadow: '0 6px 24px rgba(0,0,0,.25)',
      }}
    >
      {pick(i, THEME_HEADLINES[i.theme])}
    </div>
  );
}

// ---------- social posts ----------

function SocialClassic({ i, w, h, photo }: { i: DesignInput; w: number; h: number; photo?: string }) {
  const u = Math.sqrt(w * h) / 1080;
  const wide = w > h * 1.3;
  const band = wide ? h * 0.36 : h * (h > w * 1.5 ? 0.3 : 0.33);
  const pad = 52 * u;
  return (
    <Page w={w} h={h} bg={i.brand.primaryColor} i={i}>
      <Photo src={photo} style={{ left: 0, top: 0, width: w, height: h - band }} />
      <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: 220 * u, background: 'linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,0))' }} />
      <div style={{ position: 'absolute', left: pad, top: pad * 0.8 }}>
        <BrandMark height={30 * u} accent={i.brand.accentColor} dark="#ffffff" logoUrl={i.logoUrl} />
      </div>
      {i.options.showReference && <div style={{ position: 'absolute', right: pad, top: pad * 0.85, ...kicker(i, 18 * u, '#fff') }}>Ref. {i.ctx.property.reference}</div>}
      <Stamp i={i} w={w} />
      <div style={{ position: 'absolute', left: 0, bottom: 0, width: w, height: band, background: i.brand.primaryColor, color: '#fff', padding: `${pad * 0.85}px ${pad}px`, boxSizing: 'border-box', display: 'flex', gap: pad * 0.7 }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 * u }}>
          <div style={headlineKicker(i, 21 * u)}>{shownHeadline(i)}</div>
          <PropertyTitle text={shownTitle(i)} style={heading(i)} size={(wide ? 50 : 60) * u} height={(wide ? 74 : 124) * u} />
          <div style={{ fontSize: 22 * u, opacity: 0.85 }}>{placeOf(i)}</div>
          {i.options.showFeatures && <div style={{ fontSize: 21 * u, opacity: 0.75, marginTop: 'auto' }}>{factLine(i)}</div>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 * u }}>
          {showPrice(i) ? <div style={{ ...heading(i), fontSize: 56 * u, color: i.brand.accentColor, whiteSpace: 'nowrap' }}>{priceText(i)}</div> : <span />}
          <Qr i={i} size={(wide ? 92 : 110) * u} light label={false} />
          <Energy i={i} size={16 * u} light />
        </div>
      </div>
    </Page>
  );
}

function SocialFramed({ i, w, h, photo }: { i: DesignInput; w: number; h: number; photo?: string }) {
  const u = Math.sqrt(w * h) / 1080;
  const inset = 34 * u;
  const pad = 46 * u;
  return (
    <Page w={w} h={h} bg={i.brand.primaryColor} i={i}>
      <Photo src={photo} style={{ inset: 0, width: w, height: h }} />
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(rgba(0,0,0,.5) 0%,rgba(0,0,0,0) 28%,rgba(0,0,0,0) 55%,rgba(0,0,0,.45) 100%)' }} />
      <div style={{ position: 'absolute', inset, border: `${Math.max(2, 2.5 * u)}px solid ${i.brand.accentColor}` }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: inset + pad * 0.9, display: 'flex', justifyContent: 'center' }}>
        <BrandMark height={32 * u} accent={i.brand.accentColor} dark="#ffffff" logoUrl={i.logoUrl} />
      </div>
      <Stamp i={i} w={w} />
      <div style={{ position: 'absolute', left: inset + pad, bottom: inset + pad, width: w * 0.66, background: i.brand.backgroundColor, padding: `${pad * 0.9}px ${pad}px`, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 12 * u }}>
        <div style={headlineKicker(i, 19 * u)}>{shownHeadline(i)}</div>
        <PropertyTitle text={shownTitle(i)} style={heading(i)} size={50 * u} height={106 * u} />
        <div style={{ fontSize: 20 * u, opacity: 0.75 }}>{placeOf(i)}</div>
        {i.options.showFeatures && <div style={{ fontSize: 19 * u, opacity: 0.7 }}>{factLine(i)}</div>}
        {showPrice(i) && <div style={{ ...heading(i), fontSize: 46 * u, color: i.brand.primaryColor, borderTop: `1px solid ${i.brand.accentColor}`, paddingTop: 10 * u, marginTop: 4 * u }}>{priceText(i)}</div>}
        <Energy i={i} size={15 * u} />
      </div>
      <div style={{ position: 'absolute', right: inset + pad * 0.8, bottom: inset + pad * 0.8, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 12 * u }}>
        {i.options.showReference && <div style={kicker(i, 16 * u, '#fff')}>Ref. {i.ctx.property.reference}</div>}
        <Qr i={i} size={104 * u} light />
      </div>
    </Page>
  );
}

function SocialSplit({ i, w, h, photo }: { i: DesignInput; w: number; h: number; photo?: string }) {
  const u = Math.sqrt(w * h) / 1080;
  const side = w >= h;
  const pw = side ? w * 0.56 : w;
  const ph = side ? h : h * (h > w * 1.5 ? 0.56 : 0.54);
  const pad = 54 * u;
  return (
    <Page w={w} h={h} bg={i.brand.backgroundColor} i={i}>
      <Photo src={photo} style={{ left: 0, top: 0, width: pw, height: ph }} />
      <Stamp i={i} w={w} />
      <div
        style={{
          position: 'absolute',
          left: side ? pw : 0,
          top: side ? 0 : ph,
          width: side ? w - pw : w,
          height: side ? h : h - ph,
          padding: pad,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: 14 * u,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <BrandMark height={24 * u} accent={i.brand.accentColor} dark={i.brand.primaryColor} logoUrl={i.logoUrl} />
          {i.options.showReference && <div style={kicker(i, 15 * u, i.brand.primaryColor)}>Ref. {i.ctx.property.reference}</div>}
        </div>
        <div style={{ height: 1, background: i.brand.accentColor, margin: `${6 * u}px 0` }} />
        <div style={headlineKicker(i, 19 * u)}>{shownHeadline(i)}</div>
        <PropertyTitle text={shownTitle(i)} style={heading(i)} size={(side ? 44 : 56) * u} height={(side ? 136 : 174) * u} />
        <div style={{ fontSize: 20 * u, opacity: 0.7 }}>{placeOf(i)}</div>
        {i.options.showFeatures && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: `${8 * u}px ${22 * u}px`, fontSize: 19 * u }}>
            {facts(i, false).map((f) => (
              <span key={f.label}>
                <strong style={{ fontWeight: 700 }}>{f.value}</strong> {f.label}
              </span>
            ))}
          </div>
        )}
        <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 * u }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 * u }}>
            {showPrice(i) && <div style={{ ...heading(i), fontSize: 48 * u, color: i.brand.primaryColor }}>{priceText(i)}</div>}
            <Energy i={i} size={15 * u} />
            {i.options.showAgent && i.ctx.agent && <div style={{ fontSize: 16 * u, opacity: 0.75 }}>{[i.ctx.agent.name, i.ctx.agent.phone || i.brand.phone].filter(Boolean).join(' · ')}</div>}
          </div>
          <Qr i={i} size={96 * u} />
        </div>
      </div>
    </Page>
  );
}

function SocialCover({ i, w, h, photo }: { i: DesignInput; w: number; h: number; photo?: string }) {
  if (i.layout === 'framed') return <SocialFramed i={i} w={w} h={h} photo={photo} />;
  if (i.layout === 'split') return <SocialSplit i={i} w={w} h={h} photo={photo} />;
  return <SocialClassic i={i} w={w} h={h} photo={photo} />;
}

function CarouselPhoto({ i, w, h, photo, n, total }: { i: DesignInput; w: number; h: number; photo: string; n: number; total: number }) {
  const u = Math.sqrt(w * h) / 1080;
  return (
    <Page w={w} h={h} bg={i.brand.primaryColor} i={i}>
      <Photo src={photo} style={{ inset: 0, width: w, height: h }} />
      <div style={{ position: 'absolute', left: 0, bottom: 0, width: w, height: 200 * u, background: 'linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.6))' }} />
      <div style={{ position: 'absolute', left: 48 * u, right: 48 * u, bottom: 40 * u, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <BrandMark height={22 * u} accent={i.brand.accentColor} dark="#ffffff" logoUrl={i.logoUrl} />
        <div style={kicker(i, 16 * u, '#fff')}>{`${i.options.showReference ? `${i.ctx.property.reference}  ·  ` : ''}${n}/${total}`}</div>
      </div>
    </Page>
  );
}

function CarouselDetails({ i, w, h }: { i: DesignInput; w: number; h: number }) {
  const u = Math.sqrt(w * h) / 1080;
  const pad = 70 * u;
  const features = (i.locale === 'es' ? i.ctx.property.features.es : i.ctx.property.features.en).slice(0, 8);
  return (
    <Page w={w} h={h} bg={i.brand.backgroundColor} i={i}>
      <div style={{ position: 'absolute', inset: 0, padding: pad, display: 'flex', flexDirection: 'column', gap: 20 * u }}>
        <BrandMark height={28 * u} accent={i.brand.accentColor} dark={i.brand.primaryColor} logoUrl={i.logoUrl} />
        <div style={{ height: 1, background: i.brand.accentColor }} />
        <div style={headlineKicker(i, 19 * u)}>{shownHeadline(i)}</div>
        <PropertyTitle text={shownTitle(i)} style={heading(i)} size={58 * u} height={122 * u} />
        <div style={{ fontSize: 22 * u, opacity: 0.7 }}>{placeOf(i)}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 14 * u, marginTop: 10 * u }}>
          {facts(i).map((f) => (
            <div key={f.label} style={{ borderLeft: `2px solid ${i.brand.accentColor}`, paddingLeft: 16 * u }}>
              <div style={{ ...heading(i), fontSize: 40 * u }}>{f.value}</div>
              <div style={{ fontSize: 17 * u, opacity: 0.7 }}>{f.label}</div>
            </div>
          ))}
        </div>
        {i.options.showFeatures && features.length > 0 && <div style={{ fontSize: 19 * u, lineHeight: 1.5, opacity: 0.85, ...clamp(3) }}>{features.join('  ·  ')}</div>}
        <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 20 * u }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 * u }}>
            {showPrice(i) && <div style={{ ...heading(i), fontSize: 54 * u }}>{priceText(i)}</div>}
            {i.options.showAgent && i.ctx.agent && (
              <div style={{ fontSize: 19 * u, lineHeight: 1.5 }}>
                <strong>{i.ctx.agent.name}</strong>
                <br />
                {[i.ctx.agent.phone || i.brand.phone, i.ctx.agent.email || i.brand.email].filter(Boolean).join('  ·  ')}
              </div>
            )}
          </div>
          <Qr i={i} size={130 * u} />
        </div>
      </div>
    </Page>
  );
}

// ---------- print pages (A4 and slides) ----------

function Footer({ i, w, dark = false }: { i: DesignInput; w: number; dark?: boolean }) {
  const parts = [i.url ? i.url.replace(/^https?:\/\//, '') : '', i.brand.phone, i.brand.email].filter(Boolean);
  return (
    <div style={{ position: 'absolute', left: 0, bottom: 0, width: w, padding: '14px 44px', boxSizing: 'border-box', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10.5, letterSpacing: '0.06em', color: dark ? '#fff' : i.brand.primaryColor, opacity: 0.75 }}>
      <span>{i.agencyName}</span>
      <span>{parts.join('   ·   ')}</span>
    </div>
  );
}

function FactBoxes({ i, size = 1 }: { i: DesignInput; size?: number }) {
  const list = facts(i);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(list.length, 1)}, 1fr)`, borderTop: `1px solid ${i.brand.accentColor}`, borderBottom: `1px solid ${i.brand.accentColor}` }}>
      {list.map((f, n) => (
        <div key={f.label} style={{ padding: `${12 * size}px ${10 * size}px`, textAlign: 'center', borderLeft: n ? `1px solid ${i.brand.accentColor}55` : undefined }}>
          <div style={{ ...heading(i), fontSize: 24 * size }}>{f.value}</div>
          <div style={{ fontSize: 10 * size, letterSpacing: '0.1em', textTransform: 'uppercase', opacity: 0.65, marginTop: 2 }}>{f.label}</div>
        </div>
      ))}
    </div>
  );
}

function Contact({ i, light = false }: { i: DesignInput; light?: boolean }) {
  const a = i.options.showAgent ? i.ctx.agent : null;
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 24 }}>
      <div style={{ fontSize: 13, lineHeight: 1.6, color: light ? '#fff' : i.brand.primaryColor }}>
        <div style={kicker(i, 10)}>{t(i, 'Contact', 'Contacto')}</div>
        {a && <div style={{ ...heading(i), fontSize: 22, marginTop: 4 }}>{a.name}</div>}
        <div>{[a?.phone || i.brand.phone, a?.email || i.brand.email].filter(Boolean).join('   ·   ')}</div>
        {i.url && <div style={{ opacity: 0.75 }}>{i.url.replace(/^https?:\/\//, '')}</div>}
      </div>
      <Qr i={i} size={92} light={light} />
    </div>
  );
}

const A4 = { w: 794, h: 1123 };

function BrochureCover({ i }: { i: DesignInput }) {
  const { w, h } = A4;
  return (
    <Page w={w} h={h} bg={i.brand.backgroundColor} i={i}>
      <div style={{ position: 'absolute', left: 44, right: 44, top: 34, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <BrandMark height={22} accent={i.brand.accentColor} dark={i.brand.primaryColor} logoUrl={i.logoUrl} />
        <div style={{ fontSize: 11, letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.7 }}>{i.options.showReference ? `Ref. ${i.ctx.property.reference}` : pick(i, { en: i.brand.taglineEn, es: i.brand.taglineEs })}</div>
      </div>
      <Photo src={i.photos[0]} style={{ left: 0, top: 84, width: w, height: 540 }} />
      <Stamp i={i} w={w} />
      <div style={{ position: 'absolute', left: 44, top: 584, background: i.brand.primaryColor, padding: '10px 18px', ...headlineKicker(i, 12) }}>{shownHeadline(i)}</div>
      <div style={{ position: 'absolute', left: 44, right: 44, top: 652, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <PropertyTitle text={shownTitle(i)} style={heading(i)} size={38} height={80} />
            <div style={{ fontSize: 14, opacity: 0.7, marginTop: 6 }}>{placeOf(i)}</div>
          </div>
          {showPrice(i) && <div style={{ ...heading(i), fontSize: 34, color: i.brand.primaryColor, whiteSpace: 'nowrap', borderBottom: `2px solid ${i.brand.accentColor}` }}>{priceText(i)}</div>}
        </div>
        <div style={{ marginTop: 12 }}>
          <FactBoxes i={i} />
        </div>
      </div>
      <div style={{ position: 'absolute', left: 44, right: 44, top: 878, height: 190, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        {[i.photos[1], i.photos[2]].map((src, n) => (
          <div key={n} style={{ position: 'relative', overflow: 'hidden' }}>
            <Photo src={src} style={{ inset: 0, width: '100%', height: '100%' }} />
          </div>
        ))}
      </div>
      <Footer i={i} w={w} />
    </Page>
  );
}

function BrochureDetails({ i }: { i: DesignInput }) {
  const { w, h } = A4;
  const features = i.locale === 'es' ? i.ctx.property.features.es : i.ctx.property.features.en;
  const grid = i.photos.slice(3, 7);
  return (
    <Page w={w} h={h} bg={i.brand.backgroundColor} i={i}>
      <div style={{ position: 'absolute', left: 44, right: 44, top: 40, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={kicker(i, 11)}>{t(i, 'About the property', 'Sobre la propiedad')}</div>
        <PropertyTitle text={shownTitle(i)} style={heading(i)} size={28} height={60} />
        <div style={{ fontSize: 12.5, lineHeight: 1.65, whiteSpace: 'pre-line', ...clamp(14) }}>{plainText(pick(i, i.ctx.property.description))}</div>
        {i.options.showFeatures && features.length > 0 && (
          <>
            <div style={{ ...kicker(i, 11), marginTop: 8 }}>{t(i, 'Features', 'Características')}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 28px', fontSize: 12.5 }}>
              {features.slice(0, 14).map((f) => (
                <div key={f} style={{ display: 'flex', gap: 8 }}>
                  <span style={{ color: i.brand.accentColor }}>◆</span>
                  {f}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {grid.length > 0 && (
        <div style={{ position: 'absolute', left: 44, right: 44, top: 600, height: 300, display: 'grid', gridTemplateColumns: `repeat(${Math.min(grid.length, 2)}, 1fr)`, gridAutoRows: '1fr', gap: 10 }}>
          {grid.map((src) => (
            <div key={src} style={{ position: 'relative', overflow: 'hidden' }}>
              <Photo src={src} style={{ inset: 0, width: '100%', height: '100%' }} />
            </div>
          ))}
        </div>
      )}
      <div style={{ position: 'absolute', left: 0, bottom: 0, width: w, height: 190, background: i.brand.primaryColor, padding: '26px 44px 44px', boxSizing: 'border-box' }}>
        <Contact i={i} light />
      </div>
      <Footer i={i} w={w} dark />
    </Page>
  );
}

function Gallery({ i, photos, w, h }: { i: DesignInput; photos: string[]; w: number; h: number }) {
  // Fill the page whatever the number of photos: one large, two stacked (or side by side when landscape), then a grid.
  const n = photos.length;
  const cols = w > h ? (n <= 1 ? 1 : n <= 4 ? 2 : 3) : n <= 2 ? 1 : 2;
  const rows = Math.max(1, Math.ceil(n / cols));
  return (
    <Page w={w} h={h} bg={i.brand.backgroundColor} i={i}>
      <div style={{ position: 'absolute', left: 44, right: 44, top: 40, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={kicker(i, 11)}>{t(i, 'Gallery', 'Galería')}</div>
        <BrandMark height={16} accent={i.brand.accentColor} dark={i.brand.primaryColor} logoUrl={i.logoUrl} />
      </div>
      <div style={{ position: 'absolute', left: 44, right: 44, top: 76, bottom: 56, display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)`, gap: 10 }}>
        {photos.map((src) => (
          <div key={src} style={{ position: 'relative', overflow: 'hidden' }}>
            <Photo src={src} style={{ inset: 0, width: '100%', height: '100%' }} />
          </div>
        ))}
      </div>
      <Footer i={i} w={w} />
    </Page>
  );
}

const SLIDE = { w: 1123, h: 794 };

function SlideCover({ i }: { i: DesignInput }) {
  const { w, h } = SLIDE;
  return (
    <Page w={w} h={h} bg={i.brand.primaryColor} i={i}>
      <Photo src={i.photos[0]} style={{ inset: 0, width: w, height: h }} />
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg,rgba(0,0,0,.72) 0%,rgba(0,0,0,.35) 45%,rgba(0,0,0,0) 70%)' }} />
      <Stamp i={i} w={w} />
      <div style={{ position: 'absolute', left: 64, top: 56 }}>
        <BrandMark height={26} accent={i.brand.accentColor} dark="#ffffff" logoUrl={i.logoUrl} />
      </div>
      <div style={{ position: 'absolute', left: 64, bottom: 72, width: 560, color: '#fff', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={headlineKicker(i, 13)}>{shownHeadline(i)}</div>
        <PropertyTitle text={shownTitle(i)} style={heading(i)} size={52} height={160} />
        <div style={{ fontSize: 16, opacity: 0.85 }}>{placeOf(i)}</div>
        {showPrice(i) && <div style={{ ...heading(i), fontSize: 40, color: i.brand.accentColor }}>{priceText(i)}</div>}
      </div>
      {i.options.showReference && <div style={{ position: 'absolute', right: 56, top: 60, ...kicker(i, 12, '#fff') }}>Ref. {i.ctx.property.reference}</div>}
    </Page>
  );
}

function SlideDetails({ i }: { i: DesignInput }) {
  const { w, h } = SLIDE;
  const features = i.locale === 'es' ? i.ctx.property.features.es : i.ctx.property.features.en;
  return (
    <Page w={w} h={h} bg={i.brand.backgroundColor} i={i}>
      <div style={{ position: 'absolute', left: 64, top: 56, width: 400, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={kicker(i, 12)}>{t(i, 'Key facts', 'Datos clave')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
          {facts(i).map((f) => (
            <div key={f.label} style={{ borderLeft: `2px solid ${i.brand.accentColor}`, paddingLeft: 14 }}>
              <div style={{ ...heading(i), fontSize: 32 }}>{f.value}</div>
              <div style={{ fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', opacity: 0.65 }}>{f.label}</div>
            </div>
          ))}
        </div>
        {showPrice(i) && (
          <div style={{ marginTop: 18 }}>
            <div style={kicker(i, 11)}>{t(i, 'Price', 'Precio')}</div>
            <div style={{ ...heading(i), fontSize: 42 }}>{priceText(i)}</div>
          </div>
        )}
        <div style={{ marginTop: 18 }}>
          <Photo src={i.photos[1]} style={{ position: 'relative', width: 400, height: 220 }} />
        </div>
      </div>
      <div style={{ position: 'absolute', left: 520, right: 64, top: 56, bottom: 70, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={kicker(i, 12)}>{t(i, 'About the property', 'Sobre la propiedad')}</div>
        <PropertyTitle text={shownTitle(i)} style={heading(i)} size={30} height={64} />
        <div style={{ fontSize: 14, lineHeight: 1.65, whiteSpace: 'pre-line', ...clamp(13) }}>{plainText(pick(i, i.ctx.property.description))}</div>
        {i.options.showFeatures && features.length > 0 && <div style={{ fontSize: 13, lineHeight: 1.6, opacity: 0.8, ...clamp(4) }}>{features.join('  ·  ')}</div>}
      </div>
      <Footer i={i} w={w} />
    </Page>
  );
}

function SlidePhoto({ i, photo, n, total }: { i: DesignInput; photo: string; n: number; total: number }) {
  const { w, h } = SLIDE;
  return (
    <Page w={w} h={h} bg={i.brand.primaryColor} i={i}>
      <Photo src={photo} style={{ inset: 0, width: w, height: h }} />
      <div style={{ position: 'absolute', left: 0, bottom: 0, width: w, height: 120, background: 'linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.55))' }} />
      <div style={{ position: 'absolute', left: 56, right: 56, bottom: 34, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <BrandMark height={18} accent={i.brand.accentColor} dark="#ffffff" logoUrl={i.logoUrl} />
        <div style={kicker(i, 12, '#fff')}>{`${i.ctx.property.reference}  ·  ${n}/${total}`}</div>
      </div>
    </Page>
  );
}

function SlideContact({ i }: { i: DesignInput }) {
  const { w, h } = SLIDE;
  return (
    <Page w={w} h={h} bg={i.brand.primaryColor} i={i}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 26, color: '#fff' }}>
        <BrandMark height={40} accent={i.brand.accentColor} dark="#ffffff" logoUrl={i.logoUrl} />
        <div style={{ width: 80, height: 1, background: i.brand.accentColor }} />
        <div style={{ width: 640 }}>
          <Contact i={i} light />
        </div>
      </div>
    </Page>
  );
}

function ValuationCover({ i }: { i: DesignInput }) {
  const { w, h } = A4;
  const today = new Intl.DateTimeFormat(i.locale === 'es' ? 'es-ES' : 'en-GB', { dateStyle: 'long' }).format(new Date());
  return (
    <Page w={w} h={h} bg={i.brand.primaryColor} i={i}>
      <Photo src={i.photos[0]} style={{ left: 0, top: 0, width: w, height: 620 }} />
      <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: 620, background: 'linear-gradient(rgba(0,0,0,.45),rgba(0,0,0,0) 40%)' }} />
      <div style={{ position: 'absolute', left: 52, top: 46 }}>
        <BrandMark height={24} accent={i.brand.accentColor} dark="#ffffff" logoUrl={i.logoUrl} />
      </div>
      <div style={{ position: 'absolute', left: 52, right: 52, top: 668, color: '#fff', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={kicker(i, 13)}>{t(i, 'Owner valuation pack', 'Dossier de valoración')}</div>
        <PropertyTitle text={shownTitle(i)} style={heading(i)} size={46} height={98} />
        <div style={{ fontSize: 15, opacity: 0.8 }}>{placeOf(i)}</div>
        <div style={{ height: 1, background: i.brand.accentColor, width: 120, margin: '12px 0' }} />
        <div style={{ fontSize: 14, lineHeight: 1.7, opacity: 0.85 }}>
          {t(i, 'Prepared on', 'Preparado el')} {today}
          {i.ctx.agent && (
            <>
              <br />
              {t(i, 'by', 'por')} {i.ctx.agent.name}, {i.agencyName}
            </>
          )}
        </div>
      </div>
    </Page>
  );
}

function ValuationReport({ i }: { i: DesignInput }) {
  const { w, h } = A4;
  const c = i.comparables;
  const rows = c?.comparables ?? [];
  const suggested = c?.suggestedPrice ?? null;
  const range = suggested ? [Math.round((suggested * 0.95) / 1000) * 1000, Math.round((suggested * 1.05) / 1000) * 1000] : null;
  const cell: CSSProperties = { padding: '7px 8px', borderBottom: `1px solid ${i.brand.accentColor}44`, textAlign: 'left' };
  const plan = [
    t(i, 'Professional listing on our website, in English and Spanish', 'Anuncio profesional en nuestra web, en español e inglés'),
    t(i, 'Posts and stories on Instagram and Facebook', 'Publicaciones e historias en Instagram y Facebook'),
    t(i, 'A printed brochure for every viewing', 'Folleto impreso para cada visita'),
    t(i, 'Matching with the buyers already registered with us', 'Cruce con los compradores ya registrados con nosotros'),
  ];
  return (
    <Page w={w} h={h} bg={i.brand.backgroundColor} i={i}>
      <div style={{ position: 'absolute', left: 48, right: 48, top: 40, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={kicker(i, 11)}>{t(i, 'Your property', 'Su propiedad')}</div>
          <BrandMark height={16} accent={i.brand.accentColor} dark={i.brand.primaryColor} logoUrl={i.logoUrl} />
        </div>
        <FactBoxes i={i} size={0.9} />
        <div style={{ ...kicker(i, 11), marginTop: 10 }}>{t(i, 'Comparable properties', 'Propiedades comparables')}</div>
        {rows.length ? (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
            <thead>
              <tr style={{ textTransform: 'uppercase', letterSpacing: '0.08em', fontSize: 9.5, opacity: 0.7 }}>
                <th style={cell}>Ref.</th>
                <th style={cell}>{t(i, 'Town', 'Municipio')}</th>
                <th style={cell}>{t(i, 'Beds', 'Dorm.')}</th>
                <th style={cell}>m²</th>
                <th style={{ ...cell, textAlign: 'right' }}>{t(i, 'Price', 'Precio')}</th>
                <th style={{ ...cell, textAlign: 'right' }}>€/m²</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={cell}>{r.reference}</td>
                  <td style={cell}>{pick(i, r.town)}</td>
                  <td style={cell}>{r.bedrooms ?? '—'}</td>
                  <td style={cell}>{r.builtArea ? num(i, r.builtArea) : '—'}</td>
                  <td style={{ ...cell, textAlign: 'right' }}>{r.price !== null ? `${num(i, r.price)} €` : '—'}</td>
                  <td style={{ ...cell, textAlign: 'right' }}>{r.pricePerM2 ? num(i, r.pricePerM2) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div style={{ fontSize: 12.5, opacity: 0.7 }}>{t(i, 'No similar properties in the CRM yet.', 'Aún no hay propiedades parecidas en el CRM.')}</div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 16, marginTop: 10 }}>
          <div style={{ border: `1px solid ${i.brand.accentColor}`, padding: 18 }}>
            <div style={kicker(i, 10)}>{t(i, 'Average price per m²', 'Precio medio por m²')}</div>
            <div style={{ ...heading(i), fontSize: 30, marginTop: 6 }}>{c?.averagePricePerM2 ? `${num(i, c.averagePricePerM2)} €` : '—'}</div>
          </div>
          <div style={{ background: i.brand.primaryColor, color: '#fff', padding: 18 }}>
            <div style={kicker(i, 10)}>{t(i, 'Suggested asking price', 'Precio de salida orientativo')}</div>
            <div style={{ ...heading(i), fontSize: 30, marginTop: 6, color: i.brand.accentColor }}>{range ? `${num(i, range[0]!)} – ${num(i, range[1]!)} €` : '—'}</div>
          </div>
        </div>
        <div style={{ fontSize: 10.5, opacity: 0.65, lineHeight: 1.5 }}>
          {t(
            i,
            'A guide from similar properties in our records, not an official appraisal. We will agree the final price with you.',
            'Orientación a partir de propiedades parecidas de nuestros registros; no es una tasación oficial. El precio final lo acordamos con usted.',
          )}
        </div>
        <div style={{ ...kicker(i, 11), marginTop: 12 }}>{t(i, 'How we will market it', 'Cómo la vamos a comercializar')}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5 }}>
          {plan.map((p) => (
            <div key={p} style={{ display: 'flex', gap: 8 }}>
              <span style={{ color: i.brand.accentColor }}>◆</span>
              {p}
            </div>
          ))}
        </div>
      </div>
      <div style={{ position: 'absolute', left: 0, bottom: 0, width: w, height: 170, background: i.brand.primaryColor, padding: '24px 48px 40px', boxSizing: 'border-box' }}>
        <Contact i={i} light />
      </div>
      <Footer i={i} w={w} dark />
    </Page>
  );
}

const chunk = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, n) => list.slice(n * size, n * size + size));

/** The pages (or slides) one format makes. */
export function designPages(format: MarketingFormat, i: DesignInput): DesignPage[] {
  const f = MARKETING_FORMATS[format];
  const w = f.width;
  const h = f.height;
  const page = (node: ReactNode, pw = w, ph = h): DesignPage => ({ width: pw, height: ph, node });
  if (format === 'ig_carousel') {
    const photos = i.photos.slice(0, MAX_SLIDE_PHOTOS);
    const total = Math.max(photos.length, 1) + 1;
    return [
      page(<SocialCover i={i} w={w} h={h} photo={photos[0]} />),
      ...photos.slice(1).map((src, n) => page(<CarouselPhoto i={i} w={w} h={h} photo={src} n={n + 2} total={total} />)),
      page(<CarouselDetails i={i} w={w} h={h} />),
    ];
  }
  if (f.kind === 'social') return [page(<SocialCover i={i} w={w} h={h} photo={i.photos[0]} />)];
  if (format === 'brochure') {
    const extra = i.photos.slice(7, 13);
    return [page(<BrochureCover i={i} />), page(<BrochureDetails i={i} />), ...(extra.length ? [page(<Gallery i={i} photos={extra} w={w} h={h} />)] : [])];
  }
  if (format === 'presentation') {
    const photos = i.photos.slice(2, 8);
    return [
      page(<SlideCover i={i} />),
      page(<SlideDetails i={i} />),
      ...(photos.length > 3 ? chunk(photos, 6).map((list) => page(<Gallery i={i} photos={list} w={w} h={h} />)) : photos.map((src, n) => page(<SlidePhoto i={i} photo={src} n={n + 1} total={photos.length} />))),
      page(<SlideContact i={i} />),
    ];
  }
  return [page(<ValuationCover i={i} />), page(<ValuationReport i={i} />)];
}

/** The words a caption pattern can use, filled from this property. */
export function captionValues(i: DesignInput) {
  const p = i.ctx.property;
  return {
    headline: headlineOf(i),
    title: titleOf(i),
    price: showPrice(i) ? priceText(i) : '',
    town: pick(i, p.town),
    bedrooms: p.bedrooms ? String(p.bedrooms) : '',
    bathrooms: p.bathrooms ? String(p.bathrooms) : '',
    area: p.builtArea ? `${num(i, p.builtArea)} m²` : '',
    rooms: [
      p.bedrooms ? `${p.bedrooms} ${t(i, p.bedrooms === 1 ? 'bedroom' : 'bedrooms', p.bedrooms === 1 ? 'dormitorio' : 'dormitorios')}` : '',
      p.bathrooms ? `${p.bathrooms} ${t(i, p.bathrooms === 1 ? 'bathroom' : 'bathrooms', p.bathrooms === 1 ? 'baño' : 'baños')}` : '',
      p.builtArea ? `${num(i, p.builtArea)} m²` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    energy: energyOf(i),
    reference: p.reference,
    url: i.url ?? '',
    agent: i.ctx.agent?.name ?? '',
    agentPhone: i.ctx.agent?.phone || i.brand.phone,
    agency: i.agencyName.replace(/[^\p{L}\p{N}]+/gu, ''),
  };
}
