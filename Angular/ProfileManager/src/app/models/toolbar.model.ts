import { ProfileStatusKey } from '../constant/common.const';
import { TOOLBAR_ACTIONS } from '../constant/toolbar.const';

export type ToolbarAction = keyof typeof TOOLBAR_ACTIONS;

/** `ACTIVE` = every status except Accepted and Rejected (the default); `null` = all profiles. */
export type StatusFilter = ProfileStatusKey | 'ACTIVE' | null;

/** `waiting` = longest since last contact first (never contacted first of all). */
export type SortOrder = 'waiting' | 'newest' | 'oldest';

export interface SortOption {
  sortOrder: SortOrder;
  searchQuery: string;
  profileStatus: StatusFilter;
  starMatchScore: number | null;
}
