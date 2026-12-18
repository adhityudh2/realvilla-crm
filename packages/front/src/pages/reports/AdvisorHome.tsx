import { SortTh, useSort } from '@/components/sort';
import { StatusIcon } from '@/components/status-options';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { OPTION_LABELS } from '../../labels';
import { ErrorAlert, Loading } from '../../ui';
import { StageBadge, type ContactRow } from '../contacts/shared';
import { formatPrice, useDirectory } from '../properties/shared';

type AdvisorRow = ContactRow & { maxBudget?: number | null; mortgageStatus?: string | null; preApprovalExpiresAt?: string | null; needsFinancialAssessment?: boolean };

/**
 * The financial advisor's whole screen (brief: "Simple screen"): the buyers assigned to them,
 * with where each mortgage stands. One click opens the buyer.
 */
export function AdvisorHome() {
  const { me } = useSession();
  const { tx, locale, formatDate } = useI18n();
  const directory = useDirectory();
  const q = useQuery({
    queryKey: ['contacts', 'buyer', 'advisor-home'],
    queryFn: () => api.get<{ items: AdvisorRow[]; total: number }>('/contacts/buyers?pageSize=200&sort=updated'),
  });
  const rows = useSort(q.data?.items ?? [], {
    name: (b) => b.name,
    stage: (b) => b.stage,
    mortgage: (b) => b.mortgageStatus,
    budget: (b) => b.maxBudget,
    agent: (b) => {
      const u = directory.data?.find((x) => x.id === b.responsibleUserId);
      return u ? `${u.firstName} ${u.lastName}` : '';
    },
  });
  if (!me) return null;
  const agent = (id: string | null) => {
    const u = directory.data?.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : '—';
  };
  const status = (s?: string | null) => (s ? (OPTION_LABELS[s] ? tx(OPTION_LABELS[s][0], OPTION_LABELS[s][1]) : s) : tx('Not started', 'Sin empezar'));
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{tx(`Hello, ${me.user.firstName}`, `Hola, ${me.user.firstName}`)}</h1>
          <p>{tx('The buyers assigned to you for a financial assessment.', 'Los compradores que te han asignado para el estudio financiero.')}</p>
        </div>
      </div>
      {q.error && <ErrorAlert error={q.error} />}
      {!q.data && !q.error && <Loading />}
      {q.data && (
        <div className="card">
          {q.data.items.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <SortTh label={tx('Buyer', 'Comprador')} sortKey="name" {...rows} />
                    <SortTh label={tx('Stage', 'Etapa')} sortKey="stage" {...rows} />
                    <SortTh label={tx('Mortgage', 'Hipoteca')} sortKey="mortgage" {...rows} />
                    <SortTh className="num" label={tx('Maximum budget', 'Presupuesto máximo')} sortKey="budget" {...rows} />
                    <SortTh label={tx('Agent', 'Agente')} sortKey="agent" {...rows} />
                  </tr>
                </thead>
                <tbody>
                  {rows.sorted.map((b) => (
                    <tr key={b.id}>
                      <td><Link to={`/buyers/${b.id}`} style={{ fontWeight: 600 }}>{b.name}</Link></td>
                      <td><StageBadge object="buyer" stage={b.stage} /></td>
                      <td>
                        <span className={`badge${b.mortgageStatus === 'approved' || b.mortgageStatus === 'pre_approved' ? ' ok' : b.mortgageStatus === 'refused' ? ' danger' : ''}`}><StatusIcon value={b.mortgageStatus ?? 'not_started'} />{status(b.mortgageStatus)}</span>
                        {b.preApprovalExpiresAt && <div className="small muted">{tx('Until', 'Hasta')} {formatDate(`${b.preApprovalExpiresAt}T12:00:00`)}</div>}
                      </td>
                      <td className="num">{formatPrice(b.maxBudget ?? null, locale)}</td>
                      <td className="small">{agent(b.responsibleUserId)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">{tx('No buyers are assigned to you yet. The agent assigns them once the buyer agrees.', 'Aún no tienes compradores asignados. El agente los asigna cuando el comprador da su consentimiento.')}</div>
          )}
        </div>
      )}
    </div>
  );
}
