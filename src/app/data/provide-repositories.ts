import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import {
  IndexedDbExpensesRepository,
  IndexedDbPlansRepository,
  IndexedDbPreferencesRepository,
  IndexedDbScenariosRepository,
  IndexedDbTripsRepository,
  IndexedDbUsersRepository,
} from './indexed-db.repositories';
import { ExpensesRepository, PlansRepository, PreferencesRepository, ScenariosRepository, TripsRepository, UsersRepository } from './repositories';

/**
 * Provides every repository backed by IndexedDB. A backend replaces this call
 * with one providing HTTP implementations of the same classes.
 */
export function provideIndexedDbRepositories(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: TripsRepository, useFactory: () => new IndexedDbTripsRepository() },
    { provide: ScenariosRepository, useFactory: () => new IndexedDbScenariosRepository() },
    { provide: PlansRepository, useFactory: () => new IndexedDbPlansRepository() },
    { provide: ExpensesRepository, useFactory: () => new IndexedDbExpensesRepository() },
    { provide: UsersRepository, useFactory: () => new IndexedDbUsersRepository() },
    { provide: PreferencesRepository, useFactory: () => new IndexedDbPreferencesRepository() },
  ]);
}
