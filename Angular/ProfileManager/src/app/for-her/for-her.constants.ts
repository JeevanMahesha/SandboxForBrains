/**
 * Scene numbers are stored in `forHer/progress.lastScene`, so they stay fixed even while some
 * scenes (the games) are not built yet.
 */
export const SCENE = {
  welcome: 0,
  search: 1,
  stars: 2,
  letter: 3,
  pairs: 4,
  promises: 5,
  hearts: 6,
  home: 7,
} as const;

/** The scenes of the first-visit journey, in order. Each game opens the next scene by itself. */
export const FLOW: readonly number[] = [
  SCENE.welcome,
  SCENE.search,
  SCENE.stars,
  SCENE.letter,
  SCENE.pairs,
  SCENE.promises,
  SCENE.hearts,
  SCENE.home,
];

export const PASS_QUIPS = [
  'Nice try. That one is non-negotiable 😄',
  'Swipe right, my love.',
  'The left button is just decoration.',
];

/** Whether the visitor asked for less motion; scenes then show the end state straight away. */
/** Symbols of the memory game, one per pair (stand-ins for photos; the app stores none). */
export const PAIR_SYMBOLS = ['🌹', '☕', '🌙', '🎬', '🍰', '✈️'];

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
