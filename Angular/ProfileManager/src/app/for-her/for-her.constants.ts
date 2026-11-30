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
  balloons: 6,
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
  SCENE.balloons,
  SCENE.home,
];

/** The sentence the balloons spell, one word per balloon, when the content sets none. */
export const BALLOON_LINE = 'You are my favourite person, today and always';

export const PASS_QUIPS = [
  'Nice try. That one is non-negotiable 😄',
  'Swipe right, my love.',
  'The left button is just decoration.',
];

/** Whether the visitor asked for less motion; scenes then show the end state straight away. */
/** Love emojis for the memory game, one per pair, chosen to be easy to tell apart. */
export const PAIR_SYMBOLS = ['💍', '💌', '🌹', '😍', '💑', '💖'];

/** The intro before the envelope: its length and the line shown from each second onwards. */
export const INTRO_SECONDS = 18;
export const INTRO_REDUCED_SECONDS = 2;
export const INTRO_STEPS: readonly (readonly [from: number, text: string])[] = [
  [0, "Dusting off a secret I've kept for a while…"],
  [2.6, 'Turning the lights down low…'],
  [6, 'Gathering everything I never said out loud…'],
  [9.6, "Checking it's really you…"],
  [13, 'Taking a deep breath…'],
  [16, 'Almost ready for you…'],
];

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
