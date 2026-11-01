import type { DemoAccounts, DemoModule } from '../core/demo';
import type { ID, Trip } from '../domain/models';
import { AppSettings, TripRepository } from './trip.repository';
import { buildSeedTrips, localizeSampleTrips } from './seed';

/**
 * Development-only demo (imported solely by environment.development.ts).
 * Production builds contain none of this, nor the sample trips.
 */

const ACCOUNT = { name: 'Marina Gil', email: 'demo@atlas.studio', password: 'atlas-demo' };
/** Remembers that the demo user already got its sample trips (deleting them is respected). */
const DEMO_FLAG = 'demo';
/** Settings saved before accounts existed. */
const LEGACY_SETTINGS = 'app';

function sampleTrips(ownerId: ID): Trip[] {
  return buildSeedTrips().map((t) => ({ ...t, ownerId }));
}

async function install(accounts: DemoAccounts, trips: TripRepository): Promise<void> {
  const user = (await accounts.findUser(ACCOUNT.email)) ?? (await accounts.createAccount(ACCOUNT));
  // Whatever happened to the account, the credentials shown on the sign-in screen keep working.
  await accounts.ensurePassword(ACCOUNT.email, ACCOUNT.password);

  // Trips saved before there were accounts belong to the demo user
  // (old Spanish sample trips are swapped for the current English ones).
  const all = await trips.loadAllTrips();
  const orphans = localizeSampleTrips(all.filter((t) => !t.ownerId)).trips;
  for (const trip of orphans) await trips.saveTrip({ ...trip, ownerId: user.id });
  const legacy = await trips.loadFlag<AppSettings>(LEGACY_SETTINGS);
  if (legacy && orphans.length) await trips.saveSettings(user.id, { currentTripId: legacy.currentTripId, rates: legacy.rates, sidebarCollapsed: legacy.sidebarCollapsed });

  const flag = await trips.loadFlag<{ seeded: boolean }>(DEMO_FLAG);
  const ownsTrips = orphans.length > 0 || all.some((t) => t.ownerId === user.id);
  if (!flag?.seeded && !ownsTrips) for (const trip of sampleTrips(user.id)) await trips.saveTrip(trip);
  await trips.saveFlag(DEMO_FLAG, { seeded: true });
}

export const demoModule: DemoModule = { account: ACCOUNT, install, sampleTrips };
