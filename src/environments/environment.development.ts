import type { DemoModule } from '../app/core/demo';
import type { DevTools } from '../app/core/dev-tools';
import { demoModule } from '../app/data/demo';
import { createDevTools } from '../app/dev/dev-tools';

/** Development: a demo user with the sample trips, and the developer tools. */
export const environment = {
  production: false,
  demo: demoModule as DemoModule | undefined,
  // Simulated network in front of the repositories. Defaults below; Settings → Developer changes them.
  devTools: createDevTools({ latencyMs: 0, failLoads: false, failSaves: false }) as DevTools | undefined,
};
