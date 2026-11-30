import { Component, computed, inject, OnDestroy, signal, ViewEncapsulation } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ThemeService } from '../services/theme.service';
import { AuthService } from '../services/auth.service';
import { FLOW, prefersReducedMotion, SCENE } from './for-her.constants';
import { ForHerService } from './for-her.service';
import { BalloonsScene } from './scenes/balloons-scene';
import { HomeScene } from './scenes/home-scene';
import { LetterScene } from './scenes/letter-scene';
import { PairsScene } from './scenes/pairs-scene';
import { PromisesScene } from './scenes/promises-scene';
import { SearchScene } from './scenes/search-scene';
import { StarsScene } from './scenes/stars-scene';
import { WelcomeScene } from './scenes/welcome-scene';

const PETALS = [1, 2];

/**
 * Entry of the "For Her" area: picks the scene (the journey the first time, "Our space" after
 * that), saves her progress and keeps the page light only.
 */
@Component({
  selector: 'app-for-her-shell',
  imports: [
    BalloonsScene,
    PairsScene,
    StarsScene,
    HomeScene,
    LetterScene,
    PromisesScene,
    RouterLink,
    SearchScene,
    WelcomeScene,
  ],
  templateUrl: './for-her-shell.html',
  styleUrl: './for-her.css',
  // The area's look (rose tokens, glass, buttons) is shared by every scene component, so the
  // stylesheet has to reach them; everything is scoped under `.for-her`.
  // eslint-disable-next-line @angular-eslint/use-component-view-encapsulation
  encapsulation: ViewEncapsulation.None,
})
export default class ForHerShell implements OnDestroy {
  protected readonly service = inject(ForHerService);
  private readonly theme = inject(ThemeService);
  private readonly auth = inject(AuthService);

  protected readonly SCENE = SCENE;
  protected readonly flow = FLOW;
  protected readonly petals = PETALS;
  protected readonly reducedMotion = prefersReducedMotion();
  protected readonly sceneNames: Record<number, string> = {
    [SCENE.welcome]: 'Welcome',
    [SCENE.search]: 'The search',
    [SCENE.stars]: 'Our stars',
    [SCENE.letter]: 'Letter',
    [SCENE.pairs]: 'Find our pairs',
    [SCENE.promises]: 'Promises',
    [SCENE.balloons]: 'Pop the balloons',
    [SCENE.home]: 'Our space',
  };

  /** Set by navigating inside the journey; until then the scene comes from her saved progress. */
  private readonly chosen = signal<number | null>(null);
  private readonly replaying = signal(false);

  private readonly startScene = computed(() => {
    if (this.service.isPreview()) return SCENE.welcome;
    const saved = this.service.savedProgress.value();
    if (saved?.journeyCompletedAt) return SCENE.home;
    const last = saved?.lastScene ?? SCENE.welcome;
    return FLOW.find((s) => s >= last) ?? SCENE.home;
  });
  protected readonly scene = computed(() => this.chosen() ?? this.startScene());

  constructor() {
    this.theme.forcedLight.set(true);
  }

  ngOnDestroy(): void {
    this.theme.forcedLight.set(false);
  }

  protected go(scene: number): void {
    this.chosen.set(scene);
  }

  protected advance(from: number): void {
    const next = FLOW[FLOW.indexOf(from) + 1] ?? SCENE.home;
    this.chosen.set(next);
    if (this.recordsJourney()) {
      void this.service.saveProgress(
        next === SCENE.home
          ? { lastScene: next, journeyCompletedAt: new Date() }
          : { lastScene: next },
      );
    }
  }

  protected promisesDone(): void {
    if (this.recordsJourney() && !this.service.progress().promisesAcceptedAt) {
      void this.service.saveProgress({ promisesAcceptedAt: new Date() });
    }
    this.advance(SCENE.promises);
  }

  protected letterOpened(id: string): void {
    const opened = this.service.progress().openedLetters ?? [];
    if (!opened.includes(id)) void this.service.saveProgress({ openedLetters: [...opened, id] });
  }

  protected replay(): void {
    this.replaying.set(true);
    this.chosen.set(SCENE.welcome);
  }

  protected signOut(): void {
    void this.auth.logout();
  }

  /** Progress is saved only on her first run: not in the admin preview, not while replaying. */
  private recordsJourney(): boolean {
    return (
      !this.service.isPreview() && !this.replaying() && !this.service.progress().journeyCompletedAt
    );
  }
}
