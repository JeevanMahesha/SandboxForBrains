import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { ProfileActionsService } from '../../../services/profile-actions.service';
import { PendingDeleteState, ProfilesService } from '../../../services/profiles.service';

/**
 * The bottom strip of a card whose delete is waiting for its undo window to end: the seconds
 * left, an Undo button and a bar that drains along the card's bottom edge. It covers the card's
 * own footer, so the card keeps its size and the grid does not jump.
 */
@Component({
  selector: 'app-pending-delete',
  imports: [HlmButton],
  template: `
    @if (state().phase === 'counting') {
      <span class="text-muted-foreground flex-1 text-sm" aria-hidden="true">
        Deleting in <span data-pending-seconds>{{ seconds() }}</span>s
      </span>
      <button
        #undoButton
        type="button"
        hlmBtn
        variant="outline"
        size="sm"
        [attr.aria-label]="'Undo delete of ' + name()"
        (click)="undo()"
      >
        Undo
      </button>
    } @else {
      <span class="text-muted-foreground flex-1 text-sm" aria-hidden="true">Deleting…</span>
    }
    <!-- Filled after render so the (already present) live region is announced once, not every second. -->
    <span class="sr-only" role="status">{{ announcement() }}</span>
    <span class="bg-border absolute inset-x-0 bottom-0 h-1 overflow-hidden" aria-hidden="true">
      <span
        class="delete-drain bg-destructive block h-full"
        [style.animation-delay.ms]="-elapsedMs()"
      ></span>
    </span>
  `,
  host: {
    'data-pending-delete': '',
    class:
      'bg-popover border-border absolute inset-x-0 bottom-0 z-20 flex items-center gap-3 border-t px-4 pt-3 pb-4',
  },
})
export class PendingDelete {
  private readonly actions = inject(ProfileActionsService);
  private readonly undoButton = viewChild<ElementRef<HTMLButtonElement>>('undoButton');

  readonly profileId = input.required<string | number | undefined>();
  readonly name = input.required<string>();
  readonly state = input.required<PendingDeleteState>();

  protected readonly announcement = signal('');
  private readonly now = signal(Date.now());
  protected readonly seconds = computed(() =>
    Math.max(0, Math.ceil((this.state().endsAt - this.now()) / 1000)),
  );
  /** How much of the window had already passed when this card was drawn (the bar resumes there). */
  protected readonly elapsedMs = signal(0);

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 250);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    afterNextRender(() => {
      this.elapsedMs.set(
        Math.max(0, ProfilesService.DELETE_UNDO_MS - (this.state().endsAt - Date.now())),
      );
      this.announcement.set(
        `Deleting ${this.name()} in ${ProfilesService.DELETE_UNDO_MS / 1000} seconds. Undo is available.`,
      );
      // The Delete button the user just pressed is gone: keyboard focus continues on Undo.
      if (this.actions.consumeUndoFocusRequest(String(this.profileId() ?? ''))) {
        this.undoButton()?.nativeElement.focus();
      }
    });
  }

  protected undo(): void {
    this.actions.undoDelete(String(this.profileId() ?? ''));
  }
}
