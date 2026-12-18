import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { useI18n } from '../i18n';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';

/**
 * Keeps unsaved changes from being lost (audit B1): leaving the page in the app asks first, and closing or
 * reloading the tab gets the browser's own warning. Render the returned element anywhere in the page.
 */
export function UnsavedChangesGuard({ dirty }: { dirty: boolean }) {
  const { tx } = useI18n();
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // Saved meanwhile (or the change was undone): let the move go ahead.
  useEffect(() => {
    if (blocker.state === 'blocked' && !dirty) blocker.proceed();
  }, [blocker, dirty]);

  return (
    <AlertDialog open={blocker.state === 'blocked'} onOpenChange={(open) => !open && blocker.state === 'blocked' && blocker.reset()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tx('Leave without saving?', '¿Salir sin guardar?')}</AlertDialogTitle>
          <AlertDialogDescription>
            {tx('You have changes that are not saved yet. If you leave now, they are lost.', 'Tienes cambios sin guardar. Si sales ahora, se pierden.')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => blocker.state === 'blocked' && blocker.reset()}>{tx('Keep editing', 'Seguir editando')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => blocker.state === 'blocked' && blocker.proceed()}>
            {tx('Discard changes', 'Descartar cambios')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
