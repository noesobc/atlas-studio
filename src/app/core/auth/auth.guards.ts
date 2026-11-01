import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Signed-in users only. Others go to the login screen (or to registration when
 * no account exists yet, e.g. a fresh production install), keeping where they
 * wanted to go.
 */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.user()) return true;
  const target = (await auth.hasAccounts()) ? '/login' : '/register';
  return router.createUrlTree([target], state.url && state.url !== '/' ? { queryParams: { returnUrl: state.url } } : {});
};

/** Login and registration are for signed-out visitors. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.user() ? inject(Router).createUrlTree(['/']) : true;
};

/** Only local paths are followed after signing in (no open redirects). */
export function safeReturnUrl(url: string | null | undefined): string {
  return url && url.startsWith('/') && !url.startsWith('//') ? url : '/';
}
