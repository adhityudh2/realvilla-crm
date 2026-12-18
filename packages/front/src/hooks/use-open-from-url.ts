import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Opens a page's "new" form when the address ends in ?new=1, as the command palette's "Create" items do,
 * then takes the flag off so a refresh or the back button does not open it again.
 */
export function useOpenFromUrl(open: () => void, enabled = true) {
  const [params, setParams] = useSearchParams();
  const wanted = params.get('new') === '1';
  useEffect(() => {
    if (!wanted || !enabled) return;
    open();
    const next = new URLSearchParams(params);
    next.delete('new');
    setParams(next, { replace: true });
  }, [wanted, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
}
