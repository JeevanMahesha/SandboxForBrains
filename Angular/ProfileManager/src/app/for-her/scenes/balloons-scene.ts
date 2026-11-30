import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { BALLOON_LINE, prefersReducedMotion } from '../for-her.constants';
import { ForHerContent } from '../for-her.model';
import { SkipAnyway } from './skip-anyway';

/** Balloon spots in the sky (classes spot-0 … spot-9 in the stylesheet). */
const MAX_WORDS = 10;

function shuffled(count: number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j] as number, order[i] as number];
  }
  return order;
}

/**
 * Scene 7: floating balloons, each carrying one word of a sentence from him. Popping a balloon
 * drops its word into place; once every word is there, Our space opens by itself. Nobody can
 * lose: every tap pops a balloon.
 */
@Component({
  selector: 'app-balloons-scene',
  imports: [SkipAnyway],
  templateUrl: './balloons-scene.html',
  styleUrl: './balloons-scene.css',
})
export class BalloonsScene {
  readonly content = input.required<ForHerContent>();
  readonly done = output<void>();

  protected readonly words = computed(() =>
    (this.content().balloonLine ?? BALLOON_LINE).split(/\s+/).filter(Boolean).slice(0, MAX_WORDS),
  );
  /** Balloon k (at spot k) carries word `order[k]`, so the words come out in a random order. */
  protected readonly order = computed(() => shuffled(this.words().length));
  /** Indexes of the words whose balloon has been popped. */
  protected readonly revealed = signal<ReadonlySet<number>>(new Set());
  protected readonly complete = computed(
    () => this.words().length > 0 && this.revealed().size === this.words().length,
  );
  protected readonly status = signal('');

  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected pop(word: number): void {
    if (this.revealed().has(word)) return;
    this.revealed.update((set) => new Set([...set, word]));
    if (this.complete()) {
      this.status.set(this.words().join(' '));
      this.timer = setTimeout(() => this.done.emit(), prefersReducedMotion() ? 1200 : 2800);
    } else {
      this.status.set(this.words()[word] ?? '');
    }
  }
}
