/** `forHer/content`: written by the admin, read by the partner. */
export interface ForHerContent {
  displayName: string;
  /** How many profiles were searched, filled by the seed script (her account cannot count them). */
  searchedCount: number;
  greeting?: string;
  searchLine?: string;
  letter?: string[];
  promises?: string[];
  passQuips?: string[];
  reasons?: string[];
  openWhen?: { id: string; title: string; body: string }[];
  yesDate?: string;
  weddingDate?: string;
  heartsEndLine?: string;
}

/** `forHer/progress`: written by the partner, read by both. */
export interface ForHerProgress {
  lastScene?: number;
  journeyCompletedAt?: Date | null;
  promisesAcceptedAt?: Date | null;
  openedLetters?: string[];
  lastReasonIndex?: number;
}
