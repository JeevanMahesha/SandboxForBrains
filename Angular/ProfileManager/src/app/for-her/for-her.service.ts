import { inject, resource, Service } from '@angular/core';
import { FIRESTORE } from '../firebase/provide-firebase';
import { ForHerContent } from './for-her.model';

/** Reads the "For Her" content. Firestore loads lazily, so this never ships in the initial bundle. */
@Service()
export class ForHerService {
  private readonly loadFirestore = inject(FIRESTORE);

  /** The content document; `undefined` while loading, an error state if it cannot be read. */
  readonly content = resource<ForHerContent | null, void>({
    loader: async () => {
      const { api, db } = await this.loadFirestore();
      const snapshot = await api.getDoc(api.doc(db, 'forHer', 'content'));
      return snapshot.exists() ? (snapshot.data() as ForHerContent) : null;
    },
  });
}
