import { ErrorHandler, Service, inject, signal } from '@angular/core';
import { toast } from '@spartan-ng/brain/sonner';
import { NEXT_STATUS, PROFILE_STATUS, ProfileStatusKey } from '../constant/common.const';
import { ToolbarAction } from '../models/toolbar.model';
import { PendingDeleteState, ProfilesService } from './profiles.service';

/**
 * What the user can do to a profile from the list or the drawer, with the prompts and toasts that
 * go with it. `ProfilesService` stays Firestore and state only; this is the UI side of it.
 */
@Service()
export class ProfileActionsService {
  private readonly profiles = inject(ProfilesService);
  private readonly errorHandler = inject(ErrorHandler);
  private readonly writableUndoFocusRequest = signal<string | null>(null);

  /** `view` and `edit` open the drawer; `delete` deletes at once, with a short Undo. */
  userActionEvent(userActionType: ToolbarAction, profileId: string | null): void {
    if (userActionType === 'delete') {
      if (profileId) {
        this.deleteProfile(profileId);
      }
      return;
    }
    this.profiles.openDrawer(userActionType, profileId);
  }

  /**
   * Deletes with no confirmation prompt: the Undo window is the safeguard. The card stays in the
   * list as a pending delete with its own Undo (announced to screen readers by its live region).
   */
  deleteProfile(id: string): void {
    const target = this.profiles.findLoadedProfile(id);
    const scheduled = this.profiles.scheduleDelete(id, target, () =>
      toast.error('Failed to delete profile'),
    );
    if (!scheduled) {
      return;
    }
    // The Delete button the user pressed is replaced by the card's Undo: send keyboard focus there.
    this.writableUndoFocusRequest.set(id);
  }

  /** Undo from the card: cancels the delete. */
  undoDelete(id: string): void {
    if (!this.profiles.undoDelete(id)) {
      return;
    }
    toast.success('Profile restored');
  }

  /** The pending-delete state of a card, or undefined when it is not being deleted. */
  pendingDelete(id: string | number | null | undefined): PendingDeleteState | undefined {
    return id == null ? undefined : this.profiles.pendingDeleteStates().get(String(id));
  }

  /** Marks the focus request as handled (the card's Undo button took focus). */
  consumeUndoFocusRequest(id: string): boolean {
    if (this.writableUndoFocusRequest() !== id) {
      return false;
    }
    this.writableUndoFocusRequest.set(null);
    return true;
  }

  /**
   * Copies an ID or a number in one click and says so: "ID copied · KM-20431". Resolves true when
   * it worked, so the button can show its tick.
   */
  async copy(value: string | null | undefined, what: 'ID' | 'Number'): Promise<boolean> {
    if (!value) return false;
    try {
      await navigator.clipboard.writeText(value);
    } catch (error) {
      this.errorHandler.handleError(error);
      toast.error(`Could not copy the ${what === 'ID' ? 'ID' : 'number'}`);
      return false;
    }
    toast.success(`${what} copied`, { description: value });
    return true;
  }

  /** A call or WhatsApp tap: counts as contact for "waiting longest" (never blocks the link). */
  recordContact(id: string | number | null | undefined): void {
    if (id != null) void this.profiles.recordContact(String(id));
  }

  /** The "Move to ..." target for a status, or undefined for a finished one. */
  nextStatus(statusId: ProfileStatusKey | null | undefined): ProfileStatusKey | undefined {
    return statusId ? NEXT_STATUS[statusId] : undefined;
  }

  /**
   * A card's one-click "Move to ...": the same optimistic status change as the status pill, with
   * Undo in the toast.
   */
  async moveToNextStatus(id: string, current: ProfileStatusKey): Promise<void> {
    const next = this.nextStatus(current);
    if (!next) return;
    try {
      await this.profiles.updateProfileStatus(id, next);
    } catch (error) {
      this.errorHandler.handleError(error);
      toast.error('Failed to update status');
      return;
    }
    toast.success(`Moved to ${PROFILE_STATUS[next]}`, {
      duration: 6000,
      action: { label: 'Undo', onClick: () => void this.undoMove(id, current) },
    });
  }

  private async undoMove(id: string, previous: ProfileStatusKey): Promise<void> {
    try {
      await this.profiles.updateProfileStatus(id, previous);
      toast.success(`Status restored to ${PROFILE_STATUS[previous]}`);
    } catch (error) {
      this.errorHandler.handleError(error);
      toast.error('Failed to undo status change');
    }
  }
}
