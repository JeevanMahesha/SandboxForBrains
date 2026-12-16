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
  lucideUsers,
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
import { SortOrder } from '../../models/toolbar.model';
import { AuthService } from '../../services/auth.service';
import { ProfilesService } from '../../services/profiles.service';
import { ThemePreference, ThemeService } from '../../services/theme.service';
import { StarMatch } from '../star-match/star-match';
import { ZodiacSigns } from '../zodiac-signs/zodiac-signs';
import { FilterSelects } from './filter-selects/filter-selects';
import { StatusChips } from './status-chips/status-chips';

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
      lucideSparkles,
      lucideStar,
      lucideLogOut,
      lucideSun,
      lucideMoon,
      lucideMonitor,
      lucideSlidersHorizontal,
      lucideUser,
      lucideUsers,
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

  protected readonly themeOptions: { value: ThemePreference; label: string; icon: string }[] = [
    { value: 'system', label: 'System', icon: 'lucideMonitor' },
    { value: 'light', label: 'Light', icon: 'lucideSun' },
    { value: 'dark', label: 'Dark', icon: 'lucideMoon' },
  ];
  protected readonly sortOptions: { value: SortOrder; label: string }[] = [
    { value: 'waiting', label: 'Waiting longest' },
    { value: 'newest', label: 'Newest First' },
    { value: 'oldest', label: 'Oldest First' },
  ];
  readonly sortOrderToLabel = (value: SortOrder): string =>
    this.sortOptions.find((option) => option.value === value)?.label ?? '';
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

  /** Filters the phone sheet owns and shows as removable chips: the star-match score. */
  readonly activeFilterCount = computed(() =>
    this.profileService.filterOptions().starMatchScore != null ? 1 : 0,
  );
  readonly filtersLabel = computed(() => {
    const count = this.activeFilterCount();
    return count > 0 ? `Filters, ${count} active` : 'Filters';
  });
  /** Clear in the sheet is useful while any of its controls (filters or sort) is not default. */
  readonly sheetHasValue = computed(
    () =>
      this.activeFilterCount() > 0 ||
      this.profileService.filterOptions().sortOrder !==
        ProfilesService.DEFAULT_FILTER_OPTIONS.sortOrder,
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

  /** The phone sheet's Clear: resets what the sheet shows (sort, score), not search or status. */
  clearSheetFilters() {
    this.filterForm().reset({
      ...ProfilesService.DEFAULT_FILTER_OPTIONS,
      searchQuery: this.filterForm.searchQuery().value(),
      profileStatus: this.filterForm.profileStatus().value(),
    });
  }
}
