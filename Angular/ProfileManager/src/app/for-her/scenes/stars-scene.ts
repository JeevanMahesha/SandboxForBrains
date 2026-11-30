import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  output,
  signal,
  viewChildren,
} from '@angular/core';
import { prefersReducedMotion } from '../for-her.constants';
import { SkipAnyway } from './skip-anyway';

const STAR_COUNT = 10;

/** Ten points around a heart (the classic parametric curve), in a 100 x 100 box. */
const STARS = Array.from({ length: STAR_COUNT }, (_, i) => {
  const t = (i / STAR_COUNT) * 2 * Math.PI;
  const x = 16 * Math.sin(t) ** 3;
  const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
  return { x: Math.round((50 + x * 2.5) * 10) / 10, y: Math.round((42 - y * 2.4) * 10) / 10 };
});

/**
 * Scene 3: one star at a time. Only the star to tap is shown; tapping it makes the next one appear
 * somewhere else in the sky, so she has no idea what they draw until the last one, when the lines
 * join them into a heart and the letter opens. Nobody can lose: there is only ever one star to tap.
 */
@Component({
  selector: 'app-stars-scene',
  imports: [SkipAnyway],
  templateUrl: './stars-scene.html',
  styleUrl: './stars-scene.css',
})
export class StarsScene {
  private readonly injector = inject(Injector);
  readonly done = output<void>();

  protected readonly stars = STARS;
  /** How many stars are joined so far; the next one to tap has this index. */
  protected readonly next = signal(0);
  protected readonly complete = computed(() => this.next() === STAR_COUNT);
  /** Tapped stars plus the one to tap now; the rest are not drawn at all. */
  protected readonly visible = computed(() =>
    STARS.slice(0, Math.min(this.next() + 1, STAR_COUNT)),
  );
  /** The heart's outline, drawn only once every star is tapped (no clue before that). */
  protected readonly lines = computed(() =>
    this.complete()
      ? STARS.map((from, i) => ({ from, to: STARS[(i + 1) % STAR_COUNT] ?? from }))
      : [],
  );
  protected readonly announcement = computed(() =>
    this.complete()
      ? 'The stars made a heart. Unlocked.'
      : `Star ${this.next() + 1} of ${STAR_COUNT} is twinkling.`,
  );

  private readonly starElements = viewChildren<ElementRef<SVGGElement>>('star');
  private readonly timers: ReturnType<typeof setTimeout>[] = [];

  constructor() {
    inject(DestroyRef).onDestroy(() => this.timers.forEach(clearTimeout));
  }

  /** `fromKeyboard`: move focus to the star that just appeared, so Enter can keep going. */
  protected tap(index: number, fromKeyboard = false): void {
    if (this.complete() || index !== this.next()) return;
    this.next.update((n) => n + 1);
    if (this.complete()) {
      this.timers.push(setTimeout(() => this.done.emit(), prefersReducedMotion() ? 600 : 2400));
    } else if (fromKeyboard) {
      afterNextRender(() => this.starElements()[this.next()]?.nativeElement.focus(), {
        injector: this.injector,
      });
    }
  }
}
