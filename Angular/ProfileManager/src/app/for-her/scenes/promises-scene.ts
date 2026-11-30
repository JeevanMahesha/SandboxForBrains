import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ForHerContent } from '../for-her.model';
import { PASS_QUIPS, prefersReducedMotion } from '../for-her.constants';

const SWIPE_DISTANCE = 90;

/**
 * Scene 6: a stack of promises she accepts by swiping right (or tapping ♥). Passing never works:
 * the card wobbles back with a playful line.
 */
@Component({
  selector: 'app-promises-scene',
  templateUrl: './promises-scene.html',
  styleUrl: './promises-scene.css',
})
export class PromisesScene {
  readonly content = input.required<ForHerContent>();
  readonly done = output<void>();

  protected readonly index = signal(0);
  protected readonly accepted = signal(0);
  protected readonly leaving = signal(false);
  protected readonly wobbling = signal(false);
  protected readonly quip = signal('');
  protected readonly dragging = signal(false);
  private dragX = 0;
  private readonly card = viewChild<ElementRef<HTMLElement>>('card');
  private startX = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];

  protected readonly promises = computed(() => this.content().promises ?? []);
  protected readonly current = computed(() => this.promises()[this.index()]);
  protected readonly finished = computed(() => this.index() >= this.promises().length);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.timers.forEach(clearTimeout));
  }

  protected accept(): void {
    if (this.leaving() || this.finished()) return;
    this.dragging.set(false);
    this.quip.set('');
    this.leaving.set(true);
    this.accepted.update((n) => n + 1);
    this.later(
      () => {
        this.leaving.set(false);
        this.index.update((n) => n + 1);
      },
      prefersReducedMotion() ? 0 : 450,
    );
  }

  /** Passing never works: the card wobbles and a quip says so. */
  protected pass(): void {
    if (this.leaving() || this.wobbling()) return;
    this.dragging.set(false);
    const quips = this.content().passQuips?.length ? this.content().passQuips! : PASS_QUIPS;
    this.quip.set(quips[Math.floor(Math.random() * quips.length)] ?? '');
    this.wobbling.set(true);
    this.later(() => this.wobbling.set(false), prefersReducedMotion() ? 0 : 500);
  }

  protected dragStart(event: PointerEvent): void {
    if (this.leaving()) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.startX = event.clientX;
    this.dragX = 0;
    this.dragging.set(true);
  }

  protected dragMove(event: PointerEvent): void {
    if (!this.dragging()) return;
    this.dragX = event.clientX - this.startX;
    this.moveCard(`translateX(${this.dragX}px) rotate(${this.dragX / 20}deg)`);
  }

  protected dragEnd(): void {
    if (!this.dragging()) return;
    const distance = this.dragX;
    this.dragging.set(false);
    this.moveCard('');
    if (distance > SWIPE_DISTANCE) this.accept();
    else if (distance < -SWIPE_DISTANCE) this.pass();
  }

  protected dragCancel(): void {
    this.dragging.set(false);
    this.moveCard('');
  }

  /** Moves the card while a finger drags it; frame-by-frame, so not worth a signal. */
  private moveCard(transform: string): void {
    const element = this.card()?.nativeElement;
    if (element) element.style.transform = transform;
  }

  private later(action: () => void, ms: number): void {
    this.timers.push(setTimeout(action, ms));
  }
}
