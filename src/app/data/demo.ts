import type { DemoAccounts, DemoModule } from '../core/demo';
import type { ID, Trip } from '../domain/models';
import * as db from './indexed-db';
import { IndexedDbPreferencesRepository } from './indexed-db.repositories';
import type { AppSettings } from './repositories';
import { buildSeedTrips, localizeSampleTrips } from './seed';

/**
 * Development-only demo (imported solely by environment.development.ts).
 * Production builds contain none of this, nor the sample trips. It seeds the
 * local IndexedDB directly (a backend would have its own seed).
 */

const ACCOUNT = { name: 'Marina Gil', email: 'demo@atlas.studio', password: 'atlas-demo' };
/** Remembers that the demo user already got its sample trips (deleting them is respected). */
const DEMO_FLAG = 'demo';
/** Settings saved before accounts existed. */
const LEGACY_SETTINGS = 'app';

function sampleTrips(ownerId: ID): Trip[] {
  return buildSeedTrips().map((t) => ({ ...t, ownerId }));
}

async function install(accounts: DemoAccounts): Promise<void> {
  if (!db.isIndexedDbAvailable()) return;
  const user = (await accounts.findUser(ACCOUNT.email)) ?? (await accounts.createAccount(ACCOUNT));
  // Whatever happened to the account, the demo credentials keep working.
  await accounts.ensurePassword(ACCOUNT.email, ACCOUNT.password);

  // Trips saved before there were accounts belong to the demo user
  // (old Spanish sample trips are swapped for the current English ones).
  const all = await db.getAll<Trip>(db.STORES.trips);
  const orphans = localizeSampleTrips(all.filter((t) => !t.ownerId)).trips;
  for (const trip of orphans) await db.put(db.STORES.trips, { ...trip, ownerId: user.id });
  const legacy = await db.get<AppSettings>(db.STORES.settings, LEGACY_SETTINGS);
  if (legacy && orphans.length) {
    await new IndexedDbPreferencesRepository().save(user.id, { currentTripId: legacy.currentTripId, rates: legacy.rates, sidebarCollapsed: legacy.sidebarCollapsed });
  }

  const flag = await db.get<{ seeded: boolean }>(db.STORES.settings, DEMO_FLAG);
  const ownsTrips = orphans.length > 0 || all.some((t) => t.ownerId === user.id);
  if (!flag?.seeded && !ownsTrips) for (const trip of sampleTrips(user.id)) await db.put(db.STORES.trips, trip);
  await db.put(db.STORES.settings, { seeded: true }, DEMO_FLAG);
}

export const demoModule: DemoModule = { account: ACCOUNT, install, sampleTrips };
