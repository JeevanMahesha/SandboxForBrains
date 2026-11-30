import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { ForHerContent } from '../for-her.model';
import { prefersReducedMotion } from '../for-her.constants';

/** Scene 1: a sealed envelope. Tapping the seal opens it and moves on. */
@Component({
  selector: 'app-welcome-scene',
  templateUrl: './welcome-scene.html',
  styleUrl: './welcome-scene.css',
})
export class WelcomeScene {
  readonly content = input.required<ForHerContent>();
  readonly done = output<void>();

  protected readonly open = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected openIt(): void {
    if (this.open()) return;
    this.open.set(true);
    this.timer = setTimeout(() => this.done.emit(), prefersReducedMotion() ? 0 : 1500);
  }
}
