import { computed, inject, Injectable, signal } from '@angular/core';
import { DEMO } from '../demo';
import { AuthError, AuthService, LoginResult, normalizeEmail, ProfilePatch, RegisterData, User } from './auth.service';
import { HttpAuthService } from './http-auth.service';
import { LOCAL_AUTH } from './local-auth.token';

type Storage = 'local' | 'api';
const STORAGE_KEY = 'atlas.session.storage';

/**
 * The AuthService the app uses. It sends the demo account to the local
 * accounts (development builds) and every other account to the API, and
 * remembers which one the saved session belongs to, so a reload restores it
 * with the right implementation. Production builds have no local accounts.
 */
@Injectable()
export class AccountAuthService extends AuthService {
  private readonly local = inject(LOCAL_AUTH, { optional: true });
  private readonly api = inject(HttpAuthService);
  private readonly demoEmail = inject(DEMO)?.account.email;
  private readonly active = signal<AuthService | null>(null);

  readonly user = computed(() => this.active()?.user() ?? null);
  readonly storage = computed(() => this.active()?.storage() ?? null);

  async init(): Promise<void> {
    const saved = readStorage();
    if (saved === 'api') {
      await this.api.init();
      this.active.set(this.api);
    } else if (this.local) {
      // A local session (also one saved before the API existed) is only kept for the demo account.
      await this.local.init();
      const user = this.local.user();
      if (user && this.isLocalAccount(user.email)) this.activate(this.local);
      else if (user) await this.local.logout();
    }
  }

  async hasAccounts(): Promise<boolean> {
    return this.api.hasAccounts();
  }

  async register(data: RegisterData): Promise<User> {
    const target = this.serviceFor(data.email);
    const user = await target.register(data);
    this.activate(target);
    return user;
  }

  async login(email: string, password: string): Promise<LoginResult> {
    const target = this.serviceFor(email);
    const result = await target.login(email, password);
    this.activate(target);
    return result;
  }

  async logout(): Promise<void> {
    await this.active()?.logout();
    this.active.set(null);
    writeStorage(null);
  }

  async deactivate(password: string): Promise<void> {
    await this.current().deactivate(password);
    await this.logout();
  }

  async deleteAccount(password: string): Promise<string> {
    const id = await this.current().deleteAccount(password);
    await this.logout();
    return id;
  }

  updateProfile(patch: ProfilePatch): Promise<User> {
    return this.current().updateProfile(patch);
  }

  changePassword(currentPassword: string, newPassword: string): Promise<void> {
    return this.current().changePassword(currentPassword, newPassword);
  }

  /** Only the demo account stays local, and only where local accounts exist. */
  private isLocalAccount(email: string): boolean {
    return !!this.local && !!this.demoEmail && normalizeEmail(email) === normalizeEmail(this.demoEmail);
  }

  private serviceFor(email: string): AuthService {
    return this.isLocalAccount(email) ? this.local! : this.api;
  }

  private activate(service: AuthService): void {
    this.active.set(service);
    writeStorage(service === this.api ? 'api' : 'local');
  }

  private current(): AuthService {
    const service = this.active();
    if (!service?.user()) throw new AuthError('notSignedIn');
    return service;
  }
}

function readStorage(): Storage | null {
  try {
    const value = globalThis.localStorage?.getItem(STORAGE_KEY);
    return value === 'local' || value === 'api' ? value : null;
  } catch {
    return null;
  }
}

function writeStorage(value: Storage | null): void {
  try {
    if (value) globalThis.localStorage?.setItem(STORAGE_KEY, value);
    else globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // Without storage the session lasts until the tab closes.
  }
}
