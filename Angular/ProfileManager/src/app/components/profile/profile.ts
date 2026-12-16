import { DatePipe, DOCUMENT } from '@angular/common';
import {
  Component,
  ElementRef,
  ErrorHandler,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  resource,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormRoot } from '@angular/forms/signals';
import { provideIcons } from '@ng-icons/core';
import {
  lucideCheck,
  lucideCopy,
  lucideLoaderCircle,
  lucideMessageCircle,
  lucidePencil,
  lucidePhone,
  lucidePlus,
  lucideTrash2,
  lucideX,
} from '@ng-icons/lucide';
import { BrnSheetContent } from '@spartan-ng/brain/sheet';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmIconImports } from '@spartan-ng/helm/icon';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmSheetImports } from '@spartan-ng/helm/sheet';
import { HlmSkeleton } from '@spartan-ng/helm/skeleton';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { HlmTabsImports } from '@spartan-ng/helm/tabs';
import {
  DISPLAY_DATE_FORMAT,
  DISPLAY_DATE_TIME_FORMAT,
  NOT_SPECIFIED_LABEL,
} from '../../constant/common.const';
import { TOOLBAR_ACTIONS } from '../../constant/toolbar.const';
import { Comment, ProfileDetail } from '../../models/profile.model';
import { DisplayMobilePipe } from '../../pipes/display-mobile.pipe';
import { MobileUrlPipe } from '../../pipes/mobile-url.pipe';
import { CopyButton } from '../shared/copy-button/copy-button';
import { TimeAgoPipe } from '../../pipes/time-ago.pipe';
import { ConfirmService } from '../../services/confirm.service';
import { ProfileActionsService } from '../../services/profile-actions.service';
import { ProfilesService } from '../../services/profiles.service';
import { ViewportService } from '../../services/viewport.service';
import { ProfileAvatar } from '../shared/profile-avatar/profile-avatar';
import { ScoreRing } from '../shared/score-ring/score-ring';
import { StatusMenu } from '../shared/status-menu/status-menu';
import { ProfileFormFields } from './profile-form-fields/profile-form-fields';
import { createProfileForm } from './profile-form';

@Component({
  selector: 'app-profile',
  imports: [
    FormRoot,
    DatePipe,
    TimeAgoPipe,
    MobileUrlPipe,
    DisplayMobilePipe,
    CopyButton,
    ProfileAvatar,
    ScoreRing,
    BrnSheetContent,
    HlmBadge,
    HlmButton,
    HlmInput,
    ...HlmSheetImports,
    ...HlmFieldImports,
    ...HlmIconImports,
    ...HlmTabsImports,
    HlmSpinner,
    HlmSkeleton,
    ProfileFormFields,
    StatusMenu,
  ],
  templateUrl: './profile.html',
  providers: [
    provideIcons({
      lucidePlus,
      lucideTrash2,
      lucideCheck,
      lucideLoaderCircle,
      lucideCopy,
      lucidePhone,
      lucideMessageCircle,
      lucidePencil,
      lucideX,
    }),
  ],
})
export class Profile {
  protected readonly profileService = inject(ProfilesService);
  private readonly profileActions = inject(ProfileActionsService);
  private readonly errorHandler = inject(ErrorHandler);
  private readonly viewport = inject(ViewportService);
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly confirmService = inject(ConfirmService);
  readonly userActionType = computed(() => this.profileService.drawerState().actionType);
  readonly isOpened = computed(() => this.profileService.drawerState().isOpen);
  readonly isView = computed(() => this.userActionType() === TOOLBAR_ACTIONS.view);
  /** Phones get a bottom sheet for view/edit; desktop keeps the right-hand drawer. */
  readonly sheetSide = computed<'right' | 'bottom'>(() =>
    this.viewport.isMobile() ? 'bottom' : 'right',
  );
  readonly NOT_SPECIFIED = NOT_SPECIFIED_LABEL;
  readonly DATE_FORMAT = DISPLAY_DATE_FORMAT;
  readonly DATE_TIME_FORMAT = DISPLAY_DATE_TIME_FORMAT;
  readonly title = computed(() => (this.isView() ? 'View Profile' : 'Edit Profile'));
  readonly buttonLabel = 'Update Profile';

