import {
  ArrowDown, ArrowLeftRight, ArrowUp, BadgeCheck, BadgeDollarSign, Ban, Banknote, CalendarCheck,
  CalendarClock, CalendarX, CircleCheck, CircleDashed, CirclePause,
  CircleSlash, CircleX, ClipboardCheck, ClipboardList, Clock, Eye, FileClock, FilePenLine,
  FileSignature, FileText, Globe, GlobeLock, Handshake, Heart, House, HousePlus, Inbox,
  KeyRound, Landmark, Lock, Mail, MessageCircle, Minus, RefreshCw, Search, Send,
  ShieldAlert, ThumbsDown, TriangleAlert, Undo2, UserCheck, UserRoundPlus, UserX, Wallet, type LucideIcon,
} from 'lucide-react';
import type { Stage } from '../types';
import { STAGE_COLOR_HEX } from '../ui';
import type { Option } from './select-field';

// Keys come from pipeline metadata or the API, never from a translated display label.
// Pipeline colours override the defaults, including on stages renamed by an admin.
const symbols: Record<string, [LucideIcon, string]> = {
  open: [CircleDashed, 'blue'], won: [CircleCheck, 'green'], lost: [CircleSlash, 'red'], paused: [CirclePause, 'gray'],
  new_lead: [UserRoundPlus, 'sky'], pending_qualification: [ClipboardList, 'blue'], qualified: [UserCheck, 'indigo'],
  financially_assessed: [BadgeDollarSign, 'violet'], actively_searching: [Search, 'teal'], negotiating: [MessageCircle, 'amber'],
  purchased: [KeyRound, 'green'], on_hold: [CirclePause, 'gray'], valuation_scheduled: [CalendarClock, 'blue'],
  valuation_done: [ClipboardCheck, 'indigo'], proposal_sent: [Send, 'violet'], agreement_signed: [FileSignature, 'teal'],
  on_market: [HousePlus, 'cyan'], offer_received: [Inbox, 'amber'], reserved: [CalendarCheck, 'orange'],
  sold: [Handshake, 'green'], withdrawn: [Undo2, 'red'], draft: [FilePenLine, 'gray'],
  pending_approval: [Clock, 'amber'], available: [House, 'green'],
  offer_made: [Send, 'sky'], counter_offer: [ArrowLeftRight, 'blue'], accepted: [BadgeCheck, 'indigo'],
  reservation: [CalendarCheck, 'violet'], arras_signed: [FileSignature, 'orange'], financing: [Landmark, 'amber'],
  notary_scheduled: [CalendarClock, 'teal'], completed: [CircleCheck, 'green'], fallen_through: [CircleSlash, 'red'],
  not_needed: [Wallet, 'gray'], not_started: [CircleDashed, 'gray'], in_study: [Search, 'sky'],
  pre_approved: [ClipboardCheck, 'teal'], applied: [FileText, 'blue'], appraisal: [BadgeDollarSign, 'amber'],
  approved: [BadgeCheck, 'green'], refused: [CircleX, 'red'], expected: [Clock, 'gray'],
  invoiced: [FileText, 'amber'], received: [Banknote, 'green'], not_due: [CalendarClock, 'gray'],
  to_discuss: [MessageCircle, 'amber'], renewed: [RefreshCw, 'green'], not_renewed: [CircleX, 'red'],
  sent_for_signature: [FileClock, 'amber'], signed: [FileSignature, 'green'], expired: [CalendarX, 'red'],
  ready: [CircleCheck, 'green'], pending: [Clock, 'amber'], rejected: [CircleX, 'red'],
  created: [UserRoundPlus, 'green'], matched: [UserCheck, 'teal'], spam: [ShieldAlert, 'gray'], error: [TriangleAlert, 'red'],
  published: [Globe, 'green'], not_published: [GlobeLock, 'gray'], unsent: [Mail, 'amber'],
  to_send: [Mail, 'gray'], sent: [Send, 'blue'], viewed: [Eye, 'amber'], visited: [CalendarCheck, 'teal'],
  interested: [Heart, 'green'], second_visit: [CalendarClock, 'sky'], offer: [Banknote, 'amber'],
  not_interested: [ThumbsDown, 'red'], no_show: [CalendarX, 'gray'],
  low: [ArrowDown, 'gray'], medium: [Minus, 'amber'], normal: [Minus, 'blue'], high: [ArrowUp, 'red'],
  in_progress: [Clock, 'amber'], exempt: [CircleSlash, 'gray'],
  done: [CircleCheck, 'green'], cancelled: [Ban, 'gray'], scheduled: [CalendarClock, 'blue'],
  declined: [CircleX, 'red'], superseded: [ArrowLeftRight, 'amber'], publishing: [RefreshCw, 'amber'],
  failed: [TriangleAlert, 'red'], blocked: [GlobeLock, 'gray'],
  active: [UserCheck, 'green'], invited: [Mail, 'amber'], deactivated: [UserX, 'gray'],
  none: [CircleDashed, 'gray'], refunded: [Undo2, 'blue'], kept_by_seller: [Lock, 'amber'],
  doubled_to_buyer: [BadgeDollarSign, 'green'], split: [ArrowLeftRight, 'violet'],
  penitenciales: [Undo2, 'amber'], confirmatorias: [BadgeCheck, 'green'], penales: [ShieldAlert, 'red'],
  given: [CircleCheck, 'green'],
};

type StageVisual = Pick<Stage, 'color' | 'kind'>;
export function StatusIcon({ value, stage, inherit }: { value: string; stage?: StageVisual; inherit?: boolean }) {
  const [Icon, tone] = (Object.hasOwn(symbols, value) && symbols[value]) || symbols[stage?.kind ?? 'open']!;
  return <Icon aria-hidden="true" className="size-3.5 shrink-0" style={{ color: inherit ? 'currentColor' : STAGE_COLOR_HEX[stage?.color ?? tone] }} />;
}

export const statusOption = (value: string, label: string): Option => ({ value, label, icon: <StatusIcon value={value} /> });
export const fixedStatusIcon = (value: string) => Object.hasOwn(symbols, value) ? <StatusIcon value={value} /> : undefined;

export function stageOptions(stages: Stage[], pick: (en: string, es: string) => string): Option[] {
  return stages.flatMap((stage) => stage.key ? [{
    value: stage.key,
    label: pick(stage.labelEn, stage.labelEs),
    icon: <StatusIcon value={stage.key} stage={stage} />,
  }] : []);
}
