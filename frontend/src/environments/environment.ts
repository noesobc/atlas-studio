import type { DemoModule } from '../app/core/demo';
import type { LocalDataModule } from '../app/core/local-data';

/**
 * Production: every account lives on the API, served under the same origin
 * at /api. There is no demo user, no sample data and no local storage (no
 * IndexedDB code). Development builds replace this file with
 * environment.development.ts, see angular.json → fileReplacements.
 */
export const environment = {
  production: true,
  apiUrl: '/api',
  demo: undefined as DemoModule | undefined,
  local: undefined as LocalDataModule | undefined,
};
