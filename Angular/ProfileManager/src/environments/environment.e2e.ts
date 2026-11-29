// Used by `ng serve --configuration e2e` / `ng e2e` via fileReplacements in angular.json.
// Contains no secrets. The `demo-` project id is emulator-only: the Firebase SDK and CLI
// refuse to talk to a real backend for such ids, so tests can never touch production data.

import { Environment } from './environment.model';

export const environment: Environment = {
  production: false,
  useEmulators: true,
  firebase: {
    apiKey: 'demo-api-key',
    authDomain: 'demo-profilemanager.firebaseapp.com',
    // Parallel e2e: each Playwright worker stores its own demo- project id in
    // localStorage before the app boots, so every worker gets an isolated Firestore database.
    // Only the e2e build is replaced with this file; provideFirebase still refuses a non-demo id.
    projectId:
      (typeof localStorage === 'undefined' ? null : localStorage.getItem('e2e-project-id')) ??
      'demo-profilemanager',
    appId: '1:demo:web:demo',
  },
};
