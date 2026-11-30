import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { ForHerContent } from '../for-her.model';
import { prefersReducedMotion } from '../for-her.constants';

/** Scene 4: the letter writes itself out. Tapping the paper (or the link) shows all of it. */
@Component({
  selector: 'app-letter-scene',
  templateUrl: './letter-scene.html',
  styleUrl: './letter-scene.css',
})
export class LetterScene {
  readonly content = input.required<ForHerContent>();
  readonly done = output<void>();

  protected readonly fullText = computed(() => (this.content().letter ?? []).join('\n\n'));
  private readonly shown = signal(prefersReducedMotion() ? Number.MAX_SAFE_INTEGER : 0);
  protected readonly typed = computed(() => this.fullText().slice(0, this.shown()));
  protected readonly finished = computed(() => this.shown() >= this.fullText().length);
  private readonly timer = setInterval(() => {
    this.shown.update((n) => n + 2);
    if (this.finished()) clearInterval(this.timer);
  }, 35);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearInterval(this.timer));
  }

  protected showAll(): void {
    this.shown.set(Number.MAX_SAFE_INTEGER);
    clearInterval(this.timer);
  }
}
