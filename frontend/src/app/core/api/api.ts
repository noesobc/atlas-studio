import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, InjectionToken } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';

/** Base URL of the API, e.g. http://localhost:3000/api (environment.apiUrl). */
export const API_URL = new InjectionToken<string>('API_URL', { providedIn: 'root', factory: () => environment.apiUrl });

const TOKEN_KEY = 'atlas.token';

/** The API access token, kept in localStorage so the session survives a reload. */
@Injectable({ providedIn: 'root' })
export class TokenStore {
  get(): string | null {
    try {
      return globalThis.localStorage?.getItem(TOKEN_KEY) ?? null;
    } catch {
      return null;
    }
  }

  set(token: string | null): void {
    try {
      if (token) globalThis.localStorage?.setItem(TOKEN_KEY, token);
      else globalThis.localStorage?.removeItem(TOKEN_KEY);
    } catch {
      // Without storage the session lasts until the tab closes.
    }
  }
}

/** The stable `code` of an API error response (backend/README.md, "Errors"), if any. */
export function apiErrorCode(error: unknown): string | null {
  return error instanceof HttpErrorResponse && typeof error.error?.code === 'string' ? error.error.code : null;
}

/**
 * Adds the access token to API requests. When the API says the session is over
 * (401 notSignedIn: expired token, password changed elsewhere, account
 * deactivated…), signs out and goes to the sign-in screen.
 */
export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  const api = inject(API_URL);
  if (!req.url.startsWith(api)) return next(req);
  const token = inject(TokenStore).get();
  const auth = inject(AuthService);
  const router = inject(Router);
  const request = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  return next(request).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && apiErrorCode(error) === 'notSignedIn' && auth.user()) {
        const returnUrl = router.url;
        void auth.logout().then(() => router.navigate(['/login'], returnUrl && returnUrl !== '/' ? { queryParams: { returnUrl } } : {}));
      }
      return throwError(() => error);
    }),
  );
};
