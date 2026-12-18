import type { SelectQueryBuilder, ObjectLiteral } from 'typeorm';

/**
 * Sorting a list by a column the user clicked. The browser sends `column:asc` or `column:desc`; only the columns a
 * list names here are accepted, each with the SQL it sorts by, so nothing from the request reaches the query text.
 */
export function parseSort<K extends string>(value: unknown, columns: readonly K[]): { key: K; dir: 'ASC' | 'DESC' } | null {
  if (typeof value !== 'string') return null;
  const [key, dir] = value.split(':');
  if (!(columns as readonly string[]).includes(key) || (dir !== 'asc' && dir !== 'desc')) return null;
  return { key: key as K, dir: dir === 'asc' ? 'ASC' : 'DESC' };
}

/** Orders by one SQL expression, empty values last either way, with a tiebreak so pages never repeat a row. */
export function orderByExpression<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, expr: string, dir: 'ASC' | 'DESC', tiebreak: string) {
  return qb.orderBy(expr, dir, 'NULLS LAST').addOrderBy(tiebreak, 'DESC');
}
