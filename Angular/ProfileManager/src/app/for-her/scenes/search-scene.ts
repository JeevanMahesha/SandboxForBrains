import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { ForHerContent } from '../for-her.model';
import { prefersReducedMotion } from '../for-her.constants';

type CardState = 'idle' | 'pending' | 'gone';
type Phase = 'searching' | 'shortlisted' | 'accepted' | 'forever';

const MAX_CARDS = 15;

/**
 * Scene 2: the list of profiles shrinks to one, hers. She accepts it herself, which turns the
 * status into "Forever ♥". The cards are anonymous: no name or detail of any real profile shows.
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
  private destroyed = false;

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
  protected readonly dashOffset = computed(() => {
    const filled = { searching: 0, shortlisted: 0.35, accepted: 0.7, forever: 1 }[this.phase()];
    return 283 * (1 - filled);
  });
  protected readonly announcement = computed(() => {
    switch (this.phase()) {
      case 'shortlisted':
        return 'Only one profile is left: yours.';
      case 'forever':
        return 'Status: Forever.';
      default:
        return '';
    }
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    // Runs once; the input is already set when the first microtask runs.
    queueMicrotask(() => void this.play());
  }

  protected accept(): void {
    void this.finish();
  }

  private async play(): Promise<void> {
    const total = Math.max(1, this.content().searchedCount);
    const count = Math.min(total, MAX_CARDS);
    this.remaining.set(total);
    this.cards.set(Array.from({ length: count }, () => 'idle' as CardState));
    const reduced = prefersReducedMotion();
    await this.sleep(reduced ? 0 : 800);
    for (let i = 0; i < count && !this.destroyed; i++) {
      this.cards.update((cards) => cards.map((s, j) => (j === i ? 'pending' : s)));
      await this.sleep(reduced ? 0 : 180);
      this.cards.update((cards) => cards.map((s, j) => (j === i ? 'gone' : s)));
      this.remaining.set(total - Math.round(((i + 1) / count) * (total - 1)));
      await this.sleep(reduced ? 0 : 160);
    }
    if (this.destroyed) return;
    this.remaining.set(1);
    this.phase.set('shortlisted');
  }

  private async finish(): Promise<void> {
    const reduced = prefersReducedMotion();
    this.phase.set('accepted');
    await this.sleep(reduced ? 0 : 1000);
    if (!this.destroyed) this.phase.set('forever');
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
