import { textToBlocks, type PtBlock } from '@realvilla/shared';
import Placeholder from '@tiptap/extension-placeholder';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { BoldIcon, Heading2Icon, Heading3Icon, ItalicIcon, LinkIcon, ListIcon, ListOrderedIcon, QuoteIcon, Redo2Icon, UnderlineIcon, Undo2Icon } from 'lucide-react';
import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useI18n } from '../i18n';
import { docToText, textToDoc } from './rich-text-format';

/*
 * Rich text in the CRM is kept as the small Markdown subset the website understands (see shared/portable-text):
 * headings, quotes, lists, bold, italic, underline and links. The editor turns it into Tiptap's document and back,
 * through the same Portable Text blocks the website sync uses, so what is typed here is what the website shows.
 */

function ToolButton({ on, label, onClick, children, disabled }: { on?: boolean; label: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn('inline-flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40 [&_svg]:size-4', on && 'bg-accent text-foreground')}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const { tx } = useI18n();
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      link: e.isActive('link'),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const groups: { on?: boolean; label: string; icon: ReactNode; run: () => void; disabled?: boolean }[][] = [
    [
      { on: s.bold, label: tx('Bold', 'Negrita'), icon: <BoldIcon />, run: () => editor.chain().focus().toggleBold().run() },
      { on: s.italic, label: tx('Italic', 'Cursiva'), icon: <ItalicIcon />, run: () => editor.chain().focus().toggleItalic().run() },
      { on: s.underline, label: tx('Underline', 'Subrayado'), icon: <UnderlineIcon />, run: () => editor.chain().focus().toggleUnderline().run() },
    ],
    [
      { on: s.h2, label: tx('Heading', 'Título'), icon: <Heading2Icon />, run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
      { on: s.h3, label: tx('Subheading', 'Subtítulo'), icon: <Heading3Icon />, run: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
      { on: s.quote, label: tx('Quote', 'Cita'), icon: <QuoteIcon />, run: () => editor.chain().focus().toggleBlockquote().run() },
    ],
    [
      { on: s.bullet, label: tx('Bulleted list', 'Lista con viñetas'), icon: <ListIcon />, run: () => editor.chain().focus().toggleBulletList().run() },
      { on: s.ordered, label: tx('Numbered list', 'Lista numerada'), icon: <ListOrderedIcon />, run: () => editor.chain().focus().toggleOrderedList().run() },
      {
        on: s.link,
        label: tx('Link', 'Enlace'),
        icon: <LinkIcon />,
        run: () => {
          if (s.link) return void editor.chain().focus().unsetLink().run();
          const href = window.prompt(tx('Link address', 'Dirección del enlace'), 'https://');
          if (href && /^(https?:|mailto:|tel:|\/)/i.test(href.trim())) editor.chain().focus().extendMarkRange('link').setLink({ href: href.trim() }).run();
        },
      },
    ],
    [
      { label: tx('Undo', 'Deshacer'), icon: <Undo2Icon />, run: () => editor.chain().focus().undo().run(), disabled: !s.undo },
      { label: tx('Redo', 'Rehacer'), icon: <Redo2Icon />, run: () => editor.chain().focus().redo().run(), disabled: !s.redo },
    ],
  ];
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b bg-muted/30 px-1.5 py-1">
      {groups.map((g, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="mx-1 h-4 w-px bg-border" />}
          {g.map((b) => (
            <ToolButton key={b.label} on={b.on} label={b.label} onClick={b.run} disabled={b.disabled}>
              {b.icon}
            </ToolButton>
          ))}
        </Fragment>
      ))}
    </div>
  );
}

/** A formatting editor for descriptions and long text, with a toolbar. Value in and out is the stored text. */
export function RichTextEditor({
  value,
  onChange,
  disabled,
  placeholder,
  minHeight = 140,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
  minHeight?: number;
  className?: string;
  'aria-label'?: string;
}) {
  // The last text this editor produced, so a value coming back from the parent does not reset the cursor.
  const last = useRef(value);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        code: false,
        codeBlock: false,
        strike: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      Placeholder.configure({ placeholder: placeholder ?? '' }),
    ],
    content: textToDoc(value),
    editable: !disabled,
    immediatelyRender: true,
    editorProps: { attributes: { class: 'rich-text outline-none px-3 py-2', ...(ariaLabel ? { 'aria-label': ariaLabel } : {}), role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: ({ editor: e, transaction }) => {
      // Only a real edit counts: Tiptap also sends an update when the editor is merely switched to editable,
      // which made a property look changed as soon as its tab opened.
      if (!transaction.docChanged) return;
      const text = docToText(e.getJSON());
      if (text === last.current) return;
      last.current = text;
      onChange(text);
    },
  });
  useEffect(() => {
    if (!editor || value === last.current) return;
    last.current = value;
    editor.commands.setContent(textToDoc(value), { emitUpdate: false });
  }, [value, editor]);
  useEffect(() => {
    if (editor && editor.isEditable !== !disabled) editor.setEditable(!disabled, false);
  }, [disabled, editor]);
  if (!editor) return null;
  return (
    <div
      data-rich-text-editor=""
      // Form fields are wrapped in a <label>, and a click inside a label is passed on to the first button in it, which
      // here is Bold: a double click on a word selected it and then made it bold. Clicks on the text are kept out of that.
      onClick={(e) => {
        if (!(e.target as Element).closest('button')) e.preventDefault();
      }}
      className={cn('overflow-hidden rounded-md border border-input bg-card shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30', disabled && 'opacity-60', className)}
    >
      {!disabled && <Toolbar editor={editor} />}
      <EditorContent editor={editor} style={{ minHeight }} className="max-h-[60vh] overflow-y-auto text-sm [&_.ProseMirror]:min-h-[inherit]" />
    </div>
  );
}

/** Stored rich text, shown formatted. */
export function RichText({ text, className }: { text: string | null | undefined; className?: string }) {
  const blocks = textToBlocks(text ?? '');
  const out: ReactNode[] = [];
  const inline = (b: PtBlock) =>
    b.children.map((s, i) => {
      let node: ReactNode = s.text;
      if (s.marks.includes('underline')) node = <u>{node}</u>;
      if (s.marks.includes('em')) node = <em>{node}</em>;
      if (s.marks.includes('strong')) node = <strong>{node}</strong>;
      const link = b.markDefs.find((d) => s.marks.includes(d._key));
      if (link && /^(https?:|mailto:|tel:|\/)/i.test(link.href)) node = <a href={link.href} target="_blank" rel="noreferrer noopener">{node}</a>;
      return <Fragment key={i}>{node}</Fragment>;
    });
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.listItem) {
      const items: PtBlock[] = [];
      while (i < blocks.length && blocks[i]!.listItem === b.listItem) items.push(blocks[i++]!);
      i--;
      const Tag = b.listItem === 'number' ? 'ol' : 'ul';
      out.push(<Tag key={i}>{items.map((it, j) => <li key={j} style={{ marginLeft: ((it.level ?? 1) - 1) * 16 }}>{inline(it)}</li>)}</Tag>);
      continue;
    }
    if (b.style === 'h2') out.push(<h2 key={i}>{inline(b)}</h2>);
    else if (b.style === 'h3') out.push(<h3 key={i}>{inline(b)}</h3>);
    else if (b.style === 'h4') out.push(<h4 key={i}>{inline(b)}</h4>);
    else if (b.style === 'blockquote') out.push(<blockquote key={i}>{inline(b)}</blockquote>);
    else out.push(<p key={i}>{inline(b)}</p>);
  }
  return <div className={cn('rich-text text-sm', className)}>{out}</div>;
}
