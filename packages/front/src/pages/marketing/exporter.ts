import { toJpeg } from 'html-to-image';
import type { MarketingFormat } from '@realvilla/shared';
import { MARKETING_FORMATS } from '@realvilla/shared';
import { brandFontsReady, fontEmbedCss } from './brand';

export interface ExportedFile {
  name: string;
  blob: Blob;
  mime: string;
}

const waitForImages = async (node: HTMLElement) => {
  const imgs = Array.from(node.querySelectorAll('img'));
  await Promise.all(imgs.map((img) => (img.complete ? img.decode().catch(() => null) : new Promise((ok) => ((img.onload = ok), (img.onerror = ok))))));
};

/** Draws one page at its own size (or twice that, for print) as a JPEG. */
async function pageToJpeg(node: HTMLElement, width: number, height: number, pixelRatio: number) {
  await waitForImages(node);
  return toJpeg(node, {
    width,
    height,
    pixelRatio,
    quality: 0.92,
    backgroundColor: '#ffffff',
    fontEmbedCSS: await fontEmbedCss(),
    // The page may sit inside a scaled preview; draw it at its own size.
    style: { transform: 'none', margin: '0' },
  });
}

const dataUrlToBlob = async (url: string) => (await fetch(url)).blob();

/**
 * Turns the drawn pages into files: one JPEG per social picture or carousel slide, or one PDF for print formats.
 * Pages must already be in the document.
 */
export async function exportPages(format: MarketingFormat, nodes: HTMLElement[], baseName: string): Promise<ExportedFile[]> {
  await brandFontsReady();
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
