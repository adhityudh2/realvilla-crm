import { StatusIcon } from '@/components/status-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEAL_DEADLINES, type CommissionBreakdown, type CommissionSplit } from '@realvilla/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { OPTION_LABELS } from '../../labels';
import { ErrorAlert, Field, Loading, Modal, STAGE_COLOR_HEX } from '../../ui';
import { formatPrice, useLabels } from '../properties/shared';
import { wallYmd } from '../../lib/zone';
import { RecordPicker, type LinkLabel, type PickResult } from '../work/shared';
import { DateTimeField } from '@/components/date-field';

export interface DealRow extends Record<string, unknown> {
  id: string;
  title: string;
  stage: string;
  stageChangedAt: string;
  stageReason: string | null;
  buyerId: string;
  propertyId: string;
  ownerId: string | null;
  responsibleUserId: string | null;
  source: 'manual' | 'website';
  createdAt: string;
  updatedAt: string;
  buyerName: string;
  ownerName: string;
  property: { id: string; reference: string; title: string; price: number | null; status: string } | null;
  responsibleName: string;
  sellingAgentId?: string | null;
  sellingAgentName: string;
  listingAgentId: string | null;
  listingAgentName: string;
  fieldAccess: Record<string, 'none' | 'read' | 'edit'>;
  commission?: CommissionBreakdown;
  splits?: CommissionSplit[];
  custom?: Record<string, unknown>;
}

export interface DealOffer {
  id: string;
  party: 'buyer' | 'seller';
  amount: number;
  conditions: string;
  offeredAt: string;
  expiresAt: string | null;
  status: 'open' | 'accepted' | 'rejected' | 'superseded';
  createdById: string | null;
}

export interface DealDetail extends DealRow {
  ownerAgentId: string | null;
  advisorId: string | null;
  advisorName?: string;
  buyerAgentId: string | null;
  collaborators: string[];
  canManageTeam: boolean;
  offers: DealOffer[];
  checklist: { stage: string; documents: { category: string; present: boolean }[] }[];
  can: { edit: boolean; delete: boolean; assign: boolean; editCommission: boolean; stage?: boolean; offers?: boolean };
}

export const SPLIT_ROLE_LABELS: Record<string, [string, string]> = {
  agency: ['Agency', 'Agencia'],
  owner: ['Owner agent', 'Agente del propietario'],
  listing: ['Listing agent', 'Captador'],
  selling: ['Buyer’s agent', 'Agente del comprador'],
  other: ['Other', 'Otro'],
};

export function useOptionLabel() {
  const { tx } = useI18n();
  return (key: string | null | undefined) => {
    if (!key) return '';
    const l = OPTION_LABELS[key];
    return l ? tx(l[0], l[1]) : key.replace(/_/g, ' ');
  };
}

export function useDealStages() {
  const labels = useLabels();
  const stages = labels.meta?.pipelines.find((p) => p.objectKey === 'deal')?.stages ?? [];
  return { ...labels, stages, stage: (key: string) => stages.find((s) => s.key === key) };
}

export function DealStageBadge({ stage }: { stage: string }) {
  const { pick } = useI18n();
  const s = useDealStages().stage(stage);
  const color = STAGE_COLOR_HEX[s?.color ?? 'gray'] ?? '#8a8a8a';
  return (
    <span className="badge" style={{ background: `${color}1f`, color }}>
      <StatusIcon value={stage} stage={s} inherit />
      {s ? pick(s.labelEn, s.labelEs) : stage}
    </span>
  );
}

/** The price a deal is at now: final, agreed, or the last offer. */
export const dealPrice = (d: Record<string, unknown>): number | null =>
  (d.finalPrice as number | null | undefined) ?? (d.agreedPrice as number | null | undefined) ?? (d.offerAmount as number | null | undefined) ?? null;

export interface NewDealDefaults {
  buyer?: LinkLabel;
  property?: LinkLabel;
}

