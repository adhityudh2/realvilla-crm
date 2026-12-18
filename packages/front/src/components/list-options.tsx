import {
  BadgeCheckIcon,
  BanknoteIcon,
  BuildingIcon,
  Building2Icon,
  CalendarCheckIcon,
  CarIcon,
  CastleIcon,
  CircleDashedIcon,
  CircleHelpIcon,
  ClipboardCheckIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  GavelIcon,
  GlobeIcon,
  HandshakeIcon,
  HeartHandshakeIcon,
  HomeIcon,
  HousePlusIcon,
  KeyRoundIcon,
  LandmarkIcon,
  LayersIcon,
  LineChartIcon,
  MailIcon,
  MapIcon,
  MapPinIcon,
  MessageCircleIcon,
  PhoneIcon,
  PlaneIcon,
  ScaleIcon,
  ShareIcon,
  SquareIcon,
  StoreIcon,
  TagIcon,
  TrendingUpIcon,
  UserIcon,
  UsersIcon,
  WalletIcon,
  WarehouseIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import { OPTION_LABELS } from '../labels';
import { useLabels } from '../pages/properties/shared';
import { STAGE_COLOR_HEX } from '../ui';
import type { Option } from './select-field';

/** Icons for the items of the standard lists, so a choice reads at a glance. Items without one show their label alone. */
const LIST_ICONS: Record<string, Record<string, ReactNode>> = {
  property_types: {
    apartment: <BuildingIcon />,
    penthouse: <Building2Icon />,
    house: <HomeIcon />,
    villa: <CastleIcon />,
    townhouse: <HousePlusIcon />,
    studio: <SquareIcon />,
    duplex: <LayersIcon />,
    land: <MapIcon />,
    commercial: <StoreIcon />,
    garage: <CarIcon />,
  },
  operations: { sale: <TagIcon />, rental: <KeyRoundIcon /> },
  lead_sources: {
    website_contact: <GlobeIcon />,
    website_enquiry: <GlobeIcon />,
    website_valuation: <GlobeIcon />,
    website_mortgage: <GlobeIcon />,
    website_offer: <GlobeIcon />,
    portal: <WarehouseIcon />,
    referral: <HeartHandshakeIcon />,
    walk_in: <UserIcon />,
    phone: <PhoneIcon />,
    social_media: <ShareIcon />,
    whatsapp: <MessageCircleIcon />,
    import: <FileSpreadsheetIcon />,
    other: <CircleHelpIcon />,
  },
  buyer_types: { first_home: <HomeIcon />, second_home: <HousePlusIcon />, investor: <TrendingUpIcon />, relocation: <PlaneIcon /> },
  financing_types: { fixed: <LandmarkIcon />, variable: <LineChartIcon />, mixed: <ScaleIcon />, non_resident: <GlobeIcon />, cash: <BanknoteIcon /> },
  agreement_types: { exclusive: <BadgeCheckIcon />, non_exclusive: <HandshakeIcon />, shared: <UsersIcon /> },
  banks: {},
  document_categories: {},
  event_types: { viewing: <KeyRoundIcon />, valuation: <ClipboardCheckIcon />, owner_meeting: <UsersIcon />, buyer_meeting: <UsersIcon />, notary: <GavelIcon />, call: <PhoneIcon />, other: <CalendarCheckIcon /> },
  municipalities: {},
};

const DEFAULT_ICON: Record<string, ReactNode> = { banks: <LandmarkIcon />, document_categories: <FileTextIcon />, municipalities: <MapPinIcon /> };

/** Icons and colours for fixed choices that are not in a list (mortgage, payments, urgency, channels). */
const FIXED: Record<string, { icon?: ReactNode; color?: string }> = {
  not_needed: { icon: <WalletIcon /> },
  not_started: { color: STAGE_COLOR_HEX.gray },
  in_study: { color: STAGE_COLOR_HEX.sky },
  pre_approved: { color: STAGE_COLOR_HEX.teal },
  applied: { color: STAGE_COLOR_HEX.blue },
  appraisal: { color: STAGE_COLOR_HEX.amber },
  approved: { color: STAGE_COLOR_HEX.green },
  refused: { color: STAGE_COLOR_HEX.red },
  expected: { color: STAGE_COLOR_HEX.gray },
  invoiced: { color: STAGE_COLOR_HEX.amber },
  received: { color: STAGE_COLOR_HEX.green },
  draft: { color: STAGE_COLOR_HEX.gray },
  sent_for_signature: { color: STAGE_COLOR_HEX.amber },
  signed: { color: STAGE_COLOR_HEX.green },
  expired: { color: STAGE_COLOR_HEX.red },
  low: { color: STAGE_COLOR_HEX.gray },
  medium: { color: STAGE_COLOR_HEX.amber },
  high: { color: STAGE_COLOR_HEX.red },
  phone: { icon: <PhoneIcon /> },
  whatsapp: { icon: <MessageCircleIcon /> },
  email: { icon: <MailIcon /> },
  pending: { icon: <CircleDashedIcon /> },
};
const FLAGS: Record<string, string> = { es: '🇪🇸', en: '🇬🇧', fr: '🇫🇷', de: '🇩🇪', it: '🇮🇹', nl: '🇳🇱', ru: '🇷🇺', sv: '🇸🇪', no: '🇳🇴', da: '🇩🇰', fi: '🇫🇮', pl: '🇵🇱', pt: '🇵🇹' };
for (const [k, f] of Object.entries(FLAGS)) FIXED[k] = { icon: <span className="text-base leading-none">{f}</span> };

/** An icon for each kind of document template. */
export const TEMPLATE_KIND_ICON: Record<string, ReactNode> = {
  listing_agreement: <HandshakeIcon />,
  reservation: <KeyRoundIcon />,
  viewing_sheet: <ClipboardCheckIcon />,
  offer: <BanknoteIcon />,
  other: <FileTextIcon />,
};

/** The icon for a list item, if it has one. */
export const listIcon = (listKey: string, key: string): ReactNode => LIST_ICONS[listKey]?.[key] ?? DEFAULT_ICON[listKey];

/** Builds options with icons and colours for lists, tags and fixed choices. */
export function useOptions() {
  const { pick, tx } = useI18n();
  const labels = useLabels();
  return {
    /** The active items of a list (and the current one, even if switched off). */
    list: (listKey: string, current?: string | string[]): Option[] => {
      const keep = Array.isArray(current) ? current : current ? [current] : [];
      return labels
        .list(listKey)
        .filter((i) => i.isActive || keep.includes(i.key!))
        .map((i) => ({ value: i.key!, label: pick(i.labelEn, i.labelEs), icon: listIcon(listKey, i.key!) }));
    },
    tags: (current: string[] = []): Option[] =>
      (labels.meta?.tags ?? [])
        .filter((t) => t.isActive || current.includes(t.key!))
        .map((t) => ({ value: t.key!, label: pick(t.labelEn, t.labelEs), color: STAGE_COLOR_HEX[(t as { color?: string }).color ?? 'gray'] })),
    /** Fixed keys, worded from the shared labels. */
    fixed: (keys: readonly string[]): Option[] =>
      keys.map((k) => ({ value: k, label: OPTION_LABELS[k] ? tx(OPTION_LABELS[k][0], OPTION_LABELS[k][1]) : k.replace(/_/g, ' '), ...FIXED[k] })),
  };
}
