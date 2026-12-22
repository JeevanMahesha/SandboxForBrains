import { Component, computed, input } from '@angular/core';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmIconImports } from '@spartan-ng/helm/icon';
import { HlmTooltipImports } from '@spartan-ng/helm/tooltip';
import { provideIcons } from '@ng-icons/core';
import { lucideStar } from '@ng-icons/lucide';

let nextId = 0;

/**
 * The star match score as a small "☆ 6/10" badge, for cards (the calm look, decision 1). The
 * drawer and the wizard keep the larger `ScoreRing`. Same accessible name as the ring.
 */
@Component({
  selector: 'app-score-badge',
  imports: [HlmBadge, ...HlmIconImports, ...HlmTooltipImports],
  template: `
    <span
      hlmBadge
      variant="outline"
      role="img"
      class="tabular-nums"
      [hlmTooltip]="explanation"
      [attr.aria-label]="label()"
      [attr.aria-describedby]="descriptionId"
    >
      <ng-icon hlm name="lucideStar" size="xs" class="text-amber-500" aria-hidden="true" />
      {{ text() }}
    </span>
    <!-- The tooltip text, also readable by keyboard and screen-reader users (not hover-only) -->
    <span class="sr-only" [id]="descriptionId">{{ explanation }}</span>
  `,
  providers: [provideIcons({ lucideStar })],
  host: { class: 'inline-flex shrink-0' },
})
export class ScoreBadge {
  readonly score = input<number | null>(null);

  protected readonly explanation =
    "Compatibility score between the couple's star signs. Higher is better.";
  protected readonly descriptionId = `score-badge-help-${nextId++}`;

  protected readonly label = computed(() => {
    const score = this.score();
    return score === null ? 'Star match score not specified' : `Star match score ${score} of 10`;
  });
  protected readonly text = computed(() => {
    const score = this.score();
    return score === null ? '–' : `${score}/10`;
  });
}
