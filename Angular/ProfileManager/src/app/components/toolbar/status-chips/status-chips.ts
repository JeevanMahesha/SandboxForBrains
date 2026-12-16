import { Component, inject, input } from '@angular/core';
import { FieldTree } from '@angular/forms/signals';
import { HlmButton } from '@spartan-ng/helm/button';
import {
  PROFILE_STATUS,
  PROFILE_STATUS_STYLES,
  ProfileStatusKey,
} from '../../../constant/common.const';
import { StatusFilter } from '../../../models/toolbar.model';
import { ProfilesService, StatusCounts } from '../../../services/profiles.service';

/** The statuses in the order a profile usually moves through them, the finished ones last. */
const CHIP_ORDER: readonly ProfileStatusKey[] = [
  'NEW',
  'SHARE_BY_RM',
  'NEED_TO_CONTACT',
  'CONTACTED',
  'PROFILE_SHARED',
  'MEETING_SCHEDULED',
  'ON_HOLD',
  'ACCEPTED',
  'REJECTED',
];

interface ChipOption {
  value: StatusFilter;
  label: string;
  /** Key into the status counts. */
  countKey: keyof StatusCounts;
  /** Status colour dot classes; none for the two groups. */
  dot?: string;
}

/**
 * The status filter as one row of single-select chips with counts (mockups/ux-decisions.md,
 * decision 6): Active (the default), All, then every status. It wraps on wider screens and scrolls
 * sideways on phones. Bound to the `profileStatus` filter field.
 */
@Component({
  selector: 'app-status-chips',
  imports: [HlmButton],
  templateUrl: './status-chips.html',
})
export class StatusChips {
  protected readonly counts = inject(ProfilesService).statusCounts;
  readonly profileStatus = input.required<FieldTree<StatusFilter, string, 'writable'>>();

  readonly options: ChipOption[] = [
    { value: 'ACTIVE', label: 'Active', countKey: 'ACTIVE' },
    { value: null, label: 'All', countKey: 'ALL' },
    ...CHIP_ORDER.map((key) => ({
      value: key,
      label: PROFILE_STATUS[key],
      countKey: key,
      dot: PROFILE_STATUS_STYLES[key].dot,
    })),
  ];

  select(value: StatusFilter): void {
    this.profileStatus()().value.set(value);
  }
}
