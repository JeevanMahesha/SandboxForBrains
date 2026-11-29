import { Component, inject, input } from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import {
  lucideCopy,
  lucideEye,
  lucideMapPin,
  lucideMessageCircle,
  lucideMoreVertical,
  lucidePencil,
  lucidePhone,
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
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmIconImports } from '@spartan-ng/helm/icon';
import { HlmSkeleton } from '@spartan-ng/helm/skeleton';
import { ProfileDetail } from '../../../models/profile.model';
import { ToolbarAction } from '../../../models/toolbar.model';
import { MobileUrlPipe } from '../../../pipes/mobile-url.pipe';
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
  selector: 'app-profiles-list-mobile-view',
  imports: [
    ProfileStatusEdgePipe,
    ProfileAvatar,
    ProfilesEmptyState,
    ScoreRing,
    MobileUrlPipe,
    ZodiacColorPipe,
    ZodiacIconPipe,
    ZodiacLabelPipe,
    HlmButton,
    StatusMenu,
    PendingDelete,
    HlmSkeleton,
    ...HlmIconImports,
    ...HlmDropdownMenuImports,
  ],
  templateUrl: './profiles-list-mobile-view.html',
  providers: [
    provideIcons({
      lucideMapPin,
      lucideEye,
      lucideCopy,
      lucidePhone,
      lucideMessageCircle,
      lucidePencil,
      lucideTrash2,
      lucideMoreVertical,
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
export class ProfilesListMobileView {
  private profileActions = inject(ProfileActionsService);
  readonly pagedData = input.required<ProfileDetail[]>();
  readonly isLoading = input.required<boolean>();
  /** A failed load is not an empty list: the parent shows the error, so no empty state here. */
  readonly hasError = input(false);
  readonly skeletonRows = Array.from({ length: 4 });

  userActionEvent(userActionType: ToolbarAction, profileId: ProfileDetail['id']): void {
    this.profileActions.userActionEvent(
      userActionType,
      profileId != null ? String(profileId) : null,
    );
  }

  pendingDelete(profileId: ProfileDetail['id']) {
    return this.profileActions.pendingDelete(profileId);
  }

  copyToClipboard(value: string | null | undefined, label: string): void {
    this.profileActions.copyToClipboard(value, label);
  }
}
