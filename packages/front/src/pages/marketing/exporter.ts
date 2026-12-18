import { fitPropertyTitle } from './PropertyTitle';
import { toJpeg, toSvg } from 'html-to-image';
import type { MarketingFormat } from '@realvilla/shared';
import { MARKETING_FORMATS } from '@realvilla/shared';
import { brandFontsReady, fontEmbedCss } from './brand';

export interface ExportedFile {
  name: string;
  blob: Blob;
  mime: string;
}

/** Reads a picture into a data address, trying again if the first attempt fails. */
async function asDataUrl(src: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(src, { credentials: 'same-origin', cache: 'force-cache' });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      return await new Promise<string>((ok, fail) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = () => fail(r.error);
        r.readAsDataURL(blob);
      });
    } catch {
      await new Promise((ok) => setTimeout(ok, 400 * (attempt + 1)));
    }
  }
  return null;
}

/**
 * Puts every picture on the page in as data before it is drawn. The drawing library fetches pictures itself, and in
 * Safari a picture fetched during the drawing is often left out of the result, which is how brochure photos went
 * missing from the PDF. Returns how to put the original addresses back, and how many pictures could not be read.
 */
async function inlineImages(node: HTMLElement) {
  const imgs = Array.from(node.querySelectorAll('img'));
  const undo: (() => void)[] = [];
  let failed = 0;
  await Promise.all(
    imgs.map(async (img) => {
      const src = img.currentSrc || img.src;
      if (!src || src.startsWith('data:')) return;
      const data = await asDataUrl(src);
      if (!data) {
        failed++;
        return;
      }
      const original = img.getAttribute('src');
      img.src = data;
      await img.decode().catch(() => null);
      undo.push(() => original !== null && img.setAttribute('src', original));
    }),
  );
  return { restore: () => undo.forEach((u) => u()), failed };
}

/**
 * Safari reports the drawn page as loaded before the photos inside it are decoded, so the first drawing of it comes out
 * without them. Drawing the same loaded page again, after a pause, lets the photos in.
 */
const isSafari = () => typeof navigator !== 'undefined' && /^((?!chrome|chromium|android|crios|fxios).)*safari/i.test(navigator.userAgent);

/** A page whose photos could not be read, so the file would come out without them. */
export class MissingPhotosError extends Error {
  constructor(public count: number) {
    super(`${count} photo(s) could not be loaded`);
  }
}

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Safari's way: make the page into one picture, keep that picture, and draw it onto the sheet several times with
 * pauses, so the photos inside it have been decoded by the last drawing.
 */
async function safariJpeg(node: HTMLElement, options: { width: number; height: number; pixelRatio: number; quality: number; backgroundColor: string } & Record<string, unknown>) {
  const svg = await toSvg(node, options);
  const picture = new Image();
  picture.decoding = 'sync';
  // Safari loads the photos inside the picture only while it is on the page, so it sits out of sight while drawn.
  Object.assign(picture.style, { position: 'fixed', left: '-100000px', top: '0', width: `${options.width}px`, height: `${options.height}px`, opacity: '0', pointerEvents: 'none' });
  document.body.appendChild(picture);
  try {
    return await drawKept(picture, svg, options);
  } finally {
    picture.remove();
  }
}

async function drawKept(picture: HTMLImageElement, svg: string, options: { width: number; height: number; pixelRatio: number; quality: number; backgroundColor: string }) {
  await new Promise<void>((ok, fail) => {
    picture.onload = () => ok();
    picture.onerror = () => fail(new Error('page picture could not be loaded'));
    picture.src = svg;
  });
  await picture.decode().catch(() => null);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(options.width * options.pixelRatio);
  canvas.height = Math.round(options.height * options.pixelRatio);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no drawing surface');
  for (const wait of [0, 250, 500, 800]) {
    await pause(wait);
    ctx.fillStyle = options.backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  }
  return canvas.toDataURL('image/jpeg', options.quality);
}

/** Draws one page at its own size (or twice that, for print) as a JPEG. */
async function pageToJpeg(node: HTMLElement, width: number, height: number, pixelRatio: number) {
  const { restore, failed } = await inlineImages(node);
  try {
    if (failed) throw new MissingPhotosError(failed);
    const options = {
      width,
      height,
      pixelRatio,
      quality: 0.92,
      backgroundColor: '#ffffff',
      fontEmbedCSS: await fontEmbedCss(),
      // The page may sit inside a scaled preview; draw it at its own size.
      style: { transform: 'none', margin: '0' },
    };
    if (isSafari()) return await safariJpeg(node, options);
    return await toJpeg(node, options);
  } finally {
    restore();
  }
}

const dataUrlToBlob = async (url: string) => (await fetch(url)).blob();

/**
 * Turns the drawn pages into files: one JPEG per social picture or carousel slide, or one PDF for print formats.
 * Pages must already be in the document.
 */
export async function exportPages(format: MarketingFormat, nodes: HTMLElement[], baseName: string): Promise<ExportedFile[]> {
  await brandFontsReady();
  for (const page of nodes) page.querySelectorAll<HTMLElement>('[data-title-size]').forEach(fitPropertyTitle);
  const f = MARKETING_FORMATS[format];
  if (f.output !== 'pdf') {
    const out: ExportedFile[] = [];
    for (const [n, node] of nodes.entries()) {
      const url = await pageToJpeg(node, f.width, f.height, 1);
      out.push({ name: nodes.length > 1 ? `${baseName}-${n + 1}.jpg` : `${baseName}.jpg`, blob: await dataUrlToBlob(url), mime: 'image/jpeg' });
    }
    return out;
  }
  const { jsPDF } = await import('jspdf');
  const landscape = f.width > f.height;
  const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4', compress: true });
  const [pw, ph] = landscape ? [297, 210] : [210, 297];
  for (const [n, node] of nodes.entries()) {
    const url = await pageToJpeg(node, f.width, f.height, 2);
    if (n > 0) pdf.addPage('a4', landscape ? 'landscape' : 'portrait');
    pdf.addImage(url, 'JPEG', 0, 0, pw, ph, undefined, 'FAST');
  }
  return [{ name: `${baseName}.pdf`, blob: pdf.output('blob'), mime: 'application/pdf' }];
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Several files are handed over as one zip, with the caption beside them. */
export async function downloadFiles(files: ExportedFile[], zipName: string, caption?: string) {
  if (files.length === 1 && !caption) return downloadBlob(files[0]!.blob, files[0]!.name);
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.blob);
  if (caption) zip.file('caption.txt', caption);
  downloadBlob(await zip.generateAsync({ type: 'blob' }), `${zipName}.zip`);
}
