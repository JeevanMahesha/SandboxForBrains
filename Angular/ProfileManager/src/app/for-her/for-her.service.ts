import { computed, ErrorHandler, inject, linkedSignal, resource, Service } from '@angular/core';
import { FIRESTORE } from '../firebase/provide-firebase';
import { AuthService } from '../services/auth.service';
import { ForHerContent, ForHerProgress } from './for-her.model';

type StoredDate = Date | { toDate(): Date } | null | undefined;

const toDate = (value: StoredDate): Date | null =>
  value == null ? null : value instanceof Date ? value : value.toDate();

/**
 * Reads the "For Her" content and keeps her progress. Firestore loads lazily, so none of this is in
 * the initial bundle. The admin previewing the area never writes anything.
 */
@Service()
export class ForHerService {
  private readonly loadFirestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  private readonly errorHandler = inject(ErrorHandler);

  /** True while the admin looks at the area: nothing is saved. */
  readonly isPreview = computed(() => this.auth.role() === 'admin');

  /** The content document; `null` when it has not been written yet. */
  readonly content = resource<ForHerContent | null, void>({
    loader: async () => {
      const { api, db } = await this.loadFirestore();
      const snapshot = await api.getDoc(api.doc(db, 'forHer', 'content'));
      return snapshot.exists() ? (snapshot.data() as ForHerContent) : null;
    },
  });

  /** Her progress as it was when the page opened. It is not re-read after a save. */
  readonly savedProgress = resource<ForHerProgress, void>({
    loader: async () => {
      const { api, db } = await this.loadFirestore();
      const snapshot = await api.getDoc(api.doc(db, 'forHer', 'progress'));
      const data = (snapshot.data() ?? {}) as Record<string, unknown>;
      return {
        lastScene: data['lastScene'] as number | undefined,
        journeyCompletedAt: toDate(data['journeyCompletedAt'] as StoredDate),
        promisesAcceptedAt: toDate(data['promisesAcceptedAt'] as StoredDate),
        openedLetters: data['openedLetters'] as string[] | undefined,
        lastReasonIndex: data['lastReasonIndex'] as number | undefined,
      };
    },
  });

  /** The live progress: what was saved plus everything saved since. */
  readonly progress = linkedSignal<ForHerProgress>(() => this.savedProgress.value() ?? {});

  /**
   * Merges `patch` into her progress. The screen updates at once; a failed write is reported but
   * never blocks the journey (she keeps going, the next save tries again).
   */
  async saveProgress(patch: ForHerProgress): Promise<void> {
    if (this.isPreview()) return;
    this.progress.update((current) => ({ ...current, ...patch }));
    try {
      const { api, db } = await this.loadFirestore();
      await api.setDoc(api.doc(db, 'forHer', 'progress'), patch, { merge: true });
    } catch (error) {
      this.errorHandler.handleError(error);
    }
  }
}
