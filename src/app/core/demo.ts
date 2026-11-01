import { InjectionToken } from '@angular/core';
import { environment } from '../../environments/environment';
import type { TripRepository } from '../data/trip.repository';
import type { ID, Trip } from '../domain/models';
import type { RegisterData, User } from './auth/auth.service';

/** Account operations the demo needs (provided by the local auth implementation). */
export interface DemoAccounts {
  findUser(email: string): Promise<User | null>;
  createAccount(data: RegisterData): Promise<User>;
  /** Resets the password if it differs (the demo credentials must always work). */
  ensurePassword(email: string, password: string): Promise<void>;
}

/**
 * Sample data for development builds only. The production environment leaves
 * it undefined and never imports it, so neither this data nor the seed code
 * ends up in the production bundle.
 */
export interface DemoModule {
  /** Sign-in details shown on the login screen. */
  account: RegisterData;
  /** Ensures the demo user exists and owns the sample trips (and any trips saved before accounts existed). */
  install(accounts: DemoAccounts, trips: TripRepository): Promise<void>;
  /** Fresh sample trips for a user (the "Restore sample data" action). */
  sampleTrips(ownerId: ID): Trip[];
}

export const DEMO = new InjectionToken<DemoModule | null>('DEMO', {
  providedIn: 'root',
  factory: () => environment.demo ?? null,
});
