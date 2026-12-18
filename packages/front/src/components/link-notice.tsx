import { Link2OffIcon } from 'lucide-react';
import { useI18n } from '../i18n';

export interface Unlinked {
  reference: string;
  reason: 'no_website' | 'not_live' | null;
}

/** Says which listings go out without a link to their page, and why, before the agent sends. */
export function LinkNotice({ unlinked }: { unlinked?: Unlinked[] }) {
  const { tx } = useI18n();
  if (!unlinked?.length) return null;
  const refs = unlinked.map((u) => u.reference).join(', ');
  const noSite = unlinked.some((u) => u.reason === 'no_website');
  return (
    <div className="flex gap-2 rounded-md border border-amber-300/60 bg-amber-50 p-2.5 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
      <Link2OffIcon className="mt-0.5 size-3.5 shrink-0" />
      <span>
        {noSite
          ? tx(
              `No link for ${refs}: this CRM is not connected to the public website, so there is no page to link to.`,
              `Sin enlace para ${refs}: este CRM no está conectado a la web pública, así que no hay página que enlazar.`,
            )
          : tx(
              `No link for ${refs} yet: the listing is not live on the website. Publish it first to send its link.`,
              `Aún sin enlace para ${refs}: el anuncio no está publicado en la web. Publícalo primero para enviar su enlace.`,
            )}
      </span>
    </div>
  );
}
