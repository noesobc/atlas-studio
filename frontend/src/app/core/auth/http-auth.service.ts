import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { API_URL, apiErrorCode, TokenStore } from '../api/api';
import { AuthError, AuthErrorCode, AuthService, LoginResult, ProfilePatch, RegisterData, User } from './auth.service';

interface TokenResponse {
  accessToken: string;
}

interface SessionResponse extends TokenResponse {
  user: User;
  reactivated: boolean;
}

const KNOWN_CODES = new Set<AuthErrorCode>(['emailTaken', 'invalidCredentials', 'wrongPassword', 'weakPassword', 'invalidEmail', 'nameRequired', 'notSignedIn', 'tooManyAttempts']);

/** The API's error code as an AuthError, so the screens show the texts they already have (auth.errors.<code>). */
export function toAuthError(error: unknown): AuthError {
  const code = apiErrorCode(error) as AuthErrorCode | null;
  return new AuthError(code && KNOWN_CODES.has(code) ? code : 'unavailable');
}

/**
 * Accounts on the API (backend/README.md, "Authentication"): the server hashes
 * and checks the passwords and returns an access token, kept by TokenStore and
 * sent by apiInterceptor.
 */
@Injectable({ providedIn: 'root' })
export class HttpAuthService extends AuthService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly tokens = inject(TokenStore);

  private readonly _user = signal<User | null>(null);
  readonly user = this._user.asReadonly();
  readonly storage = computed(() => (this._user() ? ('api' as const) : null));

  async init(): Promise<void> {
    if (!this.tokens.get()) return;
    try {
      this._user.set(await firstValueFrom(this.http.get<User>(`${this.api}/auth/me`)));
    } catch (error) {
      // An expired or revoked token is dropped; if the API is just unreachable, it is kept for the next start.
      if (apiErrorCode(error) === 'notSignedIn') this.tokens.set(null);
    }
  }

  /** The API does not say whether accounts exist: the sign-in screen links to registration. */
  async hasAccounts(): Promise<boolean> {
    return true;
  }

  async register(data: RegisterData): Promise<User> {
    const session = await this.call(this.http.post<SessionResponse>(`${this.api}/auth/register`, data));
    this.signIn(session);
    return session.user;
  }

  async login(email: string, password: string): Promise<LoginResult> {
    const session = await this.call(this.http.post<SessionResponse>(`${this.api}/auth/login`, { email, password }));
    this.signIn(session);
    return { user: session.user, reactivated: session.reactivated };
  }

  async logout(): Promise<void> {
    this.tokens.set(null);
    this._user.set(null);
  }

  async deactivate(password: string): Promise<void> {
    await this.call(this.http.post<void>(`${this.api}/users/me/deactivate`, { password }));
    await this.logout();
  }

  /** The API deletes the account with its preferences and trips. */
  async deleteAccount(password: string): Promise<string> {
    const id = this.signedIn().id;
    await this.call(this.http.delete<void>(`${this.api}/users/me`, { body: { password } }));
    await this.logout();
    return id;
  }

  async updateProfile(patch: ProfilePatch): Promise<User> {
    this.signedIn();
    const user = await this.call(this.http.patch<User>(`${this.api}/users/me`, patch));
    this._user.set(user);
    return user;
  }

  /** The API ends the other sessions and returns a new token for this one. */
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    this.signedIn();
    const { accessToken } = await this.call(this.http.put<TokenResponse>(`${this.api}/users/me/password`, { currentPassword, newPassword }));
    this.tokens.set(accessToken);
  }

  private signIn(session: SessionResponse): void {
    this.tokens.set(session.accessToken);
    this._user.set(session.user);
  }

  private signedIn(): User {
    const user = this._user();
    if (!user) throw new AuthError('notSignedIn');
    return user;
  }

  private async call<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw toAuthError(error);
    }
  }
}
