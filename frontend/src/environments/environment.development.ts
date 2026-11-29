import type { DemoModule } from '../app/core/demo';
import { demoModule } from '../app/data/demo';

/** Development: a demo user with the sample trips. */
export const environment = {
  production: false,
  demo: demoModule as DemoModule | undefined,
};
