import { DatePipe } from '@angular/common';
import { Component, computed, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { ForHerContent, ForHerProgress, OpenWhenLetter } from '../for-her.model';

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` as a local calendar day (not UTC), so the count flips at her midnight. */
function parseDay(value: string | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

/** Scene 8, "Our space": the home she lands on after the journey and on every later visit. */
@Component({
  selector: 'app-home-scene',
  imports: [DatePipe],
  templateUrl: './home-scene.html',
  styleUrl: './home-scene.css',
})
export class HomeScene {
  readonly content = input.required<ForHerContent>();
  readonly progress = input.required<ForHerProgress>();
  readonly reasonPicked = output<number>();
  readonly letterOpened = output<string>();
  readonly replay = output<void>();
  /** Only Our space offers it: during the journey there is nothing to leave by. */
  readonly signOut = output<void>();

  protected readonly openId = signal<string | null>(null);
  private readonly letterDialog = viewChild<ElementRef<HTMLDialogElement>>('letterDialog');
  private readonly pickedReason = signal<number | null>(null);
  private readonly today = new Date();

  protected readonly promises = computed(() => this.content().promises ?? []);
  protected readonly reasons = computed(() => this.content().reasons ?? []);
  protected readonly letters = computed(() => this.content().openWhen ?? []);

  protected readonly daysSinceYes = computed(() => {
    const day = parseDay(this.content().yesDate);
    return day ? Math.max(0, daysBetween(day, this.today)) : null;
  });

  protected readonly weddingTile = computed(() => {
    const day = parseDay(this.content().weddingDate);
    if (!day) return null;
    const days = daysBetween(this.today, day);
    return days >= 0
      ? { title: 'Until our wedding', days, caption: 'days to go' }
      : { title: 'Since our wedding', days: -days, caption: 'days married' };
  });

  protected readonly reason = computed(() => {
    const index = this.pickedReason();
    return index === null ? null : (this.reasons()[index] ?? null);
  });

  protected readonly openLetter = computed(
    () => this.letters().find((l) => l.id === this.openId()) ?? null,
  );

  protected isRead(id: string): boolean {
    return this.progress().openedLetters?.includes(id) ?? false;
  }

  /** A random reason that is never the one shown just before (also across visits). */
  protected pullReason(): void {
    const count = this.reasons().length;
    if (count === 0) return;
    const last = this.pickedReason() ?? this.progress().lastReasonIndex ?? -1;
    let next = Math.floor(Math.random() * count);
    if (count > 1 && next === last) next = (next + 1) % count;
    this.pickedReason.set(next);
    this.reasonPicked.emit(next);
  }

  /** Opens the letter as a popup (a modal dialog: focus stays inside, Esc closes it). */
  protected open(letter: OpenWhenLetter): void {
    this.openId.set(letter.id);
    this.letterOpened.emit(letter.id);
    this.letterDialog()?.nativeElement.showModal();
  }

  protected close(): void {
    this.letterDialog()?.nativeElement.close();
  }

  /** A click on the dimmed area around the paper (the dialog itself, not its content) closes it. */
  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this.letterDialog()?.nativeElement) this.close();
  }
}
