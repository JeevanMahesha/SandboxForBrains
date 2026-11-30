import { Component, computed, DestroyRef, inject, output, signal } from '@angular/core';
import { prefersReducedMotion } from '../for-her.constants';
import { SkipAnyway } from './skip-anyway';

interface FallingHeart {
  id: number;
  lane: number;
  /** A rare 💖 is worth three. */
  rare: boolean;
}

const ROUND_SECONDS = 20;
const LANES = 5;
const MAX_ON_SCREEN = 4;
const SPAWN_MS = 900;
const RARE_VALUE = 3;

/**
 * Scene 7: catch hearts for 20 seconds. Every one counts and any score wins. With reduced motion the
 * hearts do not fall: they appear in place and fade after a few seconds.
 */
@Component({
  selector: 'app-hearts-scene',
  imports: [SkipAnyway],
  templateUrl: './hearts-scene.html',
  styleUrl: './hearts-scene.css',
})
export class HeartsScene {
  readonly done = output<void>();

  protected readonly phase = signal<'ready' | 'playing' | 'over'>('ready');
  protected readonly score = signal(0);
  protected readonly caught = signal(0);
  protected readonly timeLeft = signal(ROUND_SECONDS);
  protected readonly hearts = signal<FallingHeart[]>([]);
  protected readonly falls = !prefersReducedMotion();
  protected readonly endLine = computed(() =>
    this.phase() === 'over' ? `${this.caught()} hearts! The rest were already yours.` : '',
  );

  private nextId = 0;
  private spawnTimer: ReturnType<typeof setInterval> | undefined;
  private clockTimer: ReturnType<typeof setInterval> | undefined;
  private readonly timers: ReturnType<typeof setTimeout>[] = [];

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      clearInterval(this.spawnTimer);
      clearInterval(this.clockTimer);
      this.timers.forEach(clearTimeout);
    });
  }

  /** The timer starts only when she taps, so it never runs before she is ready. */
  protected start(): void {
    this.phase.set('playing');
    this.spawn();
    this.spawnTimer = setInterval(() => this.spawn(), SPAWN_MS);
    this.clockTimer = setInterval(() => {
      this.timeLeft.update((n) => n - 1);
      if (this.timeLeft() <= 0) this.finish();
    }, 1000);
  }

  /** A catch counts the moment a finger touches the heart. */
  protected catchHeart(heart: FallingHeart): void {
    if (!this.hearts().some((h) => h.id === heart.id)) return;
    this.hearts.update((list) => list.filter((h) => h.id !== heart.id));
    this.caught.update((n) => n + 1);
    this.score.update((n) => n + (heart.rare ? RARE_VALUE : 1));
  }

  private spawn(): void {
    const current = this.hearts();
    if (current.length >= MAX_ON_SCREEN) return;
    const busy = new Set(current.map((h) => h.lane));
    const free = Array.from({ length: LANES }, (_, i) => i).filter((i) => !busy.has(i));
    const lane = free[Math.floor(Math.random() * free.length)] ?? 0;
    const heart: FallingHeart = { id: this.nextId++, lane, rare: Math.random() < 0.2 };
    this.hearts.update((list) => [...list, heart]);
    // Falling takes 6 s; in place (reduced motion) it fades after 3 s.
    this.timers.push(
      setTimeout(
        () => this.hearts.update((list) => list.filter((h) => h.id !== heart.id)),
        this.falls ? 6000 : 3000,
      ),
    );
  }

  private finish(): void {
    clearInterval(this.spawnTimer);
    clearInterval(this.clockTimer);
    this.hearts.set([]);
    this.phase.set('over');
    this.timers.push(setTimeout(() => this.done.emit(), 2800));
  }
}
