import { Injectable, signal } from '@angular/core';
import * as db from '../../data/indexed-db';
import { uid } from '../../domain/ids';
import { AuthError, AuthService, isValidEmail, LoginResult, MIN_PASSWORD_LENGTH, normalizeEmail, ProfilePatch, RegisterData, User } from './auth.service';
import { hashPassword, PasswordHash, verifyPassword } from './password';

/** What is stored per account: the public user plus the password hash. */
interface UserRecord extends User {
  password: PasswordHash;
  /** Set while the account is deactivated; cleared by signing in again. */
  deactivatedAt?: string;
}

const SESSION_KEY = 'atlas.session';

/**
 * Accounts kept in this browser (IndexedDB) until there is a backend. The
 * session is the signed-in user id in localStorage.
 */
@Injectable()
export class LocalAuthService extends AuthService {
  private readonly _user = signal<User | null>(null);
  readonly user = this._user.asReadonly();

  async init(): Promise<void> {
    const id = this.readSession();
    if (!id || !db.isIndexedDbAvailable()) return;
    const record = await db.get<UserRecord>(db.STORES.users, id);
    if (record && !record.deactivatedAt) this._user.set(toUser(record));
    else this.writeSession(null);
  }

  async hasAccounts(): Promise<boolean> {
    return db.isIndexedDbAvailable() && (await db.count(db.STORES.users)) > 0;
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
    await db.put(db.STORES.users, record);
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
    if (reactivated) await db.put(db.STORES.users, { ...record, deactivatedAt: undefined });
    const user = toUser(record);
    this.signIn(user);
    return { user, reactivated };
  }

  async deactivate(password: string): Promise<void> {
    const record = await this.verifiedRecord(password);
    await db.put(db.STORES.users, { ...record, deactivatedAt: new Date().toISOString() });
    await this.logout();
  }

  async deleteAccount(password: string): Promise<string> {
    const record = await this.verifiedRecord(password);
    await db.remove(db.STORES.users, record.id);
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
    await db.put(db.STORES.users, { ...record, password: await hashPassword(password), deactivatedAt: undefined });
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
    await db.put(db.STORES.users, next);
    const user = toUser(next);
    this._user.set(user);
    return user;
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const record = await this.verifiedRecord(currentPassword);
    if (newPassword.length < MIN_PASSWORD_LENGTH) throw new AuthError('weakPassword');
    await db.put(db.STORES.users, { ...record, password: await hashPassword(newPassword) });
  }

  private async currentRecord(): Promise<UserRecord> {
    const id = this._user()?.id;
    const record = id ? await db.get<UserRecord>(db.STORES.users, id) : undefined;
    if (!record) throw new AuthError('notSignedIn');
    return record;
  }

  /** The signed-in account, after checking its password. */
  private async verifiedRecord(password: string): Promise<UserRecord> {
    const record = await this.currentRecord();
    if (!(await verifyPassword(password, record.password))) throw new AuthError('wrongPassword');
    return record;
  }

  private findRecord(email: string): Promise<UserRecord | undefined> {
    return db.getByIndex<UserRecord>(db.STORES.users, 'email', email);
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
