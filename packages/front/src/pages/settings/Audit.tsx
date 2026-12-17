import { useQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import type { AuditEntry, User } from '../../types';
import { ErrorAlert, Loading } from '../../ui';

export function AuditPage() {
  const { tx, formatDate } = useI18n();
  const [page, setPage] = useState(1);
  const [userId, setUserId] = useState('');
  const [action, setAction] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') });
  const params = new URLSearchParams({ page: String(page), pageSize: '50' });
  if (userId) params.set('userId', userId);
  if (action) params.set('action', action);
  const q = useQuery({
    queryKey: ['audit', page, userId, action],
    queryFn: () => api.get<{ items: AuditEntry[]; total: number }>(`/audit?${params}`),
    placeholderData: (prev) => prev,
  });
  const who = (id: string | null) => {
    const u = users.data?.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : id ? '—' : tx('System', 'Sistema');
  };
  const pages = Math.max(1, Math.ceil((q.data?.total ?? 0) / 50));
  return (
    <div className="stack">
      <div>
        <h2>{tx('Activity log', 'Registro de actividad')}</h2>
        <p className="muted">{tx('Every sign-in and change, kept for good. Nobody can edit or delete it.', 'Cada acceso y cambio, guardado para siempre. Nadie puede editarlo ni borrarlo.')}</p>
      </div>
      <div className="row">
        <select className="input" style={{ maxWidth: 240 }} value={userId} onChange={(e) => (setUserId(e.target.value), setPage(1))}>
          <option value="">{tx('Everyone', 'Todos')}</option>
          {users.data?.map((u) => <option key={u.id} value={u.id}>{u.firstName} {u.lastName}</option>)}
        </select>
        <input className="input" style={{ maxWidth: 240 }} placeholder={tx('Action, e.g. auth.sign_in', 'Acción, p. ej. auth.sign_in')} value={action} onChange={(e) => (setAction(e.target.value), setPage(1))} />
      </div>
      <ErrorAlert error={q.error} />
      {q.isLoading ? (
        <Loading />
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{tx('When', 'Cuándo')}</th>
                <th>{tx('Who', 'Quién')}</th>
                <th>{tx('What', 'Qué')}</th>
                <th className="hide-mobile">IP</th>
              </tr>
            </thead>
            <tbody>
              {q.data?.items.map((a) => (
                <Fragment key={a.id}>
                  <tr className="clickable" onClick={() => setOpen(open === a.id ? null : a.id)}>
                    <td className="small" style={{ whiteSpace: 'nowrap' }}>{formatDate(a.at, true)}</td>
                    <td>{who(a.userId)}</td>
                    <td>
                      <code>{a.action}</code>
                      {a.summary && <div className="small muted">{a.summary}</div>}
                    </td>
                    <td className="hide-mobile small muted">{a.ip}</td>
                  </tr>
                  {open === a.id && (a.before || a.after) ? (
                    <tr>
                      <td colSpan={4}>
                        <div className="grid2">
                          <div><strong className="small">{tx('Before', 'Antes')}</strong><pre className="small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{JSON.stringify(a.before, null, 2) ?? '—'}</pre></div>
                          <div><strong className="small">{tx('After', 'Después')}</strong><pre className="small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{JSON.stringify(a.after, null, 2) ?? '—'}</pre></div>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="row" style={{ justifyContent: 'center' }}>
        <button className="btn small" disabled={page <= 1} onClick={() => setPage(page - 1)}>←</button>
        <span className="small muted">{page} / {pages}</span>
        <button className="btn small" disabled={page >= pages} onClick={() => setPage(page + 1)}>→</button>
      </div>
    </div>
  );
}
