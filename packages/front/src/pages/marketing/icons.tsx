import type { ReactNode } from 'react';
import { BadgeCheckIcon, BookOpenIcon, CalendarDaysIcon, ClipboardCheckIcon, HomeIcon, ImageIcon, KeyRoundIcon, PresentationIcon, SparklesIcon, TrendingDownIcon } from 'lucide-react';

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
  reserved: <KeyRoundIcon />,
  sold: <BadgeCheckIcon />,
  featured: <SparklesIcon />,
};
