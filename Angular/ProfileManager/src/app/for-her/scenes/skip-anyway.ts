import { Component, DestroyRef, inject, output, signal } from '@angular/core';

/** The safety valve of a game: after a minute a quiet link opens the next part anyway. */
@Component({
  selector: 'app-skip-anyway',
  template: `
    @if (visible()) {
      <button type="button" class="skip" (click)="skip.emit()">Open it anyway ♥</button>
    }
  `,
  styles: `
    .skip {
      margin-top: 18px;
      border: 0;
      background: none;
      color: var(--fh-muted);
      text-decoration: underline;
      cursor: pointer;
      font: inherit;
    }
  `,
})
export class SkipAnyway {
  readonly skip = output<void>();
  protected readonly visible = signal(false);

  constructor() {
    const timer = setTimeout(() => this.visible.set(true), 60_000);
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  }
}
