import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth/auth.guards';

/** Route titles are translation keys (see TranslatedTitleStrategy). */
export const routes: Routes = [
  {
    path: 'login',
    title: 'auth.login.title',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/account/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'register',
    title: 'auth.register.title',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/account/register.page').then((m) => m.RegisterPage),
  },
  {
    path: '',
    canActivateChild: [authGuard],
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'shared.nav.home',
        loadComponent: () => import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'trips',
        title: 'shared.nav.trips',
        loadComponent: () => import('./features/trips/trips.page').then((m) => m.TripsPage),
      },
      // Phones: the current trip's map, day by day (bottom bar).
      {
        path: 'map',
        title: 'shared.nav.map',
        loadComponent: () => import('./features/map/map.page').then((m) => m.MapPage),
      },
      {
        path: 'trips/:tripId',
        loadComponent: () => import('./features/trips/trip-shell.component').then((m) => m.TripShellComponent),
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'studio' },
          {
            path: 'studio',
            title: 'shared.nav.studio',
            loadComponent: () => import('./features/studio/studio.page').then((m) => m.StudioPage),
          },
          {
            path: 'scenarios',
            title: 'shared.nav.scenarios',
            loadComponent: () => import('./features/scenarios/scenarios.page').then((m) => m.ScenariosPage),
          },
          // Alternatives are managed per element in Trip Studio; old links keep working.
          { path: 'alternatives', redirectTo: 'studio' },
          {
            path: 'calendar',
            title: 'shared.nav.calendar',
            loadComponent: () => import('./features/calendar/calendar.page').then((m) => m.CalendarPage),
          },
          {
            path: 'budget',
            title: 'shared.nav.budget',
            loadComponent: () => import('./features/budget/budget.page').then((m) => m.BudgetPage),
          },
        ],
      },
      {
        path: 'settings',
        title: 'account.settings.title',
        loadComponent: () => import('./features/account/settings.page').then((m) => m.SettingsPage),
      },
      // The profile is edited in settings; old links keep working.
      { path: 'profile', redirectTo: 'settings' },
    ],
  },
  {
    path: '**',
    title: 'notFound.title',
    loadComponent: () => import('./features/not-found/not-found.page').then((m) => m.NotFoundPage),
  },
];
