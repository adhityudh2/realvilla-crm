import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CommentItem, CommentObject } from '@realvilla/shared';
import { COMMENT_MAX_LENGTH } from '@realvilla/shared';
import { AtSignIcon, MessageSquareIcon, MoreHorizontalIcon, PencilIcon, SendIcon, Trash2Icon } from 'lucide-react';
import { Fragment, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { api } from '../api';
import { useSession } from '../auth';
import { useI18n } from '../i18n';
import { type DirectoryUser, useDirectory } from '../pages/properties/shared';
import { Avatar, ErrorAlert, useToast } from '../ui';

const fullName = (u: Pick<DirectoryUser, 'firstName' | 'lastName'>) => `${u.firstName} ${u.lastName}`.trim();

/** The "@word" being typed just before the caret, if any. */
function mentionQuery(text: string, caret: number) {
  const m = /(^|\s)@([\p{L}\p{N}'-]*(?: [\p{L}\p{N}'-]*)?)$/u.exec(text.slice(0, caret));
  return m ? { start: caret - m[2].length - 1, q: m[2].toLowerCase() } : null;
}

/** Shows a comment with the people it notified in bold. */
function Body({ text, mentions, people }: { text: string; mentions: string[]; people: Map<string, DirectoryUser> }) {
  const names = mentions.map((id) => people.get(id)).filter((u): u is DirectoryUser => !!u).map((u) => `@${fullName(u)}`);
  if (!names.length) return <>{text}</>;
  const re = new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return (
    <>
      {text.split(re).map((part, i) =>
        names.includes(part) ? <span key={i} className="font-medium text-brand-text">{part}</span> : <Fragment key={i}>{part}</Fragment>,
      )}
    </>
  );
}

/**
 * The team's conversation about a record. Typing @ picks a colleague, who gets a notification if they may open
 * the record; the record's agent hears about every colleague's comment.
 */
