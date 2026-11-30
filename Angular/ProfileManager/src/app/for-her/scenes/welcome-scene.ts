import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { ForHerContent } from '../for-her.model';
import { prefersReducedMotion } from '../for-her.constants';
import { IntroScene } from './intro-scene';

/**
 * Scene 1: the intro plays first (scene 0, about 18 s), then a sealed envelope. Tapping the seal
 * opens it and moves on.
 */
@Component({
  selector: 'app-welcome-scene',
  imports: [IntroScene],
  templateUrl: './welcome-scene.html',
  styleUrl: './welcome-scene.css',
})
export class WelcomeScene {
  readonly content = input.required<ForHerContent>();
  /** True in the admin preview, where the intro can be skipped. */
  readonly preview = input(false);
  readonly done = output<void>();

  protected readonly revealed = signal(false);
  protected readonly introGone = signal(false);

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
