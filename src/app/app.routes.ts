import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    title: 'Inicio · Atlas Studio',
    loadComponent: () => import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
  },
  {
    path: 'trips',
    title: 'Mis viajes · Atlas Studio',
    loadComponent: () => import('./features/trips/trips.page').then((m) => m.TripsPage),
  },
  {
    path: 'trips/:tripId',
    loadComponent: () => import('./features/trips/trip-shell.component').then((m) => m.TripShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'studio' },
      {
        path: 'studio',
        title: 'Trip Studio · Atlas Studio',
        loadComponent: () => import('./features/studio/studio.page').then((m) => m.StudioPage),
      },
      {
        path: 'scenarios',
        title: 'Escenarios · Atlas Studio',
        loadComponent: () => import('./features/scenarios/scenarios.page').then((m) => m.ScenariosPage),
      },
      // Alternatives are managed per element in Trip Studio; old links keep working.
      { path: 'alternatives', redirectTo: 'studio' },
      {
        path: 'calendar',
        title: 'Calendario · Atlas Studio',
        loadComponent: () => import('./features/calendar/calendar.page').then((m) => m.CalendarPage),
      },
      {
        path: 'budget',
        title: 'Presupuestos · Atlas Studio',
        loadComponent: () => import('./features/budget/budget.page').then((m) => m.BudgetPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
