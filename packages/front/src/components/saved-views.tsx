import { useMutation } from '@tanstack/react-query';
import type { SavedView, SavedViewPage } from '@realvilla/shared';
import { SAVED_VIEWS_MAX } from '@realvilla/shared';
import { BookmarkIcon, BookmarkPlusIcon, CheckIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api } from '../api';
import { useSession } from '../auth';
import { useI18n } from '../i18n';
import { ErrorAlert, Modal, useToast } from '../ui';

/** A list's filters as saved: everything in the address but the page number, in a steady order. */
function viewQuery(params: URLSearchParams) {
  const q = new URLSearchParams(params);
  q.delete('page');
  q.sort();
  return q.toString();
}

/**
 * The person's own named filters for a list ("Mis compradores calientes"), kept on their profile so they
 * follow them to any device. Picking one fills the list's filters; the current one can be saved or removed.
 */
export function SavedViews({ page }: { page: SavedViewPage }) {
  const { tx } = useI18n();
  const { me, refresh } = useSession();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const all = me?.user.savedViews ?? [];
  const mine = all.filter((v) => v.page === page);
  const current = viewQuery(params);
  const active = mine.find((v) => v.query === current);

  const save = useMutation({
    mutationFn: (next: SavedView[]) => api.patch('/me', { savedViews: next }),
    onSuccess: () => refresh(),
  });
  const add = async () => {
    const view: SavedView = { id: crypto.randomUUID().slice(0, 12), page, name: name.trim(), query: current };
    await save.mutateAsync([...all, view]);
    toast(tx(`Saved “${view.name}”`, `Guardada «${view.name}»`));
    setNaming(false);
    setName('');
  };
  const remove = async (v: SavedView) => {
    await save.mutateAsync(all.filter((x) => x.id !== v.id));
    toast(tx(`Removed “${v.name}”`, `Eliminada «${v.name}»`));
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="bg-card" aria-label={tx('Saved views', 'Vistas guardadas')}>
            <BookmarkIcon />
            <span className="max-w-40 truncate max-sm:sr-only">{active ? active.name : tx('Views', 'Vistas')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>{tx('Your saved views', 'Tus vistas guardadas')}</DropdownMenuLabel>
          {mine.length === 0 && (
            <p className="m-0 px-2 pb-2 text-xs text-muted-foreground">{tx('Set filters, then save them here to come back in one click.', 'Pon filtros y guárdalos aquí para volver con un clic.')}</p>
          )}
          {mine.map((v) => (
            <DropdownMenuItem key={v.id} onSelect={() => setParams(new URLSearchParams(v.query), { replace: true })}>
              <CheckIcon className={v.id === active?.id ? 'opacity-100' : 'opacity-0'} />
              <span className="truncate">{v.name}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!current || !!active || all.length >= SAVED_VIEWS_MAX} onSelect={() => setNaming(true)}>
            <BookmarkPlusIcon />
            {tx('Save current filters…', 'Guardar los filtros actuales…')}
          </DropdownMenuItem>
          {active && (
            <DropdownMenuItem variant="destructive" onSelect={() => void remove(active)}>
              <Trash2Icon />
              {tx(`Remove “${active.name}”`, `Eliminar «${active.name}»`)}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {naming && (
        <Modal
          title={tx('Save this view', 'Guardar esta vista')}
          description={tx('Only you see your saved views.', 'Solo tú ves tus vistas guardadas.')}
          onClose={() => setNaming(false)}
          footer={
            <>
              <Button variant="outline" onClick={() => setNaming(false)}>{tx('Cancel', 'Cancelar')}</Button>
              <Button disabled={!name.trim() || save.isPending} onClick={() => void add()}>{tx('Save', 'Guardar')}</Button>
            </>
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void add();
            }}
          >
            <Field>
              <FieldLabel htmlFor="view-name">{tx('Name', 'Nombre')}</FieldLabel>
              <Input id="view-name" autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={tx('e.g. My hot buyers', 'p. ej. Mis compradores calientes')} />
            </Field>
            <ErrorAlert error={save.error} />
          </form>
        </Modal>
      )}
    </>
  );
}
