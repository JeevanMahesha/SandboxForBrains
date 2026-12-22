import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideFilterX, lucideSearchX, lucideUserPlus, lucideUsers } from '@ng-icons/lucide';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmIconImports } from '@spartan-ng/helm/icon';
import { ProfilesService } from '../../../services/profiles.service';

/**
 * Empty list: no profiles exist yet, the search/filters match none, or nobody is Active any more
 * (everyone is Accepted or Rejected).
 */
@Component({
  selector: 'app-profiles-empty-state',
  imports: [HlmButton, NgIcon, ...HlmIconImports],
  templateUrl: './profiles-empty-state.html',
  providers: [provideIcons({ lucideFilterX, lucideSearchX, lucideUserPlus, lucideUsers })],
  host: { class: 'col-span-full block' },
})
export class ProfilesEmptyState {
  private readonly router = inject(Router);
  private readonly profileService = inject(ProfilesService);

  protected readonly isNarrowed = this.profileService.isNarrowed;
  /** The Active list is empty but profiles exist: everyone is Accepted or Rejected. */
  protected readonly onlyFinished = computed(
    () =>
      this.profileService.filterOptions().profileStatus === 'ACTIVE' &&
      (this.profileService.statusCounts()?.ALL ?? 0) > 0,
  );
  protected readonly hasSearchQuery = computed(
    () => this.profileService.filterOptions().searchQuery.trim() !== '',
  );
  protected readonly matchMessage = computed(() => {
    const query = this.profileService.filterOptions().searchQuery.trim();
    return query ? `No profiles match "${query}"` : 'No profiles match these filters';
  });

  protected clearFilters(): void {
    this.profileService.clearFilters();
  }

  protected showAll(): void {
    this.profileService.filterOptions.update((filter) => ({ ...filter, profileStatus: null }));
  }

  protected addProfile(): void {
    void this.router.navigate(['/profiles/new']);
  }
}
