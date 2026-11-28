import {
  Component,
  ErrorHandler,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { debounce, Debouncer, form, FormField } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import {
  lucideChevronDown,
  lucideFilterX,
  lucideLogOut,
  lucideMonitor,
  lucideMoon,
  lucideSearch,
  lucideSlidersHorizontal,
  lucideSparkles,
  lucideStar,
  lucideSun,
  lucideUser,
  lucideUserPlus,
  lucideX,
} from '@ng-icons/lucide';
import { BrnDialogState } from '@spartan-ng/brain/dialog';
import { BrnSheetContent } from '@spartan-ng/brain/sheet';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmIconImports } from '@spartan-ng/helm/icon';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSheetImports } from '@spartan-ng/helm/sheet';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { PROFILE_STATUS, PROFILE_STATUS_STYLES } from '../../constant/common.const';
import { AuthService } from '../../services/auth.service';
import { ProfilesService } from '../../services/profiles.service';
import { ThemeService } from '../../services/theme.service';
import { StarMatch } from '../star-match/star-match';
import { ZodiacSigns } from '../zodiac-signs/zodiac-signs';
import { FilterSelects } from './filter-selects/filter-selects';
import { StatusChips } from './status-chips/status-chips';

type StatusKey = keyof typeof PROFILE_STATUS;

const SEARCH_DEBOUNCE_MS = 350;

/** Waits 350 ms, but applies at once when the box was cleared. Enter/blur flush via `touched`. */
const searchDebouncer: Debouncer<string> = ({ state }, abortSignal) => {
  if (state.controlValue() === '') return;
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, SEARCH_DEBOUNCE_MS);
    abortSignal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  });
};

@Component({
  selector: 'app-toolbar',
  imports: [
    FormField,
    BrnSheetContent,
    HlmBadge,
    HlmButton,
    HlmInput,
    HlmSpinner,
    ...HlmSelectImports,
    ...HlmDropdownMenuImports,
    ...HlmIconImports,
    ...HlmSheetImports,
    FilterSelects,
    StatusChips,
    StarMatch,
    ZodiacSigns,
  ],
  templateUrl: './toolbar.html',
  providers: [
    provideIcons({
      lucideSearch,
      lucideFilterX,
      lucideUserPlus,
      lucideChevronDown,
      lucideSparkles,
      lucideStar,
      lucideLogOut,
      lucideSun,
      lucideMoon,
      lucideMonitor,
      lucideSlidersHorizontal,
      lucideUser,
      lucideX,
    }),
  ],
})
export class Toolbar {
  private readonly router = inject(Router);
  private readonly errorHandler = inject(ErrorHandler);
  private readonly profileService = inject(ProfilesService);
  protected readonly authService = inject(AuthService);
  protected readonly themeService = inject(ThemeService);

  readonly themeIcon = computed(() => {
    switch (this.themeService.preference()) {
      case 'light':
        return 'lucideSun';
      case 'dark':
        return 'lucideMoon';
      default:
        return 'lucideMonitor';
    }
  });
  readonly sortOrderToLabel = (value: boolean): string => (value ? 'Newest First' : 'Oldest First');
  readonly statusToLabel = (value: StatusKey): string => PROFILE_STATUS[value];
  protected readonly statusOptions = (Object.keys(PROFILE_STATUS) as StatusKey[]).map((key) => ({
    key,
    label: PROFILE_STATUS[key],
    dot: PROFILE_STATUS_STYLES[key].dot,
  }));
  protected readonly statusDot = Object.fromEntries(
    this.statusOptions.map((option) => [option.key, option.dot]),
  ) as Record<StatusKey, string>;
  /** Fixed width keeps the toolbar from jumping; a primary tint shows an active status filter. */
  protected readonly statusTriggerClass = computed(() =>
    this.filterForm.profileStatus().value() === null
      ? 'w-52'
      : 'border-primary bg-primary/10 ring-primary/30 ring-2 w-52',
  );
  readonly filterForm = form(this.profileService.filterOptions, (formControl) => {
    debounce(formControl.searchQuery, searchDebouncer);
  });
  /** True while the profiles resource is loading because the search text changed. */
  private readonly searchChanged = signal(false);
  readonly searchLoading = computed(
    () => this.searchChanged() && this.profileService.profiles.isLoading(),
  );
  readonly toggleStarMatch = signal<BrnDialogState>('closed');
  readonly toggleZodiacSigns = signal<BrnDialogState>('closed');
  readonly filterSheetOpen = signal<BrnDialogState>('closed');

  readonly filterHasValue = this.profileService.filterHasValue;
  protected readonly totalCount = this.profileService.totalCount;

  /** Filters the phone sheet owns and shows as chips: status and star-match score. */
  readonly activeFilterCount = computed(() => {
    const { profileStatus, starMatchScore } = this.profileService.filterOptions();
    return (profileStatus != null ? 1 : 0) + (starMatchScore != null ? 1 : 0);
  });
  readonly filtersLabel = computed(() => {
    const count = this.activeFilterCount();
    return count > 0 ? `Filters, ${count} active` : 'Filters';
  });
  /** Clear in the sheet is useful while any of its controls (filters or sort) is not default. */
  readonly sheetHasValue = computed(
    () =>
      this.activeFilterCount() > 0 || this.profileService.filterOptions().viewOrderCheck !== true,
  );
  protected readonly filterChipClass =
    'bg-primary/10 text-primary inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium';

  constructor() {
    const searchQuery = computed(() => this.profileService.filterOptions().searchQuery);
    let previous = untracked(searchQuery);
    effect(() => {
      const current = searchQuery();
      if (current !== previous) this.searchChanged.set(true);
      previous = current;
    });
    effect(() => {
      if (!this.profileService.profiles.isLoading()) this.searchChanged.set(false);
    });
  }

  /** Enter applies the typed search immediately instead of waiting for the debounce. */
  flushSearch() {
    this.filterForm.searchQuery().markAsTouched();
  }

  /** Element the reference popovers anchor to: whichever trigger opened them. */
  readonly popoverAnchor = signal<HTMLElement | undefined>(undefined);

  openStarMatchPopover(anchor?: HTMLElement) {
    this.popoverAnchor.set(anchor);
    this.toggleStarMatch.set('open');
  }

  openZodiacSignPopover(anchor?: HTMLElement) {
    this.popoverAnchor.set(anchor);
    this.toggleZodiacSigns.set('open');
  }

  addNewProfileAction() {
    void this.router.navigate(['/profiles/new']);
  }

  async logout() {
    await this.authService
      .logout()
      .then(() => {
        this.router.navigate(['/login']);
        toast.success('Logged out successfully');
      })
      .catch((error) => {
        toast.error('Failed to log out');
        this.errorHandler.handleError(error);
      });
  }

  clearForm() {
    this.filterForm().reset({ ...ProfilesService.DEFAULT_FILTER_OPTIONS });
  }

  /** The phone sheet's Clear: resets what the sheet shows (status, score, sort), not the search. */
  clearSheetFilters() {
    this.filterForm().reset({
      ...ProfilesService.DEFAULT_FILTER_OPTIONS,
      searchQuery: this.filterForm.searchQuery().value(),
    });
  }
}
