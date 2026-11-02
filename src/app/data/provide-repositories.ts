import { EnvironmentProviders, inject, makeEnvironmentProviders } from '@angular/core';
import { DEV_TOOLS } from '../core/dev-tools';
import {
  IndexedDbExpensesRepository,
  IndexedDbPlansRepository,
  IndexedDbPreferencesRepository,
  IndexedDbScenariosRepository,
  IndexedDbTripsRepository,
  IndexedDbUsersRepository,
} from './indexed-db.repositories';
import { ExpensesRepository, PlansRepository, PreferencesRepository, ScenariosRepository, TripsRepository, UsersRepository } from './repositories';

// Kept apart from indexed-db.repositories.ts so that the development demo can use
// those classes without importing the environment (which imports the demo).

/**
 * Provides every repository backed by IndexedDB. A backend replaces this call
 * with one providing HTTP implementations of the same classes. In development
 * builds the calls go through the simulated network (delay and failures, see
 * Settings → Developer); production builds use the repositories directly.
 */
export function provideIndexedDbRepositories(): EnvironmentProviders {
  const network = <T extends object>(repo: T, name: string): T => inject(DEV_TOOLS)?.simulateNetwork(repo, name) ?? repo;
  return makeEnvironmentProviders([
    { provide: TripsRepository, useFactory: () => network(new IndexedDbTripsRepository(), 'trips') },
    { provide: ScenariosRepository, useFactory: () => network(new IndexedDbScenariosRepository(), 'scenarios') },
    { provide: PlansRepository, useFactory: () => network(new IndexedDbPlansRepository(), 'plans') },
    { provide: ExpensesRepository, useFactory: () => network(new IndexedDbExpensesRepository(), 'expenses') },
    { provide: UsersRepository, useFactory: () => network(new IndexedDbUsersRepository(), 'users') },
    { provide: PreferencesRepository, useFactory: () => network(new IndexedDbPreferencesRepository(), 'preferences') },
  ]);
}
