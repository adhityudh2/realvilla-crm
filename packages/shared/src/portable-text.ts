/**
 * Converts between Sanity Portable Text (the website's "blockContent") and the plain text
 * format the CRM uses for descriptions: paragraphs separated by a blank line, with a small
 * Markdown subset that covers what the website supports:
 *   ## / ### / #### headings, > quotes, "- " and "1. " lists,
 *   **bold**, *italic*, __underline__, [text](url).
 * Images inside a description are kept as they are on the Sanity side (see mergeImages).
 */

export interface PtSpan {
  _type: 'span';
  _key: string;
  text: string;
  marks: string[];
}

export interface PtMarkDef {
  _type: 'link';
  _key: string;
  href: string;
  blank?: boolean;
}

export interface PtBlock {
  _type: 'block';
  _key: string;
  style: string;
  children: PtSpan[];
  markDefs: PtMarkDef[];
  listItem?: 'bullet' | 'number';
  level?: number;
}

export type PtNode = PtBlock | { _type: string; _key: string; [k: string]: any };

// Web Crypto is on both Node (18+) and browsers, so the same keys come out on either side.
export const ptKey = () =>
  Array.from((globalThis as unknown as { crypto: { getRandomValues: (a: Uint8Array) => Uint8Array } }).crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');

const STYLE_PREFIX: Record<string, string> = { h2: '## ', h3: '### ', h4: '#### ', blockquote: '> ' };

const escapeText = (t: string) => t.replace(/([*_[\]\\])/g, '\\$1');

const spanToText = (span: PtSpan, defs: PtMarkDef[]): string => {
  let text = escapeText(span.text ?? '');
  if (!text.trim()) return span.text ?? '';
  const marks = span.marks ?? [];
  if (marks.includes('underline')) text = `__${text}__`;
  if (marks.includes('em')) text = `*${text}*`;
  if (marks.includes('strong')) text = `**${text}**`;
  const link = defs.find((d) => marks.includes(d._key) && d._type === 'link');
  if (link?.href) text = `[${text}](${link.href})`;
  return text;
};

/** Portable Text to CRM text. Unknown block types (images) are left out; they are kept on the Sanity side. */
export function blocksToText(blocks: PtNode[] | null | undefined): string {
  if (!Array.isArray(blocks)) return '';
  const lines: string[] = [];
  let prevList: string | undefined;
  for (const b of blocks) {
    if (b._type !== 'block') continue;
    const block = b as PtBlock;
    const text = (block.children ?? []).map((s) => spanToText(s, block.markDefs ?? [])).join('');
    if (block.listItem) {
      const indent = '  '.repeat(Math.max(0, (block.level ?? 1) - 1));
      const bullet = block.listItem === 'number' ? '1. ' : '- ';
      if (!prevList) lines.push('');
      lines.push(`${indent}${bullet}${text}`);
      prevList = block.listItem;
      continue;
    }
    prevList = undefined;
    lines.push('', `${STYLE_PREFIX[block.style] ?? ''}${text}`);
  }
  return lines.join('\n').replace(/^\n+/, '').trim();
}

interface InlineResult {
  children: PtSpan[];
  markDefs: PtMarkDef[];
}

/** Parses **bold**, *italic*, __underline__ and [links](url) into spans. */
function parseInline(input: string): InlineResult {
  const children: PtSpan[] = [];
  const markDefs: PtMarkDef[] = [];
  const push = (text: string, marks: string[]) => {
    if (!text) return;
    const last = children[children.length - 1];
    if (last && last.marks.join() === marks.join()) last.text += text;
    else children.push({ _type: 'span', _key: ptKey(), text, marks: [...marks] });
  };

  const walk = (s: string, marks: string[]) => {
    let i = 0;
    let buf = '';
    const flush = () => {
      push(buf, marks);
      buf = '';
    };
    while (i < s.length) {
      const rest = s.slice(i);
      if (rest[0] === '\\' && rest.length > 1) {
        buf += rest[1];
        i += 2;
        continue;
      }
      const link = /^\[((?:\\.|[^\]\\])*)\]\(([^)\s]+)\)/.exec(rest);
      if (link) {
        flush();
        const key = ptKey();
        markDefs.push({ _type: 'link', _key: key, href: link[2], blank: /^https?:/i.test(link[2]) });
        walk(link[1], [...marks, key]);
        i += link[0].length;
        continue;
      }
      const delims: [string, string][] = [
        ['**', 'strong'],
        ['__', 'underline'],
        ['*', 'em'],
      ];
      let matched = false;
      for (const [d, mark] of delims) {
        if (!rest.startsWith(d)) continue;
        const end = findClose(s, i + d.length, d);
        if (end < 0) continue;
        flush();
        walk(s.slice(i + d.length, end), [...marks, mark]);
        i = end + d.length;
        matched = true;
        break;
      }
      if (matched) continue;
      buf += s[i];
      i += 1;
    }
    flush();
  };

  walk(input, []);
  if (!children.length) children.push({ _type: 'span', _key: ptKey(), text: '', marks: [] });
  return { children, markDefs };
}

