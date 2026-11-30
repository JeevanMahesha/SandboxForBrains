import type * as FirestoreLite from 'firebase/firestore/lite';

/** The Firestore Lite module. Only ever imported as a type here: the code itself loads lazily. */
export type FirestoreApi = typeof FirestoreLite;

/** Everything the data layer needs from Firestore, created once on first use (see `FIRESTORE`). */
export interface FirestoreHandle {
  readonly api: FirestoreApi;
  readonly db: FirestoreLite.Firestore;
  readonly profiles: FirestoreLite.CollectionReference<FirestoreLite.DocumentData>;
}
