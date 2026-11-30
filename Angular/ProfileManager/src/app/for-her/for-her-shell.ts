import { Component, inject, OnDestroy } from '@angular/core';
import { ThemeService } from '../services/theme.service';
import { AuthService } from '../services/auth.service';
import { ForHerService } from './for-her.service';

/** Entry of the "For Her" area. Light only; the journey scenes arrive in the next phase. */
@Component({
  selector: 'app-for-her-shell',
  template: `
    <main class="for-her mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 p-6">
      @let content = service.content;
      @if (content.hasValue() && content.value(); as c) {
        <h1 class="text-3xl font-semibold" data-testid="for-her-greeting">
          Hi {{ c.displayName }}.
        </h1>
        <p>This place was built for you.</p>
      } @else if (content.isLoading()) {
        <p role="status">Loading…</p>
      } @else {
        <p role="status">Something is not ready yet. Please try again later.</p>
      }
      <button type="button" class="self-start underline" (click)="signOut()">Sign out</button>
    </main>
  `,
})
export default class ForHerShell implements OnDestroy {
  protected readonly service = inject(ForHerService);
  private readonly theme = inject(ThemeService);
  private readonly auth = inject(AuthService);

  constructor() {
    this.theme.forcedLight.set(true);
  }

  ngOnDestroy(): void {
    this.theme.forcedLight.set(false);
  }

  protected signOut(): void {
    void this.auth.logout();
  }
}
