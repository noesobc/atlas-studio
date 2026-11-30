import { inject, makeEnvironmentProviders } from '@angular/core';
import { LocalAuthService } from '../core/auth/local-auth.service';
import { LOCAL_AUTH } from '../core/auth/local-auth.token';
import type { LocalDataModule } from '../core/local-data';
import { provideIndexedDbRepositories } from './provide-repositories';
import { UsersRepository } from './repositories';

/** Development builds only (imported solely by environment.development.ts): IndexedDB and local accounts for the demo. */
export const localData: LocalDataModule = {
  providers: () =>
    makeEnvironmentProviders([provideIndexedDbRepositories(), { provide: LOCAL_AUTH, useFactory: () => new LocalAuthService(inject(UsersRepository)) }]),
};
