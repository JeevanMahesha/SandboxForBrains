import { Service, inject, signal } from '@angular/core';
import { toast } from '@spartan-ng/brain/sonner';
import { ToolbarAction } from '../models/toolbar.model';
import { PendingDeleteState, ProfilesService } from './profiles.service';

/**
 * What the user can do to a profile from the list or the drawer, with the prompts and toasts that
 * go with it. `ProfilesService` stays Firestore and state only; this is the UI side of it.
 */
@Service()
export class ProfileActionsService {
  private readonly profiles = inject(ProfilesService);
  /** The toast of each pending delete, so Undo on the card can close it. */
  private readonly pendingToasts = new Map<string, string | number>();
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
   * list as a pending delete (with its own Undo) and a toast offers the same Undo, which still
   * works if the user pages or filters away from the card.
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
    const toastId = toast.success(
      target ? `Deleted ${target.name} (${target.matrimonyId})` : 'Profile deleted',
      {
        duration: ProfilesService.DELETE_UNDO_MS,
        action: { label: 'Undo', onClick: () => this.undoDelete(id) },
      },
    );
    this.pendingToasts.set(id, toastId);
  }

  /** Undo from the card or the toast: cancels the delete and closes the toast. */
  undoDelete(id: string): void {
    if (!this.profiles.undoDelete(id)) {
      return;
    }
    const toastId = this.pendingToasts.get(id);
    this.pendingToasts.delete(id);
    if (toastId !== undefined) {
      toast.dismiss(toastId);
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

  copyToClipboard(value: string | null | undefined, label: string): void {
    if (!value) return;
    navigator.clipboard.writeText(value).then(
      () => {
        toast.success(`${label} copied to clipboard!`);
      },
      () => {
        toast.error(`Failed to copy ${label.toLowerCase()}`);
      },
    );
  }
}
