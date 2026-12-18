import { useI18n } from '../i18n';
import { useToast } from '../ui';
import { ApiError } from '../api';

/**
 * Opens or downloads a file the API serves behind the session cookie. Checks the answer first, so a file that is
 * gone shows as a message in the app instead of a page of raw error text in a new tab.
 */
export async function openStoredFile(url: string, opts: { download?: boolean; fileName?: string } = {}) {
  // Open the tab now, while the click still counts as the user's, or the browser blocks it.
  const tab = opts.download ? null : window.open('', '_blank');
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      let body: { code?: string; message?: string } = {};
      try {
        body = await res.json();
      } catch {
        // Not JSON: fall back to the status text.
      }
      throw new ApiError(res.status, body.code ?? (res.status >= 500 ? 'UNAVAILABLE' : 'ERROR'), body.message ?? res.statusText, body as Record<string, unknown>);
    }
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    if (tab) {
      tab.location.href = href;
    } else {
      const a = document.createElement('a');
      a.href = href;
      a.download = opts.fileName ?? fileNameFrom(res.headers.get('Content-Disposition')) ?? 'file';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}

function fileNameFrom(disposition: string | null) {
  if (!disposition) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (star) return decodeURIComponent(star[1]!);
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  return plain ? plain[1]! : null;
}

/** openStoredFile, with any failure shown as a toast in the user's language. */
export function useOpenFile() {
  const { errorText } = useI18n();
  const toast = useToast();
  return (url: string, opts?: { download?: boolean; fileName?: string }) => {
    openStoredFile(url, opts).catch((e) => toast(errorText(e), true));
  };
}
