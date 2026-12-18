/** Lists where a person can save their own filters under a name and come back to them. */
export const SAVED_VIEW_PAGES = ['buyers', 'owners', 'properties', 'deals'] as const;
export type SavedViewPage = (typeof SAVED_VIEW_PAGES)[number];

export interface SavedView {
  id: string;
  page: SavedViewPage;
  name: string;
  /** The list's address after the "?", without the page number. */
  query: string;
}

/** Enough for every list without the profile growing without limit. */
export const SAVED_VIEWS_MAX = 40;
