import type { DemoModule } from '../app/core/demo';
import type { LocalDataModule } from '../app/core/local-data';
import { demoModule } from '../app/data/demo';
import { localData } from '../app/data/local';

/**
 * Development: the API on localhost (backend/, `npm run start:dev`), plus the
 * demo user with the sample trips, kept locally in IndexedDB.
 */
export const environment = {
  production: false,
  apiUrl: 'http://localhost:3000/api',
  demo: demoModule as DemoModule | undefined,
  local: localData as LocalDataModule | undefined,
};
