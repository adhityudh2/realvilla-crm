/**
 * Euros as people read them: "345.000 €" in Spanish, "€345,000" in English. Spanish skips the dot
 * in four-digit numbers by default, so grouping is forced on to keep every amount alike.
 */
export function formatEur(n: number, lang: 'es' | 'en' = 'es'): string {
  return new Intl.NumberFormat(lang === 'es' ? 'es-ES' : 'en-GB', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
    useGrouping: 'always' as unknown as boolean,
  }).format(n);
}