function findClose(s: string, from: number, d: string): number {
  for (let j = from; j < s.length; j++) {
    if (s[j] === '\\') {
      j++;
      continue;
    }
    if (s.startsWith(d, j) && j > from) {
      // "*" must not match the first half of "**"
      if (d === '*' && s[j + 1] === '*') {
        j++;
        continue;
      }
      return j;
    }
  }
  return -1;
}

/** CRM text to Portable Text blocks. */
export function textToBlocks(text: string | null | undefined): PtBlock[] {
  const blocks: PtBlock[] = [];
  const source = (text ?? '').replace(/\r\n?/g, '\n');
  let para: string[] = [];
  const flushPara = () => {
    if (!para.length) return;
    const joined = para.join(' ').trim();
    para = [];
    if (!joined) return;
    let style = 'normal';
    let body = joined;
    const heading = /^(#{2,4})\s+(.*)$/.exec(joined);
    if (heading) {
      style = `h${heading[1].length}`;
      body = heading[2];
    } else if (joined.startsWith('> ')) {
      style = 'blockquote';
      body = joined.slice(2);
    }
    blocks.push({ _type: 'block', _key: ptKey(), style, ...parseInline(body) });
  };

  for (const raw of source.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    const list = /^(\s*)(-|\*|\d+\.)\s+(.*)$/.exec(line);
    if (list) {
      flushPara();
      const level = Math.floor(list[1].length / 2) + 1;
      blocks.push({
        _type: 'block',
        _key: ptKey(),
        style: 'normal',
        listItem: /\d/.test(list[2]) ? 'number' : 'bullet',
        level,
        ...parseInline(list[3]),
      });
      continue;
    }
    if (!line.trim()) {
      flushPara();
      continue;
    }
    // A heading or quote line ends the paragraph before it.
    if (/^#{2,4}\s/.test(line) || line.startsWith('> ')) flushPara();
    para.push(line.trim());
    if (/^#{2,4}\s/.test(line)) flushPara();
  }
  flushPara();
  return blocks;
}

/**
 * Builds the new description for Sanity: the text comes from the CRM, and images that sit in
 * the current Sanity description stay where they were (after the same number of text blocks).
 */
export function mergeImages(text: string, existing: PtNode[] | null | undefined): PtNode[] {
  const blocks: PtNode[] = textToBlocks(text);
  if (!Array.isArray(existing)) return blocks;
  let textCount = 0;
  const inserts: { after: number; node: PtNode }[] = [];
  for (const n of existing) {
    if (n._type === 'block') textCount++;
    else inserts.push({ after: textCount, node: n });
  }
  for (const ins of inserts.reverse()) blocks.splice(Math.min(ins.after, blocks.length), 0, ins.node);
  return blocks;
}

/** Same text, ignoring keys, so an unchanged description is not rewritten. */
export const sameText = (a: PtNode[] | null | undefined, text: string) => blocksToText(a) === blocksToText(textToBlocks(text));