export function RecordComments({ object, recordId }: { object: CommentObject; recordId: string }) {
  const { tx, formatDate } = useI18n();
  const { me } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const key = ['comments', object, recordId];
  const list = useQuery({ queryKey: key, queryFn: () => api.get<CommentItem[]>(`/comments/${object}/${recordId}`) });
  const directory = useDirectory();
  const people = useMemo(() => new Map((directory.data ?? []).map((u) => [u.id, u] as const)), [directory.data]);

  const [text, setText] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState<{ start: number; q: string } | null>(null);
  const [active, setActive] = useState(0);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  const options = useMemo(() => {
    if (!query) return [];
    return (directory.data ?? []).filter((u) => u.id !== me?.user.id && fullName(u).toLowerCase().includes(query.q)).slice(0, 6);
  }, [query, directory.data, me?.user.id]);

  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const add = useMutation({
    mutationFn: () => {
      // Only the people whose @name is still in the text are mentioned.
      const mentions = picked.filter((id) => people.has(id) && text.includes(`@${fullName(people.get(id)!)}`));
      return api.post<{ comment: CommentItem; notNotified: string[] }>(`/comments/${object}/${recordId}`, { body: text, mentions });
    },
    onSuccess: (r) => {
      setText('');
      setPicked([]);
      refresh();
      if (r.notNotified.length) {
        const names = r.notNotified.map((id) => (people.get(id) ? fullName(people.get(id)!) : '')).filter(Boolean).join(', ');
        toast(tx(`${names} cannot open this record, so they were not notified.`, `${names} no puede abrir este registro, así que no ha recibido aviso.`));
      }
    },
  });
  const edit = useMutation({
    mutationFn: (e: { id: string; body: string }) => api.patch(`/comments/item/${e.id}`, { body: e.body }),
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => api.del(`/comments/item/${id}`), onSuccess: refresh });

  const pick = (u: DirectoryUser) => {
    if (!query) return;
    const caret = box.current?.selectionStart ?? text.length;
    const insert = `@${fullName(u)} `;
    const next = text.slice(0, query.start) + insert + text.slice(caret);
    setText(next);
    setPicked((p) => (p.includes(u.id) ? p : [...p, u.id]));
    setQuery(null);
    requestAnimationFrame(() => {
      const at = query.start + insert.length;
      box.current?.focus();
      box.current?.setSelectionRange(at, at);
    });
  };

  const onChange = (value: string, caret: number) => {
    setText(value);
    const q = mentionQuery(value, caret);
    setQuery(q);
    setActive(0);
  };

  const startMention = () => {
    const caret = box.current?.selectionStart ?? text.length;
    const before = text.slice(0, caret);
    const insert = before && !/\s$/.test(before) ? ' @' : '@';
    onChange(before + insert + text.slice(caret), caret + insert.length);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(caret + insert.length, caret + insert.length);
    });
  };

  const items = list.data ?? [];
  const isAdmin = me?.role?.key === 'super_admin';

  return (
    <Card className="gap-4 py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2">
          <MessageSquareIcon className="size-4 text-muted-foreground" />
          {tx('Team comments', 'Comentarios del equipo')}
          {items.length > 0 && <span className="text-sm font-normal text-muted-foreground tabular-nums">{items.length}</span>}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 px-4">
        <ErrorAlert error={list.error} />
        {items.length === 0 && !list.isLoading && (
          <p className="m-0 text-sm text-muted-foreground">{tx('No comments yet. Type @ to bring a colleague in.', 'Aún no hay comentarios. Escribe @ para avisar a un compañero.')}</p>
        )}
        {items.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {items.map((c) => {
              const author = c.authorId ? people.get(c.authorId) : undefined;
              const name = author ? fullName(author) : tx('Former user', 'Usuario anterior');
              const mine = c.authorId === me?.user.id;
              return (
                <li key={c.id} className="flex gap-3">
                  <Avatar name={name} color={author?.avatarColor} src={author?.avatarUrl} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-sm font-medium">{name}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {formatDate(c.createdAt, true)}
                        {c.editedAt ? ` · ${tx('edited', 'editado')}` : ''}
                      </span>
                      {(mine || isAdmin) && editing?.id !== c.id && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="ml-auto size-7" aria-label={tx('Comment options', 'Opciones del comentario')}>
                              <MoreHorizontalIcon />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {mine && <DropdownMenuItem onSelect={() => setEditing({ id: c.id, body: c.body })}><PencilIcon />{tx('Edit', 'Editar')}</DropdownMenuItem>}
                            <DropdownMenuItem variant="destructive" onSelect={() => remove.mutate(c.id)}><Trash2Icon />{tx('Delete', 'Eliminar')}</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                    {editing?.id === c.id ? (
                      <div className="mt-2 flex flex-col gap-2">
                        <Textarea value={editing.body} maxLength={COMMENT_MAX_LENGTH} rows={3} onChange={(e) => setEditing({ id: c.id, body: e.target.value })} />
                        <ErrorAlert error={edit.error} />
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>{tx('Cancel', 'Cancelar')}</Button>
                          <Button size="sm" disabled={!editing.body.trim() || edit.isPending} onClick={() => edit.mutate(editing)}>{tx('Save', 'Guardar')}</Button>
                        </div>
                      </div>
                    ) : (
                      <p className="m-0 mt-0.5 text-sm break-words whitespace-pre-wrap"><Body text={c.body} mentions={c.mentions} people={people} /></p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="relative">
          <Textarea
            ref={box}
            value={text}
            rows={2}
            maxLength={COMMENT_MAX_LENGTH}
            placeholder={tx('Write a comment… type @ to mention someone', 'Escribe un comentario… usa @ para mencionar a alguien')}
            aria-label={tx('New comment', 'Nuevo comentario')}
            onChange={(e) => onChange(e.target.value, e.target.selectionStart ?? e.target.value.length)}
            onKeyDown={(e) => {
              if (query && options.length) {
                if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % options.length); return; }
                if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + options.length) % options.length); return; }
                if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(options[active]); return; }
                if (e.key === 'Escape') { e.preventDefault(); setQuery(null); return; }
              }
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim() && !add.isPending) {
                e.preventDefault();
                add.mutate();
              }
            }}
            onBlur={() => setTimeout(() => setQuery(null), 150)}
          />
          {query && options.length > 0 && (
            <div role="listbox" aria-label={tx('Colleagues', 'Compañeros')} className="absolute top-full left-0 z-20 mt-1 w-72 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
              {options.map((u, i) => (
                <button
                  key={u.id}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => { e.preventDefault(); pick(u); }}
                  onMouseEnter={() => setActive(i)}
                  className={cn('flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm', i === active && 'bg-accent text-accent-foreground')}
                >
                  <Avatar name={fullName(u)} color={u.avatarColor} src={u.avatarUrl} size={22} />
                  {fullName(u)}
                </button>
              ))}
            </div>
          )}
        </div>
        <ErrorAlert error={add.error} />
        <div className="flex items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={startMention}>
            <AtSignIcon />
            {tx('Mention', 'Mencionar')}
          </Button>
          <Button size="sm" disabled={!text.trim() || add.isPending} onClick={() => add.mutate()}>
            <SendIcon />
            {tx('Comment', 'Comentar')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
