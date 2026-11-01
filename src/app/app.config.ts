import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, TitleStrategy, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';

import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { LocalAuthService } from './core/auth/local-auth.service';
import { DEMO } from './core/demo';
import { TranslatedTitleStrategy } from './core/i18n/title-strategy';
import { provideI18n } from './core/i18n/transloco';
import { TripRepository } from './data/trip.repository';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
    ...provideI18n(),
    // Accounts live in this browser for now; an HTTP implementation of AuthService replaces this line.
    { provide: AuthService, useClass: LocalAuthService },
    // Development builds add the demo user and its sample trips; then the session is restored before routing.
    provideAppInitializer(async () => {
      const auth = inject(AuthService);
      const demo = inject(DEMO);
      const trips = inject(TripRepository);
      if (demo && auth instanceof LocalAuthService && typeof indexedDB !== 'undefined') await demo.install(auth, trips);
      await auth.init();
    }),
  ],
};
