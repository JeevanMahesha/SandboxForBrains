import { FlexibleConnectedPositionStrategyOrigin } from '@angular/cdk/overlay';
import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, input, output } from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import {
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
import { BrnDialogState } from '@spartan-ng/brain/dialog';
import { HlmIconImports } from '@spartan-ng/helm/icon';
import { HlmPopoverImports } from '@spartan-ng/helm/popover';
import { HlmSheetImports } from '@spartan-ng/helm/sheet';
import { STAR_SCORES, ZODIAC_LIST, ZodiacKey } from '../../constant/common.const';
import { ZodiacColorPipe } from '../../pipes/zodiac-color.pipe';
import { ZodiacIconPipe } from '../../pipes/zodiac-icon.pipe';
import { ZodiacLabelPipe } from '../../pipes/zodiac-label.pipe';
import { ViewportService } from '../../services/viewport.service';

interface StarWithSigns {
  star: string;
  signs: ZodiacKey[];
}

interface StarScoreGroup {
  score: number;
  stars: StarWithSigns[];
}

/**
 * The zodiac signs a star falls in, in zodiac order. Nine stars span two signs (Krittika is in
 * both Mesham and Rishabam), so this is a list, not a single sign.
 */
function signsOfStar(star: string): ZodiacKey[] {
  return (Object.entries(ZODIAC_LIST) as [ZodiacKey, (typeof ZODIAC_LIST)[ZodiacKey]][])
    .filter(([, zodiac]) => (zodiac.stars as readonly string[]).includes(star))
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([key]) => key);
}

@Component({
  selector: 'app-star-match',
  imports: [
    NgTemplateOutlet,
    ZodiacColorPipe,
    ZodiacIconPipe,
    ZodiacLabelPipe,
    ...HlmIconImports,
    ...HlmPopoverImports,
    ...HlmSheetImports,
  ],
  templateUrl: './star-match.html',
  providers: [
    provideIcons({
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
export class StarMatch {
  protected readonly viewport = inject(ViewportService);
  readonly togglePopover = input.required<BrnDialogState>();
  readonly attachTo = input<FlexibleConnectedPositionStrategyOrigin>();
  readonly starMatchHidden = output<void>();

  /**
   * Stars grouped by their score, highest score first (the stars keep their list order), each with
   * the zodiac sign(s) it falls in.
   */
  readonly starGroups: StarScoreGroup[] = [
    ...Object.entries(STAR_SCORES).reduce((groups, [star, score]) => {
      groups.set(score, [...(groups.get(score) ?? []), { star, signs: signsOfStar(star) }]);
      return groups;
    }, new Map<number, StarWithSigns[]>()),
  ]
    .map(([score, stars]) => ({ score, stars }))
    .sort((a, b) => b.score - a.score);
}