  private readonly shared = createProfileForm({
    isView: () => this.isView(),
    save: (profileData) => this.updateProfile(profileData),
    // Only an ID or number changed from the stored profile is checked, and never against itself.
    original: () => this.profileResource.value(),
    // The form model follows the loaded profile (a linkedSignal inside the form).
    source: () => this.profileResource.value(),
    findDuplicates: (criteria) =>
      this.profileService.findDuplicates({
        ...criteria,
        excludeId: this.profileService.drawerState().selectedProfileId,
      }),
    onDuplicate: () => this.onSubmitAttempt(),
  });
  readonly profileDetailForm = this.shared.profileDetailForm;
  readonly newComment = this.shared.newComment;
  readonly selectedProfileId = computed(() => this.profileService.drawerState().selectedProfileId);
  readonly profileStatusLabel = this.shared.profileStatusLabel;
  readonly profileStatusColor = this.shared.profileStatusColor;
  readonly zodiacLabel = this.shared.zodiacLabel;
  readonly starLabel = this.shared.starLabel;
  readonly locationLabel = this.shared.locationLabel;

  /** Mirrors a status change made from the header menu into the (read-only) view form. */
  onStatusChange(statusId: NonNullable<ProfileDetail['profileStatusId']>): void {
    this.shared.profileDetail.update((detail) => ({ ...detail, profileStatusId: statusId }));
  }

  /** Edit mode splits the form into two tabs; the form state is shared, so nothing is lost. */
  readonly editTab = linkedSignal<'open' | 'closed', 'details' | 'notes'>({
    source: this.isOpened,
    computation: () => 'details',
  });
  readonly noteCount = computed(() => this.profileDetailForm.comments().value().length);
  /** True when a Details field is invalid and its error is visible (touched). */
  readonly detailsHasError = computed(() => {
    const f = this.profileDetailForm;
    return [
      f.name,
      f.mobileNumber,
      f.matrimonyId,
      f.profileStatusId,
      f.zodiacSign,
      f.star,
      f.age,
      f.state,
      f.city,
    ].some((field) => field().touched() && field().invalid());
  });

  /** View-mode quick note (saved straight away, without entering edit mode). */
  readonly quickNote = linkedSignal<'open' | 'closed', string>({
    source: this.isOpened,
    computation: () => '',
  });
  readonly noteSaving = signal(false);
  private readonly quickNoteInput = viewChild<ElementRef<HTMLInputElement>>('quickNoteInput');

  readonly profileResource = resource({
    params: () => {
      const { actionType, selectedProfileId } = this.profileService.drawerState();
      return actionType === TOOLBAR_ACTIONS.view || actionType === TOOLBAR_ACTIONS.edit
        ? selectedProfileId
        : undefined;
    },
    loader: ({ params }) => this.profileService.getProfileById(params!),
  });

  constructor() {
    // Start from a blank form whenever the drawer closes, so nothing from a previous profile
    // reappears next time it opens. (The quick note and the tab reset themselves: they are
    // linkedSignals of the open state. Resetting the form is a side effect on the form's
    // touched/dirty state, so it stays an effect.)
    effect(() => {
      if (this.profileService.drawerState().isOpen === 'closed') {
        untracked(() => this.shared.resetForm());
      }
    });

    effect(() => {
      const profileDetail = this.profileResource.value();
      const profileError = this.profileResource.error();
      if (profileError) {
        toast.error('Failed to fetch profile');
        this.closeDrawer();
      } else if (this.profileResource.status() === 'resolved' && profileDetail === null) {
        // Deleted elsewhere (another tab/session) while the list was stale.
        toast.error('Profile not found');
        this.closeDrawer();
        this.profileService.reloadPage();
      }
    });
  }

  /** A Call or WhatsApp tap from the drawer counts as contact. */
  recordContact(): void {
    this.profileActions.recordContact(this.selectedProfileId());
  }

  closeDrawer(): void {
    this.profileService.closeDrawer();
  }

  /** True in edit mode once a field differs from the stored profile or a typed note is pending. */
  readonly hasUnsavedChanges = computed(() => {
    const saved = this.profileResource.value();
    if (this.isView() || !saved) {
      return false;
    }
    if (this.shared.newComment().trim()) {
      return true;
    }
    const current = this.shared.profileDetail();
    const fields = [
      'name',
      'mobileNumber',
      'matrimonyId',
      'profileStatusId',
      'zodiacSign',
      'star',
      'age',
      'state',
      'city',
    ] as const;
    if (fields.some((field) => (current[field] ?? null) !== (saved[field] ?? null))) {
      return true;
    }
    // Notes are replaced as objects when added or deleted, so identity is enough.
    const savedNotes = saved.comments ?? [];
    return (
      current.comments.length !== savedNotes.length ||
      current.comments.some((note, index) => note !== savedNotes[index])
    );
  });

