import { Component, computed, DestroyRef, inject, output, signal } from '@angular/core';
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
 * Scene 3: tap the stars in order and they join into a heart, which opens the letter. Nobody can
 * lose: a wrong tap only wiggles the star.
 */
@Component({
  selector: 'app-stars-scene',
  imports: [SkipAnyway],
  templateUrl: './stars-scene.html',
  styleUrl: './stars-scene.css',
})
export class StarsScene {
  readonly done = output<void>();

  protected readonly stars = STARS;
  /** How many stars are joined so far; the next one to tap has this index. */
  protected readonly next = signal(0);
  protected readonly wrong = signal<number | null>(null);
  protected readonly complete = computed(() => this.next() === STAR_COUNT);
  protected readonly lines = computed(() => {
    const joined = this.next();
    const segments = Array.from({ length: Math.max(0, joined - 1) }, (_, i) => ({
      from: STARS[i]!,
      to: STARS[i + 1]!,
    }));
    // The last star closes the heart.
    return joined === STAR_COUNT
      ? [...segments, { from: STARS[STAR_COUNT - 1]!, to: STARS[0]! }]
      : segments;
  });
  protected readonly announcement = computed(() =>
    this.complete()
      ? 'The stars made a heart. Unlocked.'
      : `${this.next()} of ${STAR_COUNT} joined.`,
  );

  private readonly timers: ReturnType<typeof setTimeout>[] = [];

  constructor() {
    inject(DestroyRef).onDestroy(() => this.timers.forEach(clearTimeout));
  }

  protected tap(index: number): void {
    if (this.complete()) return;
    if (index !== this.next()) {
      this.wrong.set(index);
      this.timers.push(setTimeout(() => this.wrong.set(null), 300));
      return;
    }
    this.next.update((n) => n + 1);
    if (this.complete()) {
      this.timers.push(setTimeout(() => this.done.emit(), prefersReducedMotion() ? 600 : 2200));
    }
  }
}
