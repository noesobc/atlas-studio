import type { DemoModule } from '../app/core/demo';
import type { DevTools } from '../app/core/dev-tools';

/**
 * Production: no demo user, no sample data and no development tools. The app
 * starts empty on the registration screen. (Development builds replace this
 * file with environment.development.ts, see angular.json → fileReplacements.)
 */
export const environment = {
  production: true,
  demo: undefined as DemoModule | undefined,
  devTools: undefined as DevTools | undefined,
};