/** Starting a deal: the buyer, the property and the first offer. */
export function NewDealModal({ defaults, onClose }: { defaults?: NewDealDefaults; onClose: () => void }) {
  const { tx } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [buyer, setBuyer] = useState<PickResult | null>(defaults?.buyer ?? null);
  const [property, setProperty] = useState<PickResult | null>(defaults?.property ?? null);
  const [amount, setAmount] = useState('');
  const [expires, setExpires] = useState('');
  const [conditions, setConditions] = useState('');
  const create = useMutation({
    mutationFn: () =>
      api.post<DealDetail>('/deals', {
        buyerId: buyer!.id,
        propertyId: property!.id,
        offerAmount: Number(amount),
        ...(expires ? { offerExpiresAt: new Date(expires).toISOString() } : {}),
        ...(conditions.trim() ? { conditions: conditions.trim() } : {}),
      }),
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: ['deals'] });
      navigate(`/deals/${d.id}`);
    },
  });
  const ready = buyer && property && Number(amount) > 0;
  return (
    <Modal
      title={tx('New deal', 'Nueva operación')}
      onClose={onClose}
      footer={<button className="btn primary" disabled={!ready || create.isPending} onClick={() => create.mutate()}>{tx('Start the deal', 'Abrir la operación')}</button>}
    >
      <div className="stack">
        <Field label={tx('Buyer', 'Comprador')}>
          <RecordPicker object="buyer" value={buyer} onPick={setBuyer} disabled={!!defaults?.buyer} onClear={defaults?.buyer ? undefined : () => setBuyer(null)} placeholder={tx('Search the buyers', 'Busca un comprador')} />
        </Field>
        <Field label={tx('Property', 'Inmueble')}>
          <RecordPicker object="property" value={property} onPick={setProperty} disabled={!!defaults?.property} onClear={defaults?.property ? undefined : () => setProperty(null)} placeholder={tx('Search the properties', 'Busca un inmueble')} />
        </Field>
        <div className="grid2">
          <Field label={tx('Offer (€)', 'Oferta (€)')}>
            <input className="input" type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label={tx('Offer valid until (optional)', 'Oferta válida hasta (opcional)')}>
            <DateTimeField value={expires} onChange={setExpires} clearable />
          </Field>
        </div>
        <Field label={tx('Conditions (optional)', 'Condiciones (opcional)')}>
          <textarea className="input" rows={2} value={conditions} onChange={(e) => setConditions(e.target.value)} placeholder={tx('Subject to mortgage, furniture included…', 'Sujeta a hipoteca, muebles incluidos…')} />
        </Field>
        <p className="small muted" style={{ margin: 0 }}>{tx('The owner is taken from the property. The buyer and owner move to their negotiating stages.', 'El propietario se toma del inmueble. Comprador y propietario pasan a sus etapas de negociación.')}</p>
        <ErrorAlert error={create.error} />
      </div>
    </Modal>
  );
}

/** Deals for one buyer, owner or property, shown on that record. */
export function RecordDeals({ filter, defaults }: { filter: { buyerId?: string; ownerId?: string; propertyId?: string }; defaults?: NewDealDefaults }) {
  const { tx, locale, formatDate } = useI18n();
  const { can } = useSession();
  const [creating, setCreating] = useState(false);
  const query = new URLSearchParams(filter as Record<string, string>).toString();
  const list = useQuery({ queryKey: ['deals', 'record', query], queryFn: () => api.get<{ items: DealRow[] }>(`/deals?${query}`), enabled: can('deal', 'view') });
  if (!can('deal', 'view')) return null;
  return (
    <div className="stack tight">
      <div className="row">
        <h3 style={{ margin: 0 }}>{tx('Deals', 'Operaciones')}</h3>
        <span className="spacer" />
        {can('deal', 'create') && (defaults?.buyer || defaults?.property) && <button className="btn small" onClick={() => setCreating(true)}>{tx('New deal', 'Nueva operación')}</button>}
      </div>
      {list.isLoading ? (
        <Loading />
      ) : list.data?.items.length ? (
        <table className="table">
          <tbody>
            {list.data.items.map((d) => (
              <tr key={d.id}>
                <td>
                  <Link className="row-link" to={`/deals/${d.id}`}>{d.title}</Link>
                  <div className="small muted">{[d.buyerName, d.property?.reference].filter(Boolean).join(' · ')}</div>
                </td>
                <td><DealStageBadge stage={d.stage} /></td>
                <td className="small">{dealPrice(d) !== null ? formatPrice(dealPrice(d), locale) : ''}</td>
                <td className="small muted hide-mobile">{formatDate(d.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>{tx('No deals yet.', 'Aún no hay operaciones.')}</p>
      )}
      <ErrorAlert error={list.error} />
      {creating && <NewDealModal defaults={defaults} onClose={() => setCreating(false)} />}
    </div>
  );
}

/** Days from today (agency time) to a date or timestamp; negative when it has passed. */
export function daysFromToday(value: string) {
  const ymd = value.length === 10 ? value : wallYmd(value);
  return Math.round((Date.parse(`${ymd}T12:00:00`) - Date.parse(`${wallYmd(new Date())}T12:00:00`)) / 86_400_000);
}

/** The nearest deadline still ahead on a deal (offer expiry, arras, appraisal, financing, notary). */
export function nextDeadline(d: Record<string, unknown>) {
  let best: { field: string; label: { en: string; es: string }; date: string; days: number } | null = null;
  for (const x of DEAL_DEADLINES) {
    const v = d[x.field];
    if (typeof v !== 'string' || !v) continue;
    const days = daysFromToday(v);
    if (days < 0) continue;
    if (!best || days < best.days) best = { ...x, date: v, days };
  }
  return best;
}

/** "Today", "Tomorrow", "In 5 days"; red when three days or fewer are left (audit, "Operaciones"). */
export function DeadlineCell({ d }: { d: Record<string, unknown> }) {
  const { tx, pick, formatDate } = useI18n();
  const next = nextDeadline(d);
  if (!next) return <span className="text-muted-foreground">—</span>;
  const when = next.days === 0 ? tx('Today', 'Hoy') : next.days === 1 ? tx('Tomorrow', 'Mañana') : tx(`In ${next.days} days`, `En ${next.days} días`);
  return (
    <div className="min-w-0">
      <div className={`font-medium tabular-nums ${next.days <= 3 ? 'text-destructive' : ''}`}>{when}</div>
      <div className="truncate text-xs text-muted-foreground tabular-nums">{pick(next.label.en, next.label.es)} · {formatDate(next.date)}</div>
    </div>
  );
}
