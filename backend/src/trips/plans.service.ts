import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { assertIdsFree, confirmBookingRemoval, deleteReservations, inTransaction, missingReference, ownedTrip, scenarioOf } from './access';
import { PlanDto } from './dto/plan.dto';
import { planColumns, toPlanDto } from './mappers';

/** Plans: the itinerary items of a scenario. */
@Injectable()
export class PlansService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, tripId: string, scenarioId: string): Promise<PlanDto[]> {
    await ownedTrip(this.prisma, userId, tripId);
    await scenarioOf(this.prisma, tripId, scenarioId);
    const rows = await this.prisma.itineraryItem.findMany({ where: { scenarioId }, orderBy: { position: 'asc' } });
    return rows.map(toPlanDto);
  }

  /** Creates (appended) or replaces a plan. */
  async save(userId: string, tripId: string, scenarioId: string, planId: string, dto: PlanDto): Promise<PlanDto> {
    if (dto.id !== planId) throw apiError(HttpStatus.BAD_REQUEST, 'validation', 'The plan id in the body must match the URL.');
    const saved = await inTransaction(this.prisma, async (tx) => {
      await ownedTrip(tx, userId, tripId);
      await scenarioOf(tx, tripId, scenarioId);
      const existing = await tx.itineraryItem.findUnique({ where: { id: planId }, select: { scenarioId: true, position: true } });
      if (existing && existing.scenarioId !== scenarioId) assertIdsFree([{ id: planId }], 'plan');
      if (dto.destinationId) {
        const destination = await tx.destination.findFirst({ where: { id: dto.destinationId, scenarioId }, select: { id: true } });
        if (!destination) throw missingReference(`Plan ${planId}: destination ${dto.destinationId} is not in the scenario.`);
      }
      const position = existing?.position ?? (await tx.itineraryItem.count({ where: { scenarioId } }));
      const data = planColumns(dto, position);
      return tx.itineraryItem.upsert({ where: { id: planId }, create: { id: planId, scenarioId, ...data }, update: data });
    });
    return toPlanDto(saved);
  }

  /**
   * Deletes a plan and its comparison. If it is booked, the client must confirm
   * with removeBookings=true, which deletes the booking record and its payments.
   */
  async delete(userId: string, tripId: string, scenarioId: string, planId: string, removeBookings?: boolean): Promise<void> {
    await ownedTrip(this.prisma, userId, tripId);
    await scenarioOf(this.prisma, tripId, scenarioId);
    const plan = await this.prisma.itineraryItem.findFirst({ where: { id: planId, scenarioId }, select: { id: true } });
    if (!plan) return; // already gone
    const bookings = await this.prisma.reservation.findMany({ where: { itineraryItemId: planId }, select: { id: true } });
    confirmBookingRemoval(bookings.length, removeBookings, 'Deleting this plan');

    await inTransaction(this.prisma, async (tx) => {
      await deleteReservations(tx, bookings.map((r) => r.id));
      // Its comparisons go too (their options in cascade), then the plan.
      await tx.alternativeGroup.updateMany({ where: { itineraryItemId: planId }, data: { selectedAlternativeId: null } });
      await tx.alternativeGroup.deleteMany({ where: { itineraryItemId: planId } });
      await tx.itineraryItem.delete({ where: { id: planId } });
    });
  }

  /** Sets the order of a scenario's plans: `planIds` must list each of them once. */
  async reorder(userId: string, tripId: string, scenarioId: string, planIds: string[]): Promise<PlanDto[]> {
    await ownedTrip(this.prisma, userId, tripId);
    await scenarioOf(this.prisma, tripId, scenarioId);
    const current = (await this.prisma.itineraryItem.findMany({ where: { scenarioId }, select: { id: true } })).map((p) => p.id);
    const same = planIds.length === current.length && new Set(planIds).size === planIds.length && planIds.every((id) => current.includes(id));
    if (!same) throw apiError(HttpStatus.BAD_REQUEST, 'validation', 'planIds must list every plan of the scenario exactly once.');
    await inTransaction(this.prisma, async (tx) => {
      for (const [position, id] of planIds.entries()) await tx.itineraryItem.update({ where: { id }, data: { position } });
    });
    return this.list(userId, tripId, scenarioId);
  }
}
