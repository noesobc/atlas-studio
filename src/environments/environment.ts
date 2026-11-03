import type { DemoModule } from '../app/core/demo';

/**
 * Production: no demo user and no sample data. The app starts empty on the
 * registration screen. (Development builds replace this file with
 * environment.development.ts, see angular.json → fileReplacements.)
 */
export const environment = {
  production: true,
  demo: undefined as DemoModule | undefined,
};
