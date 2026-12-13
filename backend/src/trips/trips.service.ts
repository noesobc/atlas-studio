import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../common/api-error';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { assertIdsFree, assertUnique, confirmBookingRemoval, deleteReservations, inTransaction, missingReference, ownedTrip } from './access';
import { ReservationDto, TripDto } from './dto/trip.dto';
import { reservationColumns, taskColumns, toTripDto, tripColumns, tripInclude } from './mappers';

/** Trips (TripRecord: the trip with its bookings and tasks, without scenarios or expenses). */
@Injectable()
export class TripsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<TripDto[]> {
    const rows = await this.prisma.trip.findMany({ where: { ownerId: userId }, include: tripInclude, orderBy: { createdAt: 'asc' } });
    return rows.map(toTripDto);
  }

  async get(userId: string, tripId: string): Promise<TripDto> {
    await ownedTrip(this.prisma, userId, tripId);
    return toTripDto(await this.prisma.trip.findUniqueOrThrow({ where: { id: tripId }, include: tripInclude }));
  }

  /**
   * Creates or replaces a trip; its scenarios and expenses are kept. The list of
   * bookings and tasks replaces the stored one: a booking left out is deleted
   * with its payments (removing a booking record is itself the explicit action).
   */
  async save(userId: string, tripId: string, dto: TripDto): Promise<TripDto> {
    if (dto.id !== tripId) throw apiError(HttpStatus.BAD_REQUEST, 'validation', 'The trip id in the body must match the URL.');
    assertUnique(dto.reservations.map((r) => r.id), 'booking');
    assertUnique(dto.tasks.map((t) => t.id), 'task');

    await inTransaction(this.prisma, async (tx) => {
      const existing = await tx.trip.findUnique({ where: { id: tripId }, select: { ownerId: true } });
      if (existing && existing.ownerId !== userId) throw apiError(HttpStatus.NOT_FOUND, 'tripNotFound');

      const columns = tripColumns(dto);
      await tx.trip.upsert({ where: { id: tripId }, create: { id: tripId, ownerId: userId, ...columns }, update: columns });

      // Tasks.
      const taskIds = dto.tasks.map((t) => t.id);
      assertIdsFree(await tx.task.findMany({ where: { id: { in: taskIds }, tripId: { not: tripId } }, select: { id: true } }), 'task');
      await tx.task.deleteMany({ where: { tripId, id: { notIn: taskIds } } });
      for (const [i, task] of dto.tasks.entries()) {
        const data = taskColumns(task, i);
        await tx.task.upsert({ where: { id: task.id }, create: { id: task.id, tripId, ...data }, update: data });
      }

      // Bookings: removed ones go with their payments; the others must point inside this trip.
      const reservationIds = dto.reservations.map((r) => r.id);
      assertIdsFree(await tx.reservation.findMany({ where: { id: { in: reservationIds }, tripId: { not: tripId } }, select: { id: true } }), 'booking');
      const removed = await tx.reservation.findMany({ where: { tripId, id: { notIn: reservationIds } }, select: { id: true } });
      await deleteReservations(tx, removed.map((r) => r.id));

      const targets = new Set<string>();
      for (const reservation of dto.reservations) {
        const key = `${reservation.scenarioId}/${reservation.targetId}`;
        if (targets.has(key)) throw apiError(HttpStatus.BAD_REQUEST, 'validation', `Two bookings for the same ${reservation.targetType} ${reservation.targetId}.`);
        targets.add(key);
        await this.checkReservation(tx, tripId, reservation);
        const data = reservationColumns(reservation);
        await tx.reservation.upsert({ where: { id: reservation.id }, create: { id: reservation.id, tripId, ...data }, update: data });
      }
    });
    return this.get(userId, tripId);
  }

  /** Deletes a trip with everything in it; if it holds bookings, the client must confirm with removeBookings. */
  async delete(userId: string, tripId: string, removeBookings?: boolean): Promise<void> {
    await ownedTrip(this.prisma, userId, tripId);
    await this.deleteTrips(userId, [tripId], removeBookings, 'Deleting this trip');
  }

  /** Deletes every trip of the user (with the same booking confirmation). */
  async deleteAll(userId: string, removeBookings?: boolean): Promise<void> {
    const trips = await this.prisma.trip.findMany({ where: { ownerId: userId }, select: { id: true } });
    await this.deleteTrips(userId, trips.map((t) => t.id), removeBookings, 'Deleting your trips');
  }

  private async deleteTrips(userId: string, tripIds: string[], removeBookings: boolean | undefined, what: string): Promise<void> {
    if (!tripIds.length) return;
    const bookings = await this.prisma.reservation.count({ where: { tripId: { in: tripIds } } });
    confirmBookingRemoval(bookings, removeBookings, what);
    await inTransaction(this.prisma, async (tx) => {
      // Payments and bookings first: they reference plans, stays, rentals, options and scenarios with NO ACTION keys.
      await tx.payment.deleteMany({ where: { tripId: { in: tripIds } } });
      await tx.reservation.deleteMany({ where: { tripId: { in: tripIds } } });
      // The rest of the trip is composition and goes in cascade.
      await tx.trip.deleteMany({ where: { id: { in: tripIds }, ownerId: userId } });
    });
  }

  /** A booking must point at a scenario of the trip, a plan, stay or rental of that scenario and, if any, an option compared for it. */
  private async checkReservation(tx: Prisma.TransactionClient, tripId: string, r: ReservationDto): Promise<void> {
    const scenario = await tx.scenario.findFirst({ where: { id: r.scenarioId, tripId }, select: { id: true } });
    if (!scenario) throw missingReference(`Booking ${r.id}: scenario ${r.scenarioId} is not in this trip (save the scenario first).`);
    const where = { id: r.targetId, scenarioId: r.scenarioId };
    const target =
      r.targetType === 'item'
        ? await tx.itineraryItem.findFirst({ where, select: { id: true } })
        : r.targetType === 'rental'
          ? await tx.rental.findFirst({ where, select: { id: true } })
          : await tx.stay.findFirst({ where, select: { id: true } });
    if (!target) throw missingReference(`Booking ${r.id}: ${r.targetType === 'item' ? 'plan' : r.targetType} ${r.targetId} is not in scenario ${r.scenarioId}.`);
    if (r.alternativeId) {
      const targetColumn = r.targetType === 'item' ? { itineraryItemId: r.targetId } : r.targetType === 'rental' ? { rentalId: r.targetId } : { stayId: r.targetId };
      const option = await tx.alternative.findFirst({ where: { id: r.alternativeId, group: { scenarioId: r.scenarioId, ...targetColumn } }, select: { id: true } });
      if (!option) throw missingReference(`Booking ${r.id}: option ${r.alternativeId} is not compared for ${r.targetId}.`);
    }
  }
}
