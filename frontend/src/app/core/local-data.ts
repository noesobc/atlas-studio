import type { EnvironmentProviders } from '@angular/core';

/**
 * Local storage for the demo account: IndexedDB repositories and local
 * accounts. Only development builds provide it (environment.development.ts →
 * data/local.ts), so production ships none of that code and uses the API only.
 */
export interface LocalDataModule {
  providers(): EnvironmentProviders;
}
