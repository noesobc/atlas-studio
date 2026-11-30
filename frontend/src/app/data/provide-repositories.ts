import { EnvironmentProviders, inject, makeEnvironmentProviders } from '@angular/core';
import {
  IndexedDbExpensesRepository,
  IndexedDbPlansRepository,
  IndexedDbPreferencesRepository,
  IndexedDbScenariosRepository,
  IndexedDbTripsRepository,
  IndexedDbUsersRepository,
} from './indexed-db.repositories';
import {
  ExpensesRepository,
  LOCAL_REPOSITORIES,
  PlansRepository,
  PreferencesRepository,
  RepositorySet,
  ScenariosRepository,
  TripsRepository,
  UsersRepository,
} from './repositories';

/**
 * Provides every repository backed by IndexedDB, and LOCAL_REPOSITORIES built
 * from them (a test can replace one of the classes). Only development builds
 * (environment.development.ts) and the unit tests call it, so production ships
 * no IndexedDB code.
 */
export function provideIndexedDbRepositories(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: TripsRepository, useFactory: () => new IndexedDbTripsRepository() },
    { provide: ScenariosRepository, useFactory: () => new IndexedDbScenariosRepository() },
    { provide: PlansRepository, useFactory: () => new IndexedDbPlansRepository() },
    { provide: ExpensesRepository, useFactory: () => new IndexedDbExpensesRepository() },
    { provide: UsersRepository, useFactory: () => new IndexedDbUsersRepository() },
    { provide: PreferencesRepository, useFactory: () => new IndexedDbPreferencesRepository() },
    {
      provide: LOCAL_REPOSITORIES,
      useFactory: (): RepositorySet => ({
        kind: 'local',
        trips: inject(TripsRepository),
        scenarios: inject(ScenariosRepository),
        plans: inject(PlansRepository),
        expenses: inject(ExpensesRepository),
        preferences: inject(PreferencesRepository),
      }),
    },
  ]);
}
