import { Signal } from '@angular/core';

/** A signed-in person. Never carries credentials. */
export interface User {
  id: string;
  email: string;
  name: string;
  /** Avatar photo as a data URL (resized in the browser). */
  avatar?: string;
  createdAt: string;
}

export interface RegisterData {
  name: string;
  email: string;
  password: string;
}

export interface ProfilePatch {
  name?: string;
  email?: string;
  /** null removes the photo. */
  avatar?: string | null;
}

/** Result of signing in; `reactivated` is true when the account had been deactivated. */
export interface LoginResult {
  user: User;
  reactivated: boolean;
}

export type AuthErrorCode = 'emailTaken' | 'invalidCredentials' | 'wrongPassword' | 'weakPassword' | 'invalidEmail' | 'nameRequired' | 'notSignedIn' | 'unavailable';

/** Failures the UI can explain; `code` maps to `auth.errors.<code>`. */
export class AuthError extends Error {
  constructor(readonly code: AuthErrorCode) {
    super(`Auth: ${code}`);
  }
}

export const MIN_PASSWORD_LENGTH = 8;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}

/**
 * Authentication contract. Components and guards depend only on this class
 * (it is the DI token): the local IndexedDB implementation can be swapped for
 * one backed by HTTP calls in app.config.ts without touching them.
 */
export abstract class AuthService {
  /** The signed-in user, or null. */
  abstract readonly user: Signal<User | null>;

  /** Restores the session (called once before the first navigation). */
  abstract init(): Promise<void>;

  /** Whether any account exists (decides between the login and register screens). */
  abstract hasAccounts(): Promise<boolean>;

  /** Creates an account and signs in. */
  abstract register(data: RegisterData): Promise<User>;

  /** Signing in also reactivates a deactivated account. */
  abstract login(email: string, password: string): Promise<LoginResult>;

  abstract logout(): Promise<void>;

  /** Pauses the account until the next sign-in and signs out. Needs the password. */
  abstract deactivate(password: string): Promise<void>;

  /**
   * Deletes the account for good and signs out. Needs the password. Returns the
   * deleted user's id so the caller can remove the data it keeps for them.
   */
  abstract deleteAccount(password: string): Promise<string>;

  abstract updateProfile(patch: ProfilePatch): Promise<User>;

  abstract changePassword(currentPassword: string, newPassword: string): Promise<void>;
}
