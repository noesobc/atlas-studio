import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, TitleStrategy, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';

import { environment } from '../environments/environment';
import { routes } from './app.routes';
import './core/stop-names';
import { apiInterceptor } from './core/api/api';
import { AccountAuthService } from './core/auth/account-auth.service';
import { AuthService } from './core/auth/auth.service';
import { LOCAL_AUTH } from './core/auth/local-auth.token';
import { DEMO } from './core/demo';
import { TranslatedTitleStrategy } from './core/i18n/title-strategy';
import { provideI18n } from './core/i18n/transloco';
import { provideApiRepositories } from './data/http.repositories';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
    ...provideI18n(),
    // Accounts and their data live on the API (environment.apiUrl). Development
    // builds add local storage for the demo account; RepositorySelector and
    // AccountAuthService pick one per account.
    provideHttpClient(withFetch(), withInterceptors([apiInterceptor])),
    provideApiRepositories(),
    environment.local?.providers() ?? [],
    { provide: AuthService, useClass: AccountAuthService },
    // Development builds add the demo user and its sample trips; then the session is restored before routing.
    provideAppInitializer(async () => {
      const auth = inject(AuthService);
      const local = inject(LOCAL_AUTH, { optional: true });
      const demo = inject(DEMO);
      if (demo && local) await demo.install(local);
      await auth.init();
    }),
  ],
};
