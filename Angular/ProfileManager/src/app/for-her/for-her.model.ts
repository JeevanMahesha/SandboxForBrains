/** `forHer/content`: written by the admin, read by the partner. */
export interface ForHerContent {
  displayName: string;
  /** How many profiles were searched, filled by the seed script (her account cannot count them). */
  searchedCount: number;
  /** The second line of the welcome, after "Hi {name}."; a default is used when absent. */
  greeting?: string;
  /** The handwritten line under her card once she accepts it. */
  searchLine?: string;
  /** Paragraphs of the letter. */
  letter?: string[];
  promises?: string[];
  passQuips?: string[];
  /** The sentence spelled by the balloons, one word per balloon (at most 10 words). */
  balloonLine?: string;
  reasons?: string[];
  openWhen?: OpenWhenLetter[];
  /** `YYYY-MM-DD` */
  yesDate?: string;
  /** `YYYY-MM-DD` */
  weddingDate?: string;
}

export interface OpenWhenLetter {
  id: string;
  title: string;
  body: string;
}

/** `forHer/progress`: written by the partner, read by both. */
export interface ForHerProgress {
  lastScene?: number;
  journeyCompletedAt?: Date | null;
  promisesAcceptedAt?: Date | null;
  openedLetters?: string[];
  lastReasonIndex?: number;
}
