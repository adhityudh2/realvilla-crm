import { blocksToText, textToBlocks, type PtBlock, type PtSpan } from '@realvilla/shared';
import type { JSONContent } from '@tiptap/react';

/** Converts the stored rich text (shared/portable-text) to the editor's document and back. */

type Mark = { type: string; attrs?: Record<string, unknown> };

const MARK_OF: Record<string, string> = { strong: 'bold', em: 'italic', underline: 'underline' };

function spansToInline(b: PtBlock): JSONContent[] {
  return (b.children ?? [])
    .filter((s) => s.text)
    .map((s) => {
      const marks: Mark[] = [];
      for (const m of s.marks ?? []) {
        if (MARK_OF[m]) marks.push({ type: MARK_OF[m] });
        else {
          const def = b.markDefs?.find((d) => d._key === m);
          if (def?.href) marks.push({ type: 'link', attrs: { href: def.href } });
        }
      }
      return { type: 'text', text: s.text, ...(marks.length ? { marks } : {}) };
    });
}

const para = (content: JSONContent[]): JSONContent => ({ type: 'paragraph', ...(content.length ? { content } : {}) });

/** Stored text to the editor's document. */
export function textToDoc(text: string | null | undefined): JSONContent {
  const blocks = textToBlocks(text ?? '');
  const content: JSONContent[] = [];
  // Open lists by level: stack[i] is the list at level i + 1.
  let stack: JSONContent[] = [];
  for (const b of blocks) {
    if (b.listItem) {
      const level = Math.max(1, b.level ?? 1);
      const type = b.listItem === 'number' ? 'orderedList' : 'bulletList';
      stack = stack.slice(0, level);
      while (stack.length < level) {
        const list: JSONContent = { type, content: [] };
        const parent = stack[stack.length - 1];
        if (parent) {
          let lastItem = parent.content![parent.content!.length - 1];
          if (!lastItem) parent.content!.push((lastItem = { type: 'listItem', content: [para([])] }));
          lastItem.content!.push(list);
        } else content.push(list);
        stack.push(list);
      }
      let list = stack[level - 1]!;
      if (list.type !== type) {
        // A bullet list followed by a numbered one at the same level starts a new list.
        const fresh: JSONContent = { type, content: [] };
        const parent = stack[level - 2];
        if (parent) parent.content![parent.content!.length - 1]!.content!.push(fresh);
        else content.push(fresh);
        stack[level - 1] = list = fresh;
      }
      list.content!.push({ type: 'listItem', content: [para(spansToInline(b))] });
      continue;
    }
    stack = [];
    const inline = spansToInline(b);
    if (/^h[234]$/.test(b.style)) content.push({ type: 'heading', attrs: { level: Number(b.style[1]) }, content: inline });
    else if (b.style === 'blockquote') content.push({ type: 'blockquote', content: [para(inline)] });
    else content.push(para(inline));
  }
  return { type: 'doc', content: content.length ? content : [para([])] };
}

function inlineToBlock(nodes: JSONContent[] | undefined, style: string, extra: Partial<PtBlock> = {}): PtBlock {
  const children: PtSpan[] = [];
  const markDefs: PtBlock['markDefs'] = [];
  for (const n of nodes ?? []) {
    if (n.type === 'hardBreak') {
      children.push({ _type: 'span', _key: `s${children.length}`, text: ' ', marks: [] });
      continue;
    }
    if (n.type !== 'text' || !n.text) continue;
    const marks: string[] = [];
    for (const m of n.marks ?? []) {
      if (m.type === 'bold') marks.push('strong');
      else if (m.type === 'italic') marks.push('em');
      else if (m.type === 'underline') marks.push('underline');
      else if (m.type === 'link' && m.attrs?.href) {
        const key = `l${markDefs.length}`;
        markDefs.push({ _type: 'link', _key: key, href: String(m.attrs.href) });
        marks.push(key);
      }
    }
    children.push({ _type: 'span', _key: `s${children.length}`, text: n.text, marks });
  }
  return { _type: 'block', _key: 'b', style, children, markDefs, ...extra };
}

/** The editor's document to stored text. */
export function docToText(doc: JSONContent): string {
  const blocks: PtBlock[] = [];
  const walkList = (list: JSONContent, level: number) => {
    const listItem = list.type === 'orderedList' ? 'number' : 'bullet';
    for (const item of list.content ?? []) {
      let first = true;
      for (const child of item.content ?? []) {
        if (child.type === 'bulletList' || child.type === 'orderedList') walkList(child, level + 1);
        else if (first) {
          blocks.push(inlineToBlock(child.content, 'normal', { listItem, level }));
          first = false;
        } else blocks.push(inlineToBlock(child.content, 'normal', { listItem, level }));
      }
    }
  };
  for (const n of doc.content ?? []) {
    if (n.type === 'heading') blocks.push(inlineToBlock(n.content, `h${Math.min(4, Math.max(2, Number(n.attrs?.level ?? 2)))}`));
    else if (n.type === 'blockquote') for (const p of n.content ?? []) blocks.push(inlineToBlock(p.content, 'blockquote'));
    else if (n.type === 'bulletList' || n.type === 'orderedList') walkList(n, 1);
    else blocks.push(inlineToBlock(n.content, 'normal'));
  }
  return blocksToText(blocks.filter((b) => b.listItem || b.children.some((s) => s.text.trim())));
}

