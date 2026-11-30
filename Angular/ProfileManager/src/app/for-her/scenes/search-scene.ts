import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { ForHerContent } from '../for-her.model';
import { prefersReducedMotion } from '../for-her.constants';

type CardState = 'idle' | 'pending' | 'gone';
type Phase = 'searching' | 'shortlisted' | 'accepted' | 'forever';

const MAX_CARDS = 12;
/** The ring counts up to the top star-match score before it turns into ∞. */
const RING_MAX = 36;
const RING_COUNT_MS = 1800;

/**
 * Scene 2: the list of profiles shrinks to one, hers, and plays out by itself: the ring fills, the
 * status goes Shortlisted → Accepted → Forever ♥ and the ring turns into ∞. The cards are anonymous:
 * no name or detail of any real profile shows.
 */
@Component({
  selector: 'app-search-scene',
  templateUrl: './search-scene.html',
  styleUrl: './search-scene.css',
})
export class SearchScene {
  readonly content = input.required<ForHerContent>();
  readonly done = output<void>();

  protected readonly phase = signal<Phase>('searching');
  protected readonly remaining = signal(0);
  protected readonly cards = signal<CardState[]>([]);
  protected readonly ringFull = signal(false);
  protected readonly ringValue = signal(0);
  private destroyed = false;
  private readonly timers: ReturnType<typeof setTimeout | typeof setInterval>[] = [];

  protected readonly title = computed(() =>
    this.phase() === 'searching' ? 'This is where I looked.' : 'Out of all of them…',
  );
  protected readonly statusLabel = computed(() => {
    switch (this.phase()) {
      case 'accepted':
        return 'Accepted';
      case 'forever':
        return 'Forever ♥';
      default:
        return 'Shortlisted';
    }
  });
  protected readonly dashOffset = computed(() => (this.ringFull() ? 0 : 283));
  protected readonly announcement = computed(() => {
    switch (this.phase()) {
      case 'shortlisted':
        return 'Out of all of them, one profile is left: yours.';
      case 'forever':
        return 'Status: Forever.';
      default:
        return '';
    }
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.timers.forEach((t) => clearTimeout(t));
    });
    // Runs once; the input is already set when the first microtask runs.
    queueMicrotask(() => void this.play());
  }

  /** Same timing as the mock: the cards go one by one, then her card plays out on its own. */
  private async play(): Promise<void> {
    const total = Math.max(1, this.content().searchedCount);
    const count = Math.min(total, MAX_CARDS);
    const reduced = prefersReducedMotion();
    const wait = (ms: number) => this.sleep(reduced ? 0 : ms);
    this.remaining.set(total);
    this.cards.set(Array.from({ length: count }, () => 'idle' as CardState));

    await wait(1200);
    for (let i = 0; i < count && !this.destroyed; i++) {
      this.setCard(i, 'pending');
      await wait(300);
      this.setCard(i, 'gone');
      this.remaining.set(i === count - 1 ? 1 : total - Math.round(((i + 1) / count) * (total - 1)));
      await wait(20);
    }
    await wait(900);
    if (this.destroyed) return;
    this.remaining.set(1);
    this.phase.set('shortlisted');

    await wait(900);
    this.ringFull.set(true);
    this.countRing(reduced);
    await wait(1100);
    if (this.destroyed) return;
    this.phase.set('accepted');
    await wait(1000);
    if (!this.destroyed) this.phase.set('forever');
  }

  private setCard(index: number, state: CardState): void {
    this.cards.update((cards) => cards.map((s, j) => (j === index ? state : s)));
  }

  /** 0 → 36 while the ring fills. */
  private countRing(reduced: boolean): void {
    if (reduced) {
      this.ringValue.set(RING_MAX);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => {
      const p = Math.min(1, (Date.now() - started) / RING_COUNT_MS);
      this.ringValue.set(Math.round(p * RING_MAX));
      if (p >= 1) clearInterval(timer);
    }, 50);
    this.timers.push(timer);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => this.timers.push(setTimeout(resolve, ms)));
  }
}
