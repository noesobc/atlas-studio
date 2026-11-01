import { Routes } from '@angular/router';

/** Route titles are translation keys (see TranslatedTitleStrategy). */
export const routes: Routes = [
  {
    path: '',
    title: 'shared.nav.home',
    loadComponent: () => import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
  },
  {
    path: 'trips',
    title: 'shared.nav.trips',
    loadComponent: () => import('./features/trips/trips.page').then((m) => m.TripsPage),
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
  { path: '**', redirectTo: '' },
];
