import { duplicateScenario, type Scenario } from '@atlas/domain';
import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../common/api-error';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { assertIdsFree, assertUnique, confirmBookingRemoval, deleteReservations, inTransaction, missingReference, ownedTrip, scenarioOf } from './access';
import { ScenarioDto, ScenarioWithPlansDto } from './dto/scenario.dto';
import {
  alternativeColumns,
  destinationColumns,
  groupColumns,
  planColumns,
  rentalColumns,
  scenarioInclude,
  stayColumns,
  toDomainScenario,
  toPlanDto,
  toScenarioDto,
} from './mappers';

/** Scenarios (ScenarioRecord: route, stays, rentals and comparisons, without the plans). */
@Injectable()
export class ScenariosService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, tripId: string): Promise<ScenarioDto[]> {
    await ownedTrip(this.prisma, userId, tripId);
    const rows = await this.prisma.scenario.findMany({ where: { tripId }, include: scenarioInclude, orderBy: { position: 'asc' } });
    return rows.map(toScenarioDto);
  }

  /**
   * Creates (appended) or replaces a scenario; its plans are kept. Rules:
   * - a stay, rental or option that a booking points at can only disappear with
   *   removeBookings=true, which deletes those booking records and their payments;
   * - the chosen option of a booked plan, stay or rental cannot change;
   * - plans and rentals of a removed destination lose their destination (as in the app).
   */
  async save(userId: string, tripId: string, scenarioId: string, dto: ScenarioDto, removeBookings?: boolean): Promise<ScenarioDto> {
    if (dto.id !== scenarioId) throw apiError(HttpStatus.BAD_REQUEST, 'validation', 'The scenario id in the body must match the URL.');
    const alternatives = dto.alternativeGroups.flatMap((g) => g.alternatives);
    assertUnique(dto.destinations.map((d) => d.id), 'destination');
    assertUnique(dto.stays.map((s) => s.id), 'stay');
    assertUnique(dto.rentals.map((r) => r.id), 'rental');
    assertUnique(dto.alternativeGroups.map((g) => g.id), 'comparison');
    assertUnique(alternatives.map((a) => a.id), 'option');

    const destinationIds = new Set(dto.destinations.map((d) => d.id));
    const stayIds = new Set(dto.stays.map((s) => s.id));
    const rentalIds = new Set(dto.rentals.map((r) => r.id));
    for (const stay of dto.stays) {
      if (!destinationIds.has(stay.destinationId)) throw missingReference(`Stay ${stay.id}: destination ${stay.destinationId} is not in the scenario.`);
    }
    for (const rental of dto.rentals) {
      if (rental.destinationId && !destinationIds.has(rental.destinationId)) throw missingReference(`Rental ${rental.id}: destination ${rental.destinationId} is not in the scenario.`);
      if (rental.dropoffDate < rental.pickupDate) throw apiError(HttpStatus.BAD_REQUEST, 'validation', `Rental ${rental.id}: the drop-off cannot be before the pick-up.`);
    }
    for (const group of dto.alternativeGroups) {
      if (!group.alternatives.some((a) => a.id === group.selectedAlternativeId)) {
        throw apiError(HttpStatus.BAD_REQUEST, 'validation', `Comparison ${group.id}: the chosen option must be one of its options.`);
      }
    }

    await inTransaction(this.prisma, async (tx) => {
      await ownedTrip(tx, userId, tripId);
      const existing = await tx.scenario.findUnique({ where: { id: scenarioId }, include: scenarioInclude });
      if (existing && existing.tripId !== tripId) throw apiError(HttpStatus.NOT_FOUND, 'scenarioNotFound');

      // Ids used by records of other scenarios cannot be taken over.
      const elsewhere = { scenarioId: { not: scenarioId } };
      assertIdsFree(await tx.destination.findMany({ where: { id: { in: [...destinationIds] }, ...elsewhere }, select: { id: true } }), 'destination');
      assertIdsFree(await tx.stay.findMany({ where: { id: { in: [...stayIds] }, ...elsewhere }, select: { id: true } }), 'stay');
      assertIdsFree(await tx.rental.findMany({ where: { id: { in: [...rentalIds] }, ...elsewhere }, select: { id: true } }), 'rental');
      assertIdsFree(await tx.alternativeGroup.findMany({ where: { id: { in: dto.alternativeGroups.map((g) => g.id) }, ...elsewhere }, select: { id: true } }), 'comparison');
      assertIdsFree(await tx.alternative.findMany({ where: { id: { in: alternatives.map((a) => a.id) }, group: elsewhere }, select: { id: true } }), 'option');

      // Comparisons decide a stay or rental of this payload, or a plan already saved in this scenario.
      const planIds = new Set((await tx.itineraryItem.findMany({ where: { scenarioId }, select: { id: true } })).map((p) => p.id));
      for (const group of dto.alternativeGroups) {
        const found = group.kind === 'stay' ? stayIds.has(group.targetId) : group.kind === 'rental' ? rentalIds.has(group.targetId) : planIds.has(group.targetId);
        const what = group.kind === 'stay' || group.kind === 'rental' ? group.kind : 'plan';
        if (!found) throw missingReference(`Comparison ${group.id}: ${what} ${group.targetId} is not in the scenario (save the plan first).`);
      }

      const removed = {
        destinations: existing?.destinations.filter((d) => !destinationIds.has(d.id)).map((d) => d.id) ?? [],
        stays: existing?.stays.filter((s) => !stayIds.has(s.id)).map((s) => s.id) ?? [],
        rentals: existing?.rentals.filter((r) => !rentalIds.has(r.id)).map((r) => r.id) ?? [],
        groups: existing?.alternativeGroups.filter((g) => !dto.alternativeGroups.some((x) => x.id === g.id)).map((g) => g.id) ?? [],
        alternatives:
          existing?.alternativeGroups
            .flatMap((g) => g.alternatives)
            .filter((a) => !alternatives.some((x) => x.id === a.id))
            .map((a) => a.id) ?? [],
      };

      // Bookings this change would leave without their stay, rental or option.
      const bookings = await tx.reservation.findMany({ where: { scenarioId } });
      const orphaned = bookings.filter(
        (r) => (r.stayId && removed.stays.includes(r.stayId)) || (r.rentalId && removed.rentals.includes(r.rentalId)) || (r.alternativeId && removed.alternatives.includes(r.alternativeId)),
      );
      confirmBookingRemoval(orphaned.length, removeBookings, 'This change to the scenario');

      // A booked plan, stay or rental keeps its chosen option.
      const booked = new Set(bookings.filter((r) => !orphaned.includes(r)).map((r) => (r.itineraryItemId ?? r.stayId ?? r.rentalId)!));
      for (const group of dto.alternativeGroups) {
        const before = existing?.alternativeGroups.find((g) => g.id === group.id);
        if (before && before.selectedAlternativeId !== group.selectedAlternativeId && booked.has(group.targetId)) {
          throw apiError(HttpStatus.CONFLICT, 'optionLocked', `Comparison ${group.id}: ${group.targetId} is booked, so its chosen option cannot change.`);
        }
      }

      await deleteReservations(tx, orphaned.map((r) => r.id));

      const position = existing?.position ?? (await tx.scenario.count({ where: { tripId } }));
      const columns = { name: dto.name, description: dto.description, sourceScenarioId: dto.sourceScenarioId ?? null, createdAt: new Date(dto.createdAt) };
      await tx.scenario.upsert({ where: { id: scenarioId }, create: { id: scenarioId, tripId, position, ...columns }, update: columns });

      // Delete what depends on something before the thing itself (references are NO ACTION).
      await tx.alternativeGroup.updateMany({ where: { scenarioId }, data: { selectedAlternativeId: null } });
      await tx.alternative.deleteMany({ where: { id: { in: removed.alternatives } } });
      await tx.alternativeGroup.deleteMany({ where: { id: { in: removed.groups } } });
      await tx.stay.deleteMany({ where: { id: { in: removed.stays } } });
      await tx.rental.deleteMany({ where: { id: { in: removed.rentals } } });
      await tx.itineraryItem.updateMany({ where: { scenarioId, destinationId: { in: removed.destinations } }, data: { destinationId: null } });
      await tx.rental.updateMany({ where: { scenarioId, destinationId: { in: removed.destinations } }, data: { destinationId: null } });
      await tx.destination.deleteMany({ where: { id: { in: removed.destinations } } });

      await this.writeRoute(tx, scenarioId, dto);
      await this.writeComparisons(tx, scenarioId, dto);
    });
    return toScenarioDto(await this.prisma.scenario.findUniqueOrThrow({ where: { id: scenarioId }, include: scenarioInclude }));
  }

  /**
   * Deletes a scenario with its route, stays, rentals, plans and comparisons. A trip keeps
   * at least one scenario, and bookings of the scenario need removeBookings=true.
   */
  async delete(userId: string, tripId: string, scenarioId: string, removeBookings?: boolean): Promise<void> {
    const trip = await ownedTrip(this.prisma, userId, tripId);
    const scenario = await this.prisma.scenario.findFirst({ where: { id: scenarioId, tripId }, select: { id: true } });
    if (!scenario) return; // already gone
    const others = await this.prisma.scenario.findMany({ where: { tripId, id: { not: scenarioId } }, orderBy: { position: 'asc' }, select: { id: true } });
    if (!others.length) throw apiError(HttpStatus.CONFLICT, 'lastScenario');
    const bookings = await this.prisma.reservation.findMany({ where: { scenarioId }, select: { id: true } });
    confirmBookingRemoval(bookings.length, removeBookings, 'Deleting this scenario');

    await inTransaction(this.prisma, async (tx) => {
      await deleteReservations(tx, bookings.map((r) => r.id));
      // The trip falls back to its first remaining scenario, as in the app.
      const fallback = others[0].id;
      if (trip.activeScenarioId === scenarioId || trip.primaryScenarioId === scenarioId) {
        await tx.trip.update({
          where: { id: tripId },
          data: {
            activeScenarioId: trip.activeScenarioId === scenarioId ? fallback : trip.activeScenarioId,
            primaryScenarioId: trip.primaryScenarioId === scenarioId ? fallback : trip.primaryScenarioId,
          },
        });
      }
      await tx.alternativeGroup.updateMany({ where: { scenarioId }, data: { selectedAlternativeId: null } });
      await tx.alternative.deleteMany({ where: { group: { scenarioId } } });
      await tx.alternativeGroup.deleteMany({ where: { scenarioId } });
      await tx.stay.deleteMany({ where: { scenarioId } });
      await tx.rental.deleteMany({ where: { scenarioId } });
      await tx.itineraryItem.deleteMany({ where: { scenarioId } });
      await tx.destination.deleteMany({ where: { scenarioId } });
      await tx.scenario.delete({ where: { id: scenarioId } });
    });
  }

  /**
   * Copies a scenario with new ids (duplicateScenario from @atlas/domain): route,
   * stays, rentals, plans and comparisons. Bookings and payments are never copied.
   */
  async duplicate(userId: string, tripId: string, scenarioId: string, name: string): Promise<ScenarioWithPlansDto> {
    await ownedTrip(this.prisma, userId, tripId);
    const source = await scenarioOf(this.prisma, tripId, scenarioId);
    const row = await this.prisma.scenario.findUniqueOrThrow({ where: { id: source.id }, include: scenarioInclude });
    const plans = await this.prisma.itineraryItem.findMany({ where: { scenarioId }, orderBy: { position: 'asc' } });
    const copy: Scenario = duplicateScenario(toDomainScenario(row, plans), name.trim());

    await inTransaction(this.prisma, async (tx) => {
      const position = await tx.scenario.count({ where: { tripId } });
      await tx.scenario.create({
        data: { id: copy.id, tripId, position, name: copy.name, description: copy.description, sourceScenarioId: copy.sourceScenarioId ?? null, createdAt: new Date(copy.createdAt) },
      });
      await this.writeRoute(tx, copy.id, copy);
      // Plans before the comparisons that point at them.
      for (const [i, plan] of copy.items.entries()) {
        await tx.itineraryItem.create({ data: { id: plan.id, scenarioId: copy.id, ...planColumns(plan, i) } });
      }
      await this.writeComparisons(tx, copy.id, copy);
    });

    const created = await this.prisma.scenario.findUniqueOrThrow({ where: { id: copy.id }, include: scenarioInclude });
    const createdPlans = await this.prisma.itineraryItem.findMany({ where: { scenarioId: copy.id }, orderBy: { position: 'asc' } });
    return { ...toScenarioDto(created), items: createdPlans.map(toPlanDto) };
  }

  /** Upserts the destinations, stays and rentals, in order. */
  private async writeRoute(tx: Prisma.TransactionClient, scenarioId: string, dto: Pick<ScenarioDto, 'destinations' | 'stays' | 'rentals'>): Promise<void> {
    for (const [i, destination] of dto.destinations.entries()) {
      const data = destinationColumns(destination, i);
      await tx.destination.upsert({ where: { id: destination.id }, create: { id: destination.id, scenarioId, ...data }, update: data });
    }
    for (const [i, stay] of dto.stays.entries()) {
      const data = stayColumns(stay, i);
      await tx.stay.upsert({ where: { id: stay.id }, create: { id: stay.id, scenarioId, ...data }, update: data });
    }
    for (const [i, rental] of (dto.rentals ?? []).entries()) {
      const data = rentalColumns(rental, i);
      await tx.rental.upsert({ where: { id: rental.id }, create: { id: rental.id, scenarioId, ...data }, update: data });
    }
  }

  /** Upserts the comparisons and their options, then sets each comparison's chosen option. */
  private async writeComparisons(tx: Prisma.TransactionClient, scenarioId: string, dto: Pick<ScenarioDto, 'alternativeGroups'>): Promise<void> {
    for (const [i, group] of dto.alternativeGroups.entries()) {
      const data = groupColumns(group, i);
      await tx.alternativeGroup.upsert({ where: { id: group.id }, create: { id: group.id, scenarioId, ...data }, update: data });
      for (const [j, option] of group.alternatives.entries()) {
        const optionData = alternativeColumns(option, j);
        await tx.alternative.upsert({ where: { id: option.id }, create: { id: option.id, groupId: group.id, ...optionData }, update: { groupId: group.id, ...optionData } });
      }
      await tx.alternativeGroup.update({ where: { id: group.id }, data: { selectedAlternativeId: group.selectedAlternativeId } });
    }
  }
}
