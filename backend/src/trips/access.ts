import { HttpStatus } from '@nestjs/common';
import { apiError } from '../common/api-error';
import type { Prisma, Scenario, Trip } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

export type Db = PrismaService | Prisma.TransactionClient;

/** Runs the writes of one request atomically. */
export function inTransaction<T>(prisma: PrismaService, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn, { maxWait: 10_000, timeout: 30_000 });
}

/** The trip if it belongs to the user; otherwise 404, whether it exists or not. */
export async function ownedTrip(db: Db, userId: string, tripId: string): Promise<Trip> {
  const trip = await db.trip.findFirst({ where: { id: tripId, ownerId: userId } });
  if (!trip) throw apiError(HttpStatus.NOT_FOUND, 'tripNotFound');
  return trip;
}

export async function scenarioOf(db: Db, tripId: string, scenarioId: string): Promise<Scenario> {
  const scenario = await db.scenario.findFirst({ where: { id: scenarioId, tripId } });
  if (!scenario) throw apiError(HttpStatus.NOT_FOUND, 'scenarioNotFound');
  return scenario;
}

/** Booking records are only deleted with their payments (payments first: they reference the booking). */
export async function deleteReservations(tx: Prisma.TransactionClient, reservationIds: string[]): Promise<void> {
  if (!reservationIds.length) return;
  await tx.payment.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await tx.reservation.deleteMany({ where: { id: { in: reservationIds } } });
}

/** Ids are unique across the database: one used by a record outside `scope` cannot be taken over. */
export function assertIdsFree(taken: { id: string }[], what: string): void {
  if (taken.length) throw apiError(HttpStatus.CONFLICT, 'idConflict', `The ${what} id ${taken[0].id} is already used by another record.`);
}

export function assertUnique(ids: string[], what: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw apiError(HttpStatus.BAD_REQUEST, 'validation', `The ${what} id ${id} appears twice.`);
    seen.add(id);
  }
}

export const missingReference = (message: string) => apiError(HttpStatus.BAD_REQUEST, 'referenceNotFound', message);

/** Refuses a change that would delete booking records unless the client confirmed it. */
export function confirmBookingRemoval(count: number, confirmed: boolean | undefined, what: string): void {
  if (count && !confirmed) {
    throw apiError(HttpStatus.CONFLICT, 'bookingExists', `${what} would delete ${count} booking record(s) and their payments; repeat with removeBookings=true to confirm.`);
  }
}
