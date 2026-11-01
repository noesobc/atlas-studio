import { Injectable } from '@angular/core';
import { ExchangeRates } from '../domain/money';
import { ID, Trip } from '../domain/models';
import * as db from './indexed-db';

/** Preferences kept per user. */
export interface AppSettings {
  currentTripId: ID | null;
  rates: ExchangeRates | null;
  sidebarCollapsed: boolean;
}

const settingsKey = (userId: ID) => `user:${userId}`;

/**
 * Persistence gateway. Each trip is stored as a single document so that a
 * write is atomic for the whole aggregate (scenarios, bookings, payments),
 * and every trip belongs to one user (`ownerId`).
 */
@Injectable({ providedIn: 'root' })
export class TripRepository {
  readonly available = db.isIndexedDbAvailable();

  /** Trips owned by a user; other users' trips are never returned. */
  async loadTrips(ownerId: ID): Promise<Trip[]> {
    if (!this.available) return [];
    return (await db.getAll<Trip>(db.STORES.trips)).filter((t) => t.ownerId === ownerId);
  }

  /** Every stored trip, including ones without an owner (only for one-off data migrations). */
  async loadAllTrips(): Promise<Trip[]> {
    if (!this.available) return [];
    return db.getAll<Trip>(db.STORES.trips);
  }

  async saveTrip(trip: Trip): Promise<void> {
    if (!this.available) return;
    await db.put(db.STORES.trips, trip);
  }

  async deleteTrip(id: ID): Promise<void> {
    if (!this.available) return;
    await db.remove(db.STORES.trips, id);
  }

  async deleteTripsOf(ownerId: ID): Promise<void> {
    if (!this.available) return;
    for (const trip of await this.loadTrips(ownerId)) await db.remove(db.STORES.trips, trip.id);
  }

  async loadSettings(userId: ID): Promise<Partial<AppSettings>> {
    if (!this.available) return {};
    return (await db.get<AppSettings>(db.STORES.settings, settingsKey(userId))) ?? {};
  }

  /** Removes everything kept for a user (their trips and preferences). */
  async deleteUserData(userId: ID): Promise<void> {
    if (!this.available) return;
    await this.deleteTripsOf(userId);
    await db.remove(db.STORES.settings, settingsKey(userId));
  }

  async saveSettings(userId: ID, settings: AppSettings): Promise<void> {
    if (!this.available) return;
    await db.put(db.STORES.settings, settings, settingsKey(userId));
  }

  /** Free-form flags (e.g. one-off migrations), shared by the whole browser. */
  async loadFlag<T>(key: string): Promise<T | undefined> {
    if (!this.available) return undefined;
    return db.get<T>(db.STORES.settings, key);
  }

  async saveFlag<T>(key: string, value: T): Promise<void> {
    if (!this.available) return;
    await db.put(db.STORES.settings, value, key);
  }
}
