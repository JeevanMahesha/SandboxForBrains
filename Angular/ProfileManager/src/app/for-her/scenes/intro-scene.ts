import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import {
  INTRO_REDUCED_SECONDS,
  INTRO_SECONDS,
  INTRO_STEPS,
  prefersReducedMotion,
} from '../for-her.constants';

const TICK_MS = 100;
const HEART =
  'M50 85 C10 55 0 35 0 22 C0 8 12 0 25 0 C36 0 45 6 50 14 C55 6 64 0 75 0 ' +
  'C88 0 100 8 100 22 C100 35 90 55 50 85 Z';

/**
 * Scene 0, the intro before the envelope: rose curtains, a heart slowly filling and a list of lines
 * that tick off one by one. At 100% the curtains part; `reveal` fires when the greeting behind may
 * rise in and `finished` once the curtains are gone. With reduced motion it is a short fade.
 */
@Component({
  selector: 'app-intro-scene',
  templateUrl: './intro-scene.html',
  styleUrl: './intro-scene.css',
})
export class IntroScene {
  readonly name = input.required<string>();
  /** The admin preview may skip it; she never can on her first visit. */
  readonly skippable = input(false);
  readonly reveal = output<void>();
  readonly finished = output<void>();

  protected readonly heart = HEART;
  protected readonly steps = INTRO_STEPS.map(([, text]) => text);
  private readonly reduced = prefersReducedMotion();
  private readonly seconds = this.reduced ? INTRO_REDUCED_SECONDS : INTRO_SECONDS;

  private readonly elapsed = signal(0);
  protected readonly opening = signal(false);
  protected readonly progress = computed(() => Math.min(1, this.elapsed() / this.seconds));
  protected readonly percent = computed(() => Math.floor(this.progress() * 100));
  /** The liquid rises from below the heart (y 90) to just over its top. */
  protected readonly liquidTransform = computed(() => `translate(0 ${90 - this.progress() * 96})`);
  /** Index of the line in progress; every earlier one is done. All done at 100%. */
  protected readonly current = computed(() => {
    if (this.progress() >= 1) return this.steps.length;
    if (this.reduced) return Math.floor(this.progress() * this.steps.length);
    const t = this.elapsed();
    return INTRO_STEPS.reduce((at, [from], i) => (t >= from ? i : at), 0);
  });
  protected readonly note = computed(() => {
    const p = this.progress();
    return p > 0.92 ? 'One more second…' : p > 0.7 ? 'Almost there…' : 'Good things take a moment.';
  });
  protected readonly status = computed(
    () => this.steps[Math.min(this.current(), this.steps.length - 1)] ?? '',
  );

  private readonly ticker = setInterval(() => {
    this.elapsed.update((t) => t + TICK_MS / 1000);
    if (this.progress() >= 1) this.complete();
  }, TICK_MS);
  private readonly timers: ReturnType<typeof setTimeout>[] = [];
  private ended = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      clearInterval(this.ticker);
      this.timers.forEach(clearTimeout);
    });
  }

  protected skip(): void {
    this.elapsed.set(this.seconds);
    this.complete();
  }

  /** The card fades, the curtains part, the greeting rises in, then the intro goes away. */
  private complete(): void {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.ticker);
    const later = (ms: number, action: () => void) => this.timers.push(setTimeout(action, ms));
    later(600, () => this.opening.set(true));
    later(this.reduced ? 700 : 1500, () => this.reveal.emit());
    later(this.reduced ? 800 : 2400, () => this.finished.emit());
  }
}
