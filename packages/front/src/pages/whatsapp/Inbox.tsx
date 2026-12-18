import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { WHATSAPP_WINDOW_HOURS, type WhatsappChatMessageView, type WhatsappConversationView, type WhatsappThreadView } from '@realvilla/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeftIcon, CheckCheckIcon, CheckIcon, ClockIcon, FileIcon, MapPinIcon, MessageCircleIcon, RefreshCwIcon, SendIcon, TriangleAlertIcon } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { api } from '../../api';
import { useIntegrationsAvailable } from '../../integrations';
import { agencyTimeZone, useI18n } from '../../i18n';
import { useOpenFile } from '../../lib/files';
import { Avatar, ErrorAlert, Loading, useToast } from '../../ui';
import { OBJECTS, useAgentName } from '../contacts/shared';

const fileUrl = (id: string) => `/api/whatsapp/messages/${id}/file`;
const label = (c: WhatsappConversationView) => c.contact?.name || c.profileName || `+${c.number}`;

/**
 * Every WhatsApp conversation with the agency's number, read and answered here, because a number connected to the
 * WhatsApp Business API can no longer be opened in the WhatsApp app.
 */
export function WhatsappInboxPage() {
  const { tx } = useI18n();
  const available = useIntegrationsAvailable();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [unread, setUnread] = useState(false);
  const selected = params.get('n');
  const query = new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(unread ? { unread: 'true' } : {}) }).toString();
  const list = useQuery({
    queryKey: ['whatsapp', 'conversations', query],
    queryFn: () => api.get<WhatsappConversationView[]>(`/whatsapp/conversations?${query}`),
    refetchInterval: 30_000,
    enabled: available.whatsappInbox,
  });
  const select = (number: string | null) => {
    const next = new URLSearchParams(params);
    next.delete('contact');
    if (number) next.set('n', number);
    else next.delete('n');
    setParams(next, { replace: !number });
  };

  // A notice links here with the contact's id: open that person's conversation.
  const contact = params.get('contact');
  useEffect(() => {
    if (!contact || !list.data) return;
    const hit = list.data.find((c) => c.contact?.id === contact);
    const next = new URLSearchParams(params);
    next.delete('contact');
    if (hit) next.set('n', hit.number);
    setParams(next, { replace: true });
  }, [contact, list.data, params, setParams]);

  if (!available.whatsappInbox)
    return (
      <div className="page flex flex-col">
        <PageHeader title="WhatsApp" />
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessageCircleIcon />
            </EmptyMedia>
            <EmptyTitle>{tx('WhatsApp Business is not connected yet', 'WhatsApp Business aún no está conectado')}</EmptyTitle>
            <EmptyDescription>
              {tx(
                'Once someone who manages settings connects the agency number in Settings, Agency integrations, every WhatsApp conversation shows here to read and answer.',
                'Cuando alguien que gestiona los ajustes conecte el número de la agencia en Ajustes, Integraciones de la agencia, todas las conversaciones de WhatsApp aparecerán aquí para leerlas y responderlas.',
              )}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );

  return (
    <div className="page wide flex min-h-0 flex-col">
      <PageHeader
        title="WhatsApp"
        description={tx(
          'Every message to the agency number, from buyers, owners and new people. Reply here: the WhatsApp app no longer opens this number.',
          'Todos los mensajes al número de la agencia, de compradores, propietarios y personas nuevas. Responde aquí: la app de WhatsApp ya no abre este número.',
        )}
      />
      <div className="grid min-h-[32rem] flex-1 overflow-hidden rounded-xl border bg-card md:grid-cols-[20rem_1fr] md:h-[calc(100dvh-16rem)]">
        <aside className={cn('flex min-h-0 flex-col border-r', selected && 'max-md:hidden')}>
          <div className="flex flex-col gap-2 border-b p-3">
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Search name or number', 'Buscar nombre o número')} aria-label={tx('Search', 'Buscar')} />
            <div className="flex gap-1">
              <Button size="sm" variant={unread ? 'outline' : 'secondary'} onClick={() => setUnread(false)}>
                {tx('All', 'Todas')}
              </Button>
              <Button size="sm" variant={unread ? 'secondary' : 'outline'} onClick={() => setUnread(true)}>
                {tx('Unread', 'Sin leer')}
              </Button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {list.isLoading ? (
              <Loading />
            ) : list.error ? (
              <div className="p-3">
                <ErrorAlert error={list.error} />
              </div>
            ) : !list.data?.length ? (
              <p className="p-4 text-sm text-muted-foreground">
                {q || unread ? tx('No conversation matches.', 'Ninguna conversación coincide.') : tx('No messages yet. They show here as soon as someone writes to the agency number.', 'Aún no hay mensajes. Aparecen aquí en cuanto alguien escribe al número de la agencia.')}
              </p>
            ) : (
              <ul className="m-0 list-none p-0">
                {list.data.map((c) => (
                  <li key={c.number}>
                    <ConversationRow c={c} active={c.number === selected} onClick={() => select(c.number)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
        <section className={cn('flex min-h-0 flex-col', !selected && 'max-md:hidden')}>
          {selected ? (
            <Thread key={selected} number={selected} onBack={() => select(null)} />
          ) : (
            <Empty className="m-auto">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageCircleIcon />
                </EmptyMedia>
                <EmptyTitle>{tx('Pick a conversation', 'Elige una conversación')}</EmptyTitle>
                <EmptyDescription>
                  {tx(
                    `You can write freely for ${WHATSAPP_WINDOW_HOURS} hours after the person's last message. After that WhatsApp only lets you send an approved template.`,
                    `Puedes escribir libremente durante ${WHATSAPP_WINDOW_HOURS} horas desde el último mensaje de la persona. Después, WhatsApp solo deja enviar una plantilla aprobada.`,
                  )}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </section>
      </div>
    </div>
  );
}

function ConversationRow({ c, active, onClick }: { c: WhatsappConversationView; active: boolean; onClick: () => void }) {
  const { tx, formatDate } = useI18n();
  const name = label(c);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active || undefined}
      className={cn('flex w-full items-start gap-3 border-b px-3 py-2.5 text-left hover:bg-muted/60', active && 'bg-muted')}
    >
      <Avatar name={name} size={36} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn('truncate text-sm', c.unread ? 'font-semibold' : 'font-medium')}>{name}</span>
          <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{formatDate(c.lastMessage.at, true)}</span>
        </span>
        <span className="flex items-center gap-2">
          <span className={cn('truncate text-xs', c.unread ? 'text-foreground' : 'text-muted-foreground')}>
            {c.lastMessage.direction === 'out' && `${tx('You', 'Tú')}: `}
            {preview(c.lastMessage.kind, c.lastMessage.body, tx)}
          </span>
          {c.unread > 0 && <Badge className="ml-auto h-5 min-w-5 shrink-0 bg-emerald-600 px-1.5 text-white tabular-nums">{c.unread}</Badge>}
        </span>
        {!c.contact && <span className="text-xs text-amber-700 dark:text-amber-400">{tx('New number', 'Número nuevo')}</span>}
      </span>
    </button>
  );
}

function preview(kind: WhatsappChatMessageView['kind'], body: string, tx: (en: string, es: string) => string) {
  if (body) return body;
  const names: Partial<Record<WhatsappChatMessageView['kind'], [string, string]>> = {
    image: ['Photo', 'Foto'],
    audio: ['Voice note', 'Nota de voz'],
    video: ['Video', 'Vídeo'],
    document: ['File', 'Archivo'],
    sticker: ['Sticker', 'Sticker'],
  };
  const n = names[kind];
  return n ? tx(n[0], n[1]) : '';
}

function Thread({ number, onBack }: { number: string; onBack: () => void }) {
  const { tx, formatDate, formatDay, errorText } = useI18n();
  const toast = useToast();
  const agentName = useAgentName();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const path = `/whatsapp/conversations/${encodeURIComponent(number)}`;
  const thread = useQuery({ queryKey: ['whatsapp', 'thread', number], queryFn: () => api.get<WhatsappThreadView>(path), refetchInterval: 15_000 });
  const count = thread.data?.messages.length ?? 0;
  useEffect(() => {
    // Opening a conversation marks it read: refresh the list and the menu count.
    qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    qc.invalidateQueries({ queryKey: ['whatsapp-unread'] });
  }, [count, qc]);
  useEffect(() => bottom.current?.scrollIntoView({ block: 'end' }), [count]);
  const after = () => {
    qc.invalidateQueries({ queryKey: ['whatsapp'] });
  };
  const reply = useMutation({
    mutationFn: () => api.post<WhatsappChatMessageView>(`${path}/reply`, { text: text.trim() }),
    onSuccess: () => {
      setText('');
      after();
    },
    onError: (e) => {
      toast(errorText(e), true);
      after();
    },
  });
  const followUp = useMutation({
    mutationFn: () => api.post<WhatsappChatMessageView>(`${path}/follow-up`),
    onSuccess: () => {
      toast(tx('Template sent. You can write freely once they answer.', 'Plantilla enviada. Podrás escribir libremente cuando responda.'));
      after();
    },
    onError: (e) => toast(errorText(e), true),
  });

  if (thread.isLoading) return <Loading className="m-auto" />;
  if (thread.error || !thread.data)
    return (
      <div className="p-4">
        <ErrorAlert error={thread.error} />
      </div>
    );
  const { conversation: c, messages, canFollowUp } = thread.data;
  const open = !!c.replyUntil && new Date(c.replyUntil).getTime() > Date.now();
  const days = groupByDay(messages, (d) => formatDay(d));

  return (
    <>
      <header className="flex items-center gap-3 border-b px-3 py-2.5">
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onBack} aria-label={tx('Back', 'Volver')}>
          <ArrowLeftIcon />
        </Button>
        <Avatar name={label(c)} size={36} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{label(c)}</div>
          <div className="truncate text-xs text-muted-foreground tabular-nums">
            +{c.number}
            {c.contact && ` · ${tx(...OBJECTS[c.contact.objectKey].one)}`}
            {c.contact?.responsibleUserId && ` · ${agentName(c.contact.responsibleUserId)}`}
          </div>
        </div>
        {c.contact && (
          <Button asChild variant="outline" size="sm">
            <Link to={`${OBJECTS[c.contact.objectKey].path}/${c.contact.id}`}>{tx('Open record', 'Abrir ficha')}</Link>
          </Button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto bg-muted/30 px-3 py-4">
        {days.map(([day, items]) => (
          <div key={day} className="flex flex-col gap-1.5">
            <div className="my-2 self-center rounded-full bg-background px-3 py-0.5 text-xs text-muted-foreground shadow-xs">{day}</div>
            {items.map((m) => (
              <Bubble key={m.id} m={m} sender={m.direction === 'out' ? agentName(m.sentById) : ''} />
            ))}
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <footer className="border-t p-3">
        {open ? (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim() && !reply.isPending) reply.mutate();
            }}
          >
            <div className="min-w-0 flex-1">
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (text.trim() && !reply.isPending) reply.mutate();
                  }
                }}
                rows={2}
                maxLength={4000}
                placeholder={tx('Write a reply', 'Escribe una respuesta')}
                aria-label={tx('Reply', 'Respuesta')}
                className="min-h-10 resize-none"
              />
              <p className="mt-1 mb-0 text-xs text-muted-foreground">
                {tx('You can write freely until', 'Puedes escribir libremente hasta')} {formatDate(c.replyUntil, true)}. {tx('Enter sends, Shift+Enter adds a line.', 'Intro envía, Mayús+Intro añade una línea.')}
              </p>
            </div>
            <Button type="submit" disabled={!text.trim() || reply.isPending}>
              <SendIcon />
              {tx('Send', 'Enviar')}
            </Button>
          </form>
        ) : (
          <Alert>
            <ClockIcon />
            <AlertTitle>{tx(`More than ${WHATSAPP_WINDOW_HOURS} hours since their last message`, `Han pasado más de ${WHATSAPP_WINDOW_HOURS} horas desde su último mensaje`)}</AlertTitle>
            <AlertDescription>
              <p>
                {tx(
                  'WhatsApp only lets a business write freely within 24 hours of the person’s last message. Now you can only send an approved template, and once they answer you can write freely again.',
                  'WhatsApp solo deja a una empresa escribir libremente en las 24 horas siguientes al último mensaje de la persona. Ahora solo puedes enviar una plantilla aprobada, y cuando responda podrás escribir libremente otra vez.',
                )}
              </p>
              {canFollowUp ? (
                <Button size="sm" className="mt-2" disabled={followUp.isPending} onClick={() => followUp.mutate()}>
                  <RefreshCwIcon />
                  {tx('Send the follow-up template', 'Enviar la plantilla de seguimiento')}
                </Button>
              ) : (
                <p>
                  {tx(
                    'To restart conversations, a Super Admin can set a follow-up template in Settings, Agency integrations, WhatsApp Business.',
                    'Para retomar conversaciones, un Super Admin puede indicar una plantilla de seguimiento en Ajustes, Integraciones de la agencia, WhatsApp Business.',
                  )}
                </p>
              )}
            </AlertDescription>
          </Alert>
        )}
      </footer>
    </>
  );
}

function groupByDay(messages: WhatsappChatMessageView[], day: (at: string) => string): [string, WhatsappChatMessageView[]][] {
  const out: [string, WhatsappChatMessageView[]][] = [];
  for (const m of messages) {
    const d = day(m.at);
    const last = out[out.length - 1];
    if (last && last[0] === d) last[1].push(m);
    else out.push([d, [m]]);
  }
  return out;
}

function Bubble({ m, sender }: { m: WhatsappChatMessageView; sender: string }) {
  const { tx, locale } = useI18n();
  const openFile = useOpenFile();
  const out = m.direction === 'out';
  const time = new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-GB', { timeStyle: 'short', timeZone: agencyTimeZone() }).format(new Date(m.at));
  const media = useMemo(() => {
    if (!m.hasFile) return null;
    const url = fileUrl(m.id);
    if (m.kind === 'image' || m.kind === 'sticker')
      return (
        <button type="button" className="block" onClick={() => openFile(url)} aria-label={tx('Open photo', 'Abrir foto')}>
          <img src={url} alt="" loading="lazy" className={cn('max-h-72 rounded-md object-contain', m.kind === 'sticker' ? 'w-32' : 'max-w-full')} />
        </button>
      );
    if (m.kind === 'audio') return <audio controls preload="none" src={url} className="w-64 max-w-full" />;
    if (m.kind === 'video') return <video controls preload="metadata" src={url} className="max-h-72 max-w-full rounded-md" />;
    return (
      <Button variant="outline" size="sm" onClick={() => openFile(url, { download: true, fileName: m.fileName ?? undefined })}>
        <FileIcon />
        <span className="max-w-48 truncate">{m.fileName ?? tx('Download file', 'Descargar archivo')}</span>
      </Button>
    );
  }, [m, openFile, tx]);
  return (
    <div className={cn('flex max-w-[85%] flex-col gap-1 rounded-lg px-3 py-2 text-sm shadow-xs sm:max-w-[70%]', out ? 'self-end bg-emerald-50 dark:bg-emerald-950/60' : 'self-start bg-background')}>
      {m.kind === 'template' && <span className="text-xs font-medium text-muted-foreground">{tx('Template', 'Plantilla')}</span>}
      {media}
      {m.kind === 'location' && <MapPinIcon className="size-4 text-muted-foreground" />}
      {m.body && <p className="m-0 break-words whitespace-pre-wrap">{m.body}</p>}
      {!m.body && !m.hasFile && <p className="m-0 text-muted-foreground italic">{tx('A message the CRM cannot show', 'Un mensaje que el CRM no puede mostrar')}</p>}
      <span className="flex items-center justify-end gap-1 text-[11px] text-muted-foreground tabular-nums">
        {sender && <span className="mr-1">{sender}</span>}
        {time}
        {out && <Status m={m} />}
      </span>
      {m.status === 'failed' && (
        <span className="flex items-start gap-1 text-xs text-destructive">
          <TriangleAlertIcon className="mt-0.5 size-3 shrink-0" />
          {m.error || tx('Not delivered', 'No entregado')}
        </span>
      )}
    </div>
  );
}

function Status({ m }: { m: WhatsappChatMessageView }) {
  const { tx } = useI18n();
  if (m.status === 'read') return <CheckCheckIcon className="size-3.5 text-sky-600" aria-label={tx('Read', 'Leído')} />;
  if (m.status === 'delivered') return <CheckCheckIcon className="size-3.5" aria-label={tx('Delivered', 'Entregado')} />;
  if (m.status === 'sent') return <CheckIcon className="size-3.5" aria-label={tx('Sent', 'Enviado')} />;
  if (m.status === 'failed') return <TriangleAlertIcon className="size-3.5 text-destructive" aria-label={tx('Failed', 'Fallido')} />;
  return <ClockIcon className="size-3.5" aria-label={tx('Sending', 'Enviando')} />;
}
