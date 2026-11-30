import { Component, computed, DestroyRef, inject, output, signal } from '@angular/core';
import { PAIR_SYMBOLS, prefersReducedMotion } from '../for-her.constants';
import { SkipAnyway } from './skip-anyway';

interface PairCard {
  /** Index of the pair this card belongs to. */
  pair: number;
  symbol: string;
}

function shuffled(): PairCard[] {
  const cards = PAIR_SYMBOLS.flatMap((symbol, pair) => [
    { pair, symbol },
    { pair, symbol },
  ]);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]] as [PairCard, PairCard];
  }
  return cards;
}

/**
 * Scene 5: a memory match. Flip two cards; a match stays open, a mismatch flips back. Finding every
 * pair opens the promises by itself. Nobody can lose: there is no limit on moves.
 */
@Component({
  selector: 'app-pairs-scene',
  imports: [SkipAnyway],
  templateUrl: './pairs-scene.html',
  styleUrl: './pairs-scene.css',
})
export class PairsScene {
  readonly done = output<void>();

  protected readonly cards = shuffled();
  /** Indexes currently face up but not matched yet (at most two). */
  protected readonly faceUp = signal<number[]>([]);
  protected readonly matched = signal<ReadonlySet<number>>(new Set());
  protected readonly moves = signal(0);
  protected readonly pairsFound = computed(() => this.matched().size / 2);
  protected readonly complete = computed(() => this.matched().size === this.cards.length);

  private readonly timers: ReturnType<typeof setTimeout>[] = [];

  constructor() {
    inject(DestroyRef).onDestroy(() => this.timers.forEach(clearTimeout));
  }

  protected isUp(index: number): boolean {
    return this.faceUp().includes(index) || this.matched().has(index);
  }

  protected label(index: number): string {
    const position = `Card ${index + 1}`;
    return this.isUp(index)
      ? `${position}: ${this.cards[index]?.symbol}`
      : `${position}, face down`;
  }

  protected flip(index: number): void {
    const up = this.faceUp();
    // Ignore taps on open cards and while a mismatch is still showing.
    if (this.isUp(index) || up.length === 2) return;
    this.faceUp.set([...up, index]);
    if (up.length === 0) return;

    this.moves.update((n) => n + 1);
    const first = up[0] as number;
    if (this.cards[first]?.pair === this.cards[index]?.pair) {
      this.matched.update((set) => new Set([...set, first, index]));
      this.faceUp.set([]);
      if (this.complete()) {
        this.timers.push(setTimeout(() => this.done.emit(), prefersReducedMotion() ? 600 : 1600));
      }
    } else {
      this.timers.push(setTimeout(() => this.faceUp.set([]), 800));
    }
  }
}
