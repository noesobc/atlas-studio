import { computed, inject, Injectable, signal } from '@angular/core';
import { UserRecord, UsersRepository } from '../../data/repositories';
import { uid } from '@atlas/domain';
import { AuthError, AuthService, isValidEmail, LoginResult, MIN_PASSWORD_LENGTH, normalizeEmail, ProfilePatch, RegisterData, User } from './auth.service';
import { hashPassword, verifyPassword } from './password';

const SESSION_KEY = 'atlas.session';

/**
 * Accounts checked in the browser, for the demo account of development builds
 * (AccountAuthService sends every other account to the API): passwords are
 * hashed here and accounts are read and written through UsersRepository. The
 * session is the signed-in user id in localStorage.
 */
@Injectable()
export class LocalAuthService extends AuthService {
  constructor(private readonly users: UsersRepository = inject(UsersRepository)) {
    super();
  }

  private readonly _user = signal<User | null>(null);
  readonly user = this._user.asReadonly();
  readonly storage = computed(() => (this._user() ? ('local' as const) : null));

  async init(): Promise<void> {
    const id = this.readSession();
    if (!id) return;
    const record = await this.users.get(id);
    if (record && !record.deactivatedAt) this._user.set(toUser(record));
    else this.writeSession(null);
  }

  async hasAccounts(): Promise<boolean> {
    return (await this.users.count()) > 0;
  }

  async register(data: RegisterData): Promise<User> {
    const user = await this.createAccount(data);
    this.signIn(user);
    return user;
  }

  /**
   * Creates an account without signing in (used to provision the demo user
   * in development builds). Fails if the email is taken.
   */
  async createAccount(data: RegisterData): Promise<User> {
    const name = data.name.trim();
    const email = normalizeEmail(data.email);
    if (!name) throw new AuthError('nameRequired');
    if (!isValidEmail(email)) throw new AuthError('invalidEmail');
    if (data.password.length < MIN_PASSWORD_LENGTH) throw new AuthError('weakPassword');
    if (await this.findRecord(email)) throw new AuthError('emailTaken');
    const record: UserRecord = { id: uid('usr'), email, name, createdAt: new Date().toISOString(), password: await hashPassword(data.password) };
    await this.users.save(record);
    return toUser(record);
  }

  async findUser(email: string): Promise<User | null> {
    const record = await this.findRecord(normalizeEmail(email));
    return record ? toUser(record) : null;
  }

  async login(email: string, password: string): Promise<LoginResult> {
    const record = await this.findRecord(normalizeEmail(email));
    // Same error whether the email or the password is wrong.
    if (!record || !(await verifyPassword(password, record.password))) throw new AuthError('invalidCredentials');
    const reactivated = !!record.deactivatedAt;
    if (reactivated) await this.users.save({ ...record, deactivatedAt: undefined });
    const user = toUser(record);
    this.signIn(user);
    return { user, reactivated };
  }

  async deactivate(password: string): Promise<void> {
    const record = await this.verifiedRecord(password);
    await this.users.save({ ...record, deactivatedAt: new Date().toISOString() });
    await this.logout();
  }

  async deleteAccount(password: string): Promise<string> {
    const record = await this.verifiedRecord(password);
    await this.users.delete(record.id);
    await this.logout();
    return record.id;
  }

  /**
   * Development demo only: makes sure an account signs in with the given
   * password (so the demo credentials shown on the sign-in screen always work).
   */
  async ensurePassword(email: string, password: string): Promise<void> {
    const record = await this.findRecord(normalizeEmail(email));
    if (!record || (await verifyPassword(password, record.password))) return;
    await this.users.save({ ...record, password: await hashPassword(password), deactivatedAt: undefined });
  }

  async logout(): Promise<void> {
    this.writeSession(null);
    this._user.set(null);
  }

  async updateProfile(patch: ProfilePatch): Promise<User> {
    const record = await this.currentRecord();
    const next: UserRecord = { ...record };
    if (patch.name !== undefined) {
      if (!patch.name.trim()) throw new AuthError('nameRequired');
      next.name = patch.name.trim();
    }
    if (patch.email !== undefined) {
      const email = normalizeEmail(patch.email);
      if (!isValidEmail(email)) throw new AuthError('invalidEmail');
      const other = await this.findRecord(email);
      if (other && other.id !== record.id) throw new AuthError('emailTaken');
      next.email = email;
    }
    if (patch.avatar !== undefined) next.avatar = patch.avatar ?? undefined;
    await this.users.save(next);
    const user = toUser(next);
    this._user.set(user);
    return user;
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const record = await this.verifiedRecord(currentPassword);
    if (newPassword.length < MIN_PASSWORD_LENGTH) throw new AuthError('weakPassword');
    await this.users.save({ ...record, password: await hashPassword(newPassword) });
  }

  private async currentRecord(): Promise<UserRecord> {
    const id = this._user()?.id;
    const record = id ? await this.users.get(id) : null;
    if (!record) throw new AuthError('notSignedIn');
    return record;
  }

  /** The signed-in account, after checking its password. */
  private async verifiedRecord(password: string): Promise<UserRecord> {
    const record = await this.currentRecord();
    if (!(await verifyPassword(password, record.password))) throw new AuthError('wrongPassword');
    return record;
  }

  private findRecord(email: string): Promise<UserRecord | null> {
    return this.users.findByEmail(email);
  }

  private signIn(user: User): void {
    this.writeSession(user.id);
    this._user.set(user);
  }

  private readSession(): string | null {
    try {
      return globalThis.localStorage?.getItem(SESSION_KEY) ?? null;
    } catch {
      return null;
    }
  }

  private writeSession(id: string | null): void {
    try {
      if (id) globalThis.localStorage?.setItem(SESSION_KEY, id);
      else globalThis.localStorage?.removeItem(SESSION_KEY);
    } catch {
      // Without storage the session lasts until the tab closes.
    }
  }
}

function toUser(record: UserRecord): User {
  const { password: _password, deactivatedAt: _deactivated, ...user } = record;
  return user;
}
