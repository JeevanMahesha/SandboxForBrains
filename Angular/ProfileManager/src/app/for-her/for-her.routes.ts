import { Routes } from '@angular/router';

/** Routes of the "For Her" area, loaded lazily so none of it is in the initial bundle. */
const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./for-her-shell'),
  },
];

export default routes;
