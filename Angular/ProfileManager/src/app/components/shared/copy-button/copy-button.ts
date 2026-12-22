import { booleanAttribute, Component, computed, inject, input, signal } from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideCopy, lucideHash, lucideSmartphone } from '@ng-icons/lucide';
import { ButtonVariants, HlmButton } from '@spartan-ng/helm/button';
import { HlmIconImports } from '@spartan-ng/helm/icon';
import { ProfileActionsService } from '../../../services/profile-actions.service';

/** How long the copy icon stays a tick after a copy. */
const COPIED_MS = 1500;

/**
 * One-click copy of a profile's ID or number (mockups/ux-decisions.md, decisions 10-11): shows the
 * value, copies `value` on click, then swaps its copy icon for a tick and a toast confirms.
 */
@Component({
  selector: 'app-copy-button',
  imports: [HlmButton, ...HlmIconImports],
  template: `
    <button
      type="button"
      hlmBtn
      variant="outline"
      class="w-full min-w-0 justify-start max-md:h-11"
      [size]="size()"
      [attr.aria-label]="ariaLabel()"
      (click)="copy()"
    >
      @if (!compact()) {
        <ng-icon
          hlm
          size="sm"
          class="text-muted-foreground"
          [name]="what() === 'ID' ? 'lucideHash' : 'lucideSmartphone'"
        />
      }
      <span class="min-w-0 truncate tabular-nums" [class.font-mono]="what() === 'ID'">{{
        text() || value()
      }}</span>
      <ng-icon
        hlm
        size="sm"
        class="ml-auto"
        [class.text-success]="copied()"
        [class.text-muted-foreground]="!copied()"
        [name]="copied() ? 'lucideCheck' : 'lucideCopy'"
      />
    </button>
  `,
  providers: [provideIcons({ lucideCheck, lucideCopy, lucideHash, lucideSmartphone })],
  host: { class: 'flex min-w-0' },
})
export class CopyButton {
  private readonly profileActions = inject(ProfileActionsService);

  /** What is copied: the Matrimony ID, or the stored "+91…" number. */
  readonly value = input.required<string>();
  readonly what = input.required<'ID' | 'Number'>();
  /** What is shown, when it differs from `value` (a number is shown without "+91"). */
  readonly text = input<string>('');
  /** Whose ID or number, for the accessible name ("Copy ID of Kavya Menon"). */
  readonly profileName = input<string>('');
  readonly size = input<ButtonVariants['size']>('sm');
  /**
   * Leaves out the leading # / phone icon, for narrow rows (desktop cards, three or four a row),
   * so an ID and a number fit in full next to Call and WhatsApp. The copy / tick icon stays.
   */
  readonly compact = input(false, { transform: booleanAttribute });

  protected readonly copied = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;

  protected readonly ariaLabel = computed(() => {
    const thing = this.what() === 'ID' ? 'ID' : 'number';
    const whose = this.profileName() ? ` of ${this.profileName()}` : '';
    return `Copy ${thing}${whose}, ${this.text() || this.value()}`;
  });

  protected async copy(): Promise<void> {
    if (!(await this.profileActions.copy(this.value(), this.what()))) return;
    clearTimeout(this.timer);
    this.copied.set(true);
    this.timer = setTimeout(() => this.copied.set(false), COPIED_MS);
  }
}
