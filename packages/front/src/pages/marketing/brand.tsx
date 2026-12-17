import type { BrandFont } from '@realvilla/shared';
import cg500 from '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff2?url';
import cg600 from '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2?url';
import cg500i from '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-italic.woff2?url';
import mr400 from '@fontsource/manrope/files/manrope-latin-400-normal.woff2?url';
import mr500 from '@fontsource/manrope/files/manrope-latin-500-normal.woff2?url';
import mr600 from '@fontsource/manrope/files/manrope-latin-600-normal.woff2?url';
import mr700 from '@fontsource/manrope/files/manrope-latin-700-normal.woff2?url';
import aSvg from '../../../public/letters/a.svg?raw';
import eSvg from '../../../public/letters/e.svg?raw';
import iSvg from '../../../public/letters/i.svg?raw';
import lSvg from '../../../public/letters/l.svg?raw';
import rSvg from '../../../public/letters/r.svg?raw';
import vSvg from '../../../public/letters/v.svg?raw';

// ---------- the REALVILLA lettering ----------

const parse = (svg: string) => {
  const vb = /viewBox="([^"]+)"/.exec(svg)?.[1] ?? '0 0 600 625';
  const d = /<path[^>]*\sd="([^"]+)"/.exec(svg)?.[1] ?? '';
  const [, , w, h] = vb.split(/\s+/).map(Number);
  return { vb, d, ratio: w! / h! };
};
const GLYPHS = { a: parse(aSvg), e: parse(eSvg), i: parse(iSvg), l: parse(lSvg), r: parse(rSvg), v: parse(vSvg) };
/** As on the website: REAL in the accent colour, VILLA in the dark one. */
const WORD: { g: keyof typeof GLYPHS; first: boolean }[] = [
  { g: 'r', first: true },
  { g: 'e', first: true },
  { g: 'a', first: true },
  { g: 'l', first: true },
  { g: 'v', first: false },
  { g: 'i', first: false },
  { g: 'l', first: false },
  { g: 'l', first: false },
  { g: 'a', first: false },
];

/** The REALVILLA wordmark drawn inline, so exported pictures keep it sharp and in the brand colours. */
export function BrandMark({ height, accent, dark, logoUrl }: { height: number; accent: string; dark: string; logoUrl?: string | null }) {
  if (logoUrl) return <img src={logoUrl} alt="" style={{ height, width: 'auto', display: 'block' }} />;
  const gap = height * 0.06;
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap, height }} aria-label="REALVILLA">
      {WORD.map((l, i) => {
        const g = GLYPHS[l.g];
        return (
          <svg key={i} viewBox={g.vb} width={height * g.ratio} height={height} style={{ display: 'block' }}>
            <path d={g.d} fill={l.first ? accent : dark} />
          </svg>
        );
      })}
    </div>
  );
}

// ---------- fonts ----------

const FACES: { family: string; weight: number; style: 'normal' | 'italic'; url: string }[] = [
  { family: 'Cormorant Garamond', weight: 500, style: 'normal', url: cg500 },
  { family: 'Cormorant Garamond', weight: 600, style: 'normal', url: cg600 },
  { family: 'Cormorant Garamond', weight: 500, style: 'italic', url: cg500i },
  { family: 'Manrope', weight: 400, style: 'normal', url: mr400 },
  { family: 'Manrope', weight: 500, style: 'normal', url: mr500 },
  { family: 'Manrope', weight: 600, style: 'normal', url: mr600 },
  { family: 'Manrope', weight: 700, style: 'normal', url: mr700 },
];
const face = (f: (typeof FACES)[number], src: string) =>
  `@font-face{font-family:'${f.family}';font-style:${f.style};font-weight:${f.weight};font-display:block;src:url(${src}) format('woff2');}`;

let installed = false;
/** Loads the brand fonts from this site, so the studio does not depend on another site's fonts. */
export function installBrandFonts() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const style = document.createElement('style');
  style.dataset.brandFonts = '';
  style.textContent = FACES.map((f) => face(f, f.url)).join('\n');
  document.head.appendChild(style);
}

export async function brandFontsReady() {
  installBrandFonts();
  await Promise.all(FACES.map((f) => document.fonts.load(`${f.style} ${f.weight} 32px "${f.family}"`).catch(() => null)));
}

let embedCss: Promise<string> | null = null;
/** The same fonts as data, for the exported pictures and PDFs. */
export function fontEmbedCss(): Promise<string> {
  embedCss ??= Promise.all(
    FACES.map(async (f) => {
      const blob = await (await fetch(f.url)).blob();
      const data = await new Promise<string>((ok, fail) => {
        const r = new FileReader();
        r.onload = () => ok(r.result as string);
        r.onerror = () => fail(r.error);
        r.readAsDataURL(blob);
      });
      return face(f, data);
    }),
  ).then((rules) => rules.join('\n'));
  return embedCss;
}

export const fontStack = (font: BrandFont) =>
  font === 'Cormorant Garamond' ? "'Cormorant Garamond', Georgia, serif" : font === 'Georgia' ? 'Georgia, serif' : font === 'Manrope' ? "Manrope, Helvetica, Arial, sans-serif" : 'Helvetica, Arial, sans-serif';
