import { Routes } from '@angular/router';
import { authGuard, loginGuard, partnerGuard } from './guard/authentication.guard';
import { discardChangesGuard } from './guard/discard-changes.guard';
import { legacyCreateRedirectGuard } from './guard/legacy-create.guard';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Login · ProfileManager',
    loadComponent: () => import('./components/login/login'),
    canActivate: [loginGuard],
  },
  {
    path: 'profiles/new',
    title: 'Add New Profile · ProfileManager',
    loadComponent: () => import('./components/profile-wizard/profile-wizard'),
    canActivate: [authGuard],
    canDeactivate: [discardChangesGuard],
  },
  {
    path: 'for-you',
    title: 'For you',
    loadChildren: () => import('./for-her/for-her.routes'),
    canActivate: [partnerGuard],
  },
  {
    path: '',
    title: 'Profiles · ProfileManager',
    loadComponent: () => import('./components/profiles-list/profiles-list'),
    canActivate: [authGuard, legacyCreateRedirectGuard],
  },
  // Unknown URLs (a mistyped link) go to the list instead of a blank screen. The list's auth guard
  // still sends signed-out visitors to /login, and returnUrl is then "/", not the bad URL.
  { path: '**', redirectTo: '' },
];
