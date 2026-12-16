import { Component, inject, input } from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import {
  lucideArrowRight,
  lucideEye,
  lucideMapPin,
  lucideMessageCircle,
  lucidePhone,
  lucideSquarePen,
  lucideStar,
  lucideTrash2,
  lucideZodiacAquarius,
  lucideZodiacAries,
  lucideZodiacCancer,
  lucideZodiacCapricorn,
  lucideZodiacGemini,
  lucideZodiacLeo,
  lucideZodiacLibra,
  lucideZodiacPisces,
  lucideZodiacSagittarius,
  lucideZodiacScorpio,
  lucideZodiacTaurus,
  lucideZodiacVirgo,
} from '@ng-icons/lucide';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmIconImports } from '@spartan-ng/helm/icon';
import { HlmSkeleton } from '@spartan-ng/helm/skeleton';
import { HlmTooltipImports } from '@spartan-ng/helm/tooltip';
import { ProfileDetail } from '../../../models/profile.model';
import { ToolbarAction } from '../../../models/toolbar.model';
import { DisplayMobilePipe } from '../../../pipes/display-mobile.pipe';
import { MobileUrlPipe } from '../../../pipes/mobile-url.pipe';
import { PROFILE_STATUS, ProfileStatusKey } from '../../../constant/common.const';
import { CopyButton } from '../../shared/copy-button/copy-button';
import { ZodiacColorPipe } from '../../../pipes/zodiac-color.pipe';
import { ZodiacIconPipe } from '../../../pipes/zodiac-icon.pipe';
import { ZodiacLabelPipe } from '../../../pipes/zodiac-label.pipe';
import { ProfilesEmptyState } from '../../shared/profiles-empty-state/profiles-empty-state';
import { ProfileAvatar } from '../../shared/profile-avatar/profile-avatar';
import { PendingDelete } from '../../shared/pending-delete/pending-delete';
import { StatusMenu } from '../../shared/status-menu/status-menu';
import { ScoreRing } from '../../shared/score-ring/score-ring';
import { ProfileStatusEdgePipe } from '../../../pipes/profile-status-edge.pipe';
import { ProfileActionsService } from '../../../services/profile-actions.service';

@Component({
  selector: 'app-profiles-list-desktop-view',
  imports: [
    CopyButton,
    DisplayMobilePipe,
    MobileUrlPipe,
    ZodiacColorPipe,
    ZodiacIconPipe,
    ZodiacLabelPipe,
    ProfileStatusEdgePipe,
    ProfileAvatar,
    ProfilesEmptyState,
    ScoreRing,
    HlmButton,
    StatusMenu,
    PendingDelete,
    HlmSkeleton,
    ...HlmIconImports,
    ...HlmTooltipImports,
  ],
  templateUrl: './profiles-list-desktop-view.html',
  providers: [
    provideIcons({
      lucideArrowRight,
      lucidePhone,
      lucideMessageCircle,
      lucideSquarePen,
      lucideTrash2,
      lucideEye,
      lucideMapPin,
      lucideStar,
      lucideZodiacAquarius,
      lucideZodiacAries,
      lucideZodiacCancer,
      lucideZodiacCapricorn,
      lucideZodiacGemini,
      lucideZodiacLeo,
      lucideZodiacLibra,
      lucideZodiacPisces,
      lucideZodiacSagittarius,
      lucideZodiacScorpio,
      lucideZodiacTaurus,
      lucideZodiacVirgo,
    }),
  ],
})
export class ProfilesListDesktopView {
  private profileActions = inject(ProfileActionsService);
  readonly pagedData = input.required<ProfileDetail[]>();
  readonly isLoading = input.required<boolean>();
  /** A failed load is not an empty list: the parent shows the error, so no empty state here. */
  readonly hasError = input(false);
  readonly skeletonRows = Array.from({ length: 6 });

  userActionEvent(userActionType: ToolbarAction, profileId: ProfileDetail['id']): void {
    this.profileActions.userActionEvent(
      userActionType,
      profileId != null ? String(profileId) : null,
    );
  }

  pendingDelete(profileId: ProfileDetail['id']) {
    return this.profileActions.pendingDelete(profileId);
  }

  recordContact(profileId: ProfileDetail['id']): void {
    this.profileActions.recordContact(profileId);
  }

  /** "Contacted", "Meeting Scheduled", ... for the "Move to" button, or '' when finished. */
  nextStatusLabel(profile: ProfileDetail): string {
    const next = this.profileActions.nextStatus(profile.profileStatusId);
    return next ? PROFILE_STATUS[next] : '';
  }

  moveToNextStatus(profile: ProfileDetail): void {
    if (profile.id == null || !profile.profileStatusId) return;
    void this.profileActions.moveToNextStatus(
      String(profile.id),
      profile.profileStatusId as ProfileStatusKey,
    );
  }
}