  private discardPromptOpen = false;

  /** Closes the drawer, first asking whether to throw away unsaved edits. */
  async requestClose(): Promise<void> {
    if (!this.hasUnsavedChanges()) {
      this.closeDrawer();
      return;
    }
    if (this.discardPromptOpen) {
      return;
    }
    this.discardPromptOpen = true;
    try {
      const discard = await this.confirmService.confirm({
        // Explicit id: the drawer is itself a Brain dialog, and an auto-generated id can collide
        // with it ("Dialog with ID ... already exists"), which made this prompt silently fail.
        id: 'discard-profile-changes',
        title: 'Discard changes?',
        description: 'Your edits to this profile have not been saved and will be lost.',
        confirmLabel: 'Discard',
        destructive: true,
      });
      if (discard) {
        this.closeDrawer();
      }
    } finally {
      this.discardPromptOpen = false;
    }
  }

  /** Edit mode handles Esc itself (the sheet's own Esc close is off there, see profile.html). */
  onEscape(event: Event): void {
    if (this.isView()) {
      return;
    }
    // Handled here: if the same keydown kept bubbling, the overlay dispatcher would hand it to the
    // discard prompt we are about to open (now the topmost overlay) and dismiss it at once.
    event.stopPropagation();
    event.preventDefault();
    void this.requestClose();
  }

  addComment(): void {
    this.shared.addComment();
  }

  deleteComment(comment: Comment): void {
    this.shared.deleteComment(comment);
  }

  /**
   * Plain value binding (not ngModel): NgModel applies `disabled` asynchronously, which would
   * make the refocus after saving race with the re-enable.
   */
  onQuickNoteInput(event: Event): void {
    this.quickNote.set((event.target as HTMLInputElement).value);
  }

  onTabActivated(tab: string): void {
    this.editTab.set(tab === 'notes' ? 'notes' : 'details');
  }

  /** Appends a note from view mode via `ProfilesService.addNote` (arrayUnion). */
  async addQuickNote(): Promise<void> {
    const value = this.quickNote().trim();
    const id = this.profileService.drawerState().selectedProfileId;
    if (!value || !id || this.noteSaving()) {
      return;
    }
    this.noteSaving.set(true);
    try {
      const note = await this.profileService.addNote(id, value);
      this.shared.profileDetail.update((profile) => ({
        ...profile,
        comments: [...profile.comments, note],
      }));
      this.quickNote.set('');
      toast.success('Note added');
      this.profileService.refreshAfterWrite();
    } catch (error) {
      this.errorHandler.handleError(error);
      toast.error('Failed to add note');
    } finally {
      this.noteSaving.set(false);
      // The input is disabled while saving, which drops focus; give it back once enabled.
      afterNextRender(() => this.quickNoteInput()?.nativeElement.focus(), {
        injector: this.injector,
      });
    }
  }

  /**
   * Runs on every form submit attempt. If validation fails, show the Details tab (errors may
   * belong to a tab that is not visible) and focus the first invalid field.
   */
  onSubmitAttempt(): void {
    const first = this.profileDetailForm().errorSummary()[0];
    if (!first) {
      return;
    }
    this.editTab.set('details');
    afterNextRender(
      () => {
        // Through the DOM, not focusBoundControl(): that would focus a Spartan select's host
        // element, which is not focusable, so a select as the first invalid field got no focus.
        // Controls showing an error carry aria-invalid; they are in DOM order inside the drawer.
        this.document
          .querySelector<HTMLElement>('hlm-sheet-content [aria-invalid="true"]')
          ?.focus();
      },
      { injector: this.injector },
    );
  }

  private async updateProfile(profileData: Partial<ProfileDetail>): Promise<void> {
    return await this.profileService
      .updateProfile(this.profileService.drawerState().selectedProfileId!, profileData)
      .then(() => {
        toast.success('Profile updated successfully');
        this.profileService.refreshAfterWrite();
        this.closeDrawer();
      })
      .catch((error) => {
        this.errorHandler.handleError(error);
        toast.error('Failed to update profile');
      });
  }
}
