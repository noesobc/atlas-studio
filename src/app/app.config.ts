import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, TitleStrategy, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';

import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { LocalAuthService } from './core/auth/local-auth.service';
import { DEMO } from './core/demo';
import { TranslatedTitleStrategy } from './core/i18n/title-strategy';
import { IndexedDbUsersRepository } from './data/indexed-db.repositories';
import { provideI18n } from './core/i18n/transloco';
import { provideIndexedDbRepositories } from './data/provide-repositories';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
    ...provideI18n(),
    // Data lives in this browser for now: a backend replaces these two lines with
    // HTTP implementations of the repositories (data/repositories.ts) and of AuthService.
    provideIndexedDbRepositories(),
    { provide: AuthService, useClass: LocalAuthService },
    // Development builds add the demo user and its sample trips; then the session is restored before routing.
    provideAppInitializer(async () => {
      const auth = inject(AuthService);
      const demo = inject(DEMO);
      // The demo seeds the local database directly (not through the simulated network).
      if (demo && auth instanceof LocalAuthService) await demo.install(new LocalAuthService(new IndexedDbUsersRepository()));
      await auth.init();
    }),
  ],
};
