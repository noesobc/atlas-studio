import { Injectable } from '@angular/core';
import { ExchangeRates } from '../domain/money';
import { ID, Trip } from '../domain/models';
import * as db from './indexed-db';

export interface AppSettings {
  currentTripId: ID | null;
  rates: ExchangeRates | null;
  seeded: boolean;
  /** Version of the sample data already delivered to this browser. */
  seedVersion?: number;
  sidebarCollapsed: boolean;
}

const SETTINGS_KEY = 'app';

/**
 * Persistence gateway. Each trip is stored as a single document so that a
 * write is atomic for the whole aggregate (scenarios, bookings, payments).
 */
@Injectable({ providedIn: 'root' })
export class TripRepository {
  readonly available = db.isIndexedDbAvailable();

  async loadTrips(): Promise<Trip[]> {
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

  async loadSettings(): Promise<Partial<AppSettings>> {
    if (!this.available) return {};
    return (await db.get<AppSettings>(db.STORES.settings, SETTINGS_KEY)) ?? {};
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    if (!this.available) return;
    await db.put(db.STORES.settings, settings, SETTINGS_KEY);
  }

  async reset(): Promise<void> {
    if (!this.available) return;
    await db.clear(db.STORES.trips);
    await db.clear(db.STORES.settings);
  }
}
