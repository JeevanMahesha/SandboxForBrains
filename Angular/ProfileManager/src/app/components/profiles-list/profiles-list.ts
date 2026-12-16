import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, ErrorHandler, inject, Resource } from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import { lucideChevronDown } from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmIconImports } from '@spartan-ng/helm/icon';
import { HlmSkeleton } from '@spartan-ng/helm/skeleton';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { ProfileDetail } from '../../models/profile.model';
import { ProfilesService } from '../../services/profiles.service';
import { Profile } from '../profile/profile';
import { Toolbar } from '../toolbar/toolbar';
import { ProfilesListDesktopView } from './profiles-list-desktop-view/profiles-list-desktop-view';
import { ProfilesListMobileView } from './profiles-list-mobile-view/profiles-list-mobile-view';

@Component({
  selector: 'app-profiles-list',
  imports: [
    Toolbar,
    ProfilesListDesktopView,
    Profile,
    ProfilesListMobileView,
    HlmButton,
    HlmSkeleton,
    HlmSpinner,
    ...HlmIconImports,
    NgTemplateOutlet,
  ],
  templateUrl: './profiles-list.html',
  providers: [provideIcons({ lucideChevronDown })],
})
export default class ProfilesList {
  readonly profileService = inject(ProfilesService);
  private readonly errorHandler = inject(ErrorHandler);
  readonly profiles: Resource<ProfileDetail[]> = this.profileService.profiles;
  readonly isOpened = computed(() => this.profileService.drawerState().isOpen);

  /** value() throws while the resource is in the error state, so guard it. */
  readonly rows = computed(() => (this.profiles.hasValue() ? this.profiles.value() : []));

  readonly errorMessage = computed(() => {
    const error = this.profiles.error();
    return error instanceof Error ? error.message : '';
  });

  /**
   * What a screen reader hears after each load ("12 profiles"). Empty while loading or failed, so a
   * stale count is never read out. Also empty for zero results: the empty state is already a
   * status region and says so, and announcing it here too would read it twice.
   */
  readonly resultAnnouncement = computed(() => {
    const total = this.profileService.totalCount();
    if (this.profiles.isLoading() || this.profiles.error() || total === 0) {
      return '';
    }
    return `${total} ${total === 1 ? 'profile' : 'profiles'}`;
  });

  retry(): void {
    this.profileService.refreshProfiles();
  }

  /** What "Show N more" adds: a full page, or whatever is left. */
  readonly nextCount = computed(() =>
    Math.min(ProfilesService.PAGE_SIZE, this.profileService.totalCount() - this.rows().length),
  );

  async showMore(): Promise<void> {
    try {
      await this.profileService.showMore();
    } catch (error) {
      this.errorHandler.handleError(error);
      toast.error('Could not load more profiles');
    }
  }
}
