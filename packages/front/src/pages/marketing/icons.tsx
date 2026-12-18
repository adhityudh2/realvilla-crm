import { StatusIcon } from '@/components/status-options';
import type { ReactNode } from 'react';
import { BookOpenIcon, CalendarDaysIcon, ClipboardCheckIcon, HomeIcon, ImageIcon, PresentationIcon, SparklesIcon, TrendingDownIcon } from 'lucide-react';

/** Icons for the kinds of marketing template and their messages, used in the pickers. */
export const MARKETING_KIND_ICON: Record<string, ReactNode> = {
  social: <ImageIcon />,
  brochure: <BookOpenIcon />,
  presentation: <PresentationIcon />,
  valuation: <ClipboardCheckIcon />,
};
export const THEME_ICON: Record<string, ReactNode> = {
  just_listed: <HomeIcon />,
  price_reduced: <TrendingDownIcon />,
  open_house: <CalendarDaysIcon />,
  reserved: <StatusIcon value="reserved" />,
  sold: <StatusIcon value="sold" />,
  featured: <SparklesIcon />,
};
