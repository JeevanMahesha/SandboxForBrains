import { computed, inject, Service, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  getIdTokenResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  UserCredential,
} from 'firebase/auth';

import { authState$ } from '../firebase/firebase-rx';
import { FIREBASE_AUTH } from '../firebase/provide-firebase';

/** Which area an account belongs to, from its custom claims (set server-side only). */
export type UserRole = 'admin' | 'partner';

@Service()
export class AuthService {
  private auth = inject(FIREBASE_AUTH);

  readonly user = toSignal(authState$(this.auth), { initialValue: null });

  private readonly authInitializedState = signal<boolean>(false);
  readonly authInitialized = this.authInitializedState.asReadonly();

  readonly isAuthenticated = computed(() => !!this.user() && this.authInitialized());

  private readonly roleState = signal<UserRole | null>(null);
  /** `admin` or `partner`; `null` when signed out or when the account has neither claim. */
  readonly role = this.roleState.asReadonly();

  /**
   * Reads the claims of the signed-in user. Called after the auth state is known and after a
   * login, so guards never see a signed-in user whose role is still unknown.
   */
  async refreshRole(): Promise<UserRole | null> {
    const user = this.auth.currentUser;
    if (!user) {
      this.roleState.set(null);
      return null;
    }
    const { claims } = await getIdTokenResult(user);
    const role: UserRole | null =
      claims['admin'] === true ? 'admin' : claims['partner'] === true ? 'partner' : null;
    this.roleState.set(role);
    return role;
  }

  /**
   * Wait for Firebase Auth to initialize before checking auth state.
   * onAuthStateChanged fires once immediately with the restored session (or null),
   * guaranteeing we never act on intermediate state.
   */
  async waitForAuthInit(): Promise<void> {
    if (this.authInitialized()) {
      return;
    }

    return new Promise<void>((resolve) => {
      const unsubscribe = onAuthStateChanged(
        this.auth,
        () => {
          unsubscribe();
          // Resolve only once the role is known, so a guard never sees "signed in, role unknown".
          this.refreshRole()
            .catch(() => this.roleState.set(null))
            .finally(() => {
              this.authInitializedState.set(true);
              resolve();
            });
        },
        () => {
          this.authInitializedState.set(true);
          unsubscribe();
          resolve();
        },
      );
    });
  }

  async login(email: string, password: string): Promise<UserCredential> {
    const credential = await signInWithEmailAndPassword(this.auth, email, password);
    await this.refreshRole();
    return credential;
  }

  async logout(): Promise<void> {
    await signOut(this.auth);
    this.roleState.set(null);
    // onAuthStateChanged fires after signOut — user signal goes null reactively.
    // Reset authInitialized so waitForAuthInit re-arms for the next login.
    this.authInitializedState.set(false);
  }
}
