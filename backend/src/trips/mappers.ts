import type { CurrencyCode, Scenario } from '@atlas/domain';
import { Prisma } from '../generated/prisma/client';
import type { ExpenseDto } from './dto/expense.dto';
import type { PlanDto } from './dto/plan.dto';
import type { AlternativeDto, AlternativeGroupDto, DestinationDto, RentalDto, ScenarioDto, StayDto } from './dto/scenario.dto';
import type { ReservationDto, TaskDto, TripDto } from './dto/trip.dto';

/**
 * Conversions between database rows and the records the clients use (the
 * same shapes as in @atlas/domain). Optional fields are left out when empty,
 * as the app does, instead of being sent as null.
 */

// ------------------------------------------------------------------ shared

/** ISODate ↔ DATE column (stored at midnight UTC). */
export const toDate = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
export const fromDate = (date: Date): string => date.toISOString().slice(0, 10);
export const optionalDate = (iso: string | undefined): Date | null => (iso ? toDate(iso) : null);

const opt = <K extends string, V>(key: K, value: V | null | undefined): Partial<Record<K, V>> =>
  value === null || value === undefined ? {} : ({ [key]: value } as Record<K, V>);

const money = (amount: Prisma.Decimal, currency: string) => ({ amount: Number(amount), currency: currency as CurrencyCode });
/** The price as entered in another currency, when all three columns are set. */
const original = (amount: Prisma.Decimal | null, currency: string | null, rate: Prisma.Decimal | null) =>
  amount === null || currency === null || rate === null ? undefined : { amount: Number(amount), currency: currency as CurrencyCode, rate: Number(rate) };
const point = (lat: number | null, lng: number | null) => (lat === null || lng === null ? undefined : { lat, lng });
const place = (name: string | null, lat: number | null, lng: number | null) => (name === null || lat === null || lng === null ? undefined : { name, lat, lng });

// ------------------------------------------------------------------ trips

export const tripInclude = {
  reservations: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  tasks: { orderBy: { position: 'asc' } },
} satisfies Prisma.TripInclude;

export type TripRow = Prisma.TripGetPayload<{ include: typeof tripInclude }>;

export function toTripDto(row: TripRow): TripDto {
  const limits = {
    ...opt('stay', row.budgetLimitStay === null ? null : Number(row.budgetLimitStay)),
    ...opt('transport', row.budgetLimitTransport === null ? null : Number(row.budgetLimitTransport)),
    ...opt('activity', row.budgetLimitActivity === null ? null : Number(row.budgetLimitActivity)),
    ...opt('food', row.budgetLimitFood === null ? null : Number(row.budgetLimitFood)),
    ...opt('other', row.budgetLimitOther === null ? null : Number(row.budgetLimitOther)),
  };
  return {
    id: row.id,
    name: row.name,
    country: row.country,
    startDate: fromDate(row.startDate),
    endDate: fromDate(row.endDate),
    travelers: row.travelers,
    currency: row.currency as CurrencyCode,
    budget: { target: Number(row.budgetTarget), categoryLimits: limits },
    status: row.status as TripDto['status'],
    ...opt('coverImage', row.coverImage),
    ownerId: row.ownerId,
    activeScenarioId: row.activeScenarioId,
    primaryScenarioId: row.primaryScenarioId,
    reservations: row.reservations.map(toReservationDto),
    tasks: row.tasks.map(toTaskDto),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function tripColumns(dto: TripDto) {
  const limits = dto.budget.categoryLimits;
  return {
    name: dto.name,
    country: dto.country,
    startDate: toDate(dto.startDate),
    endDate: toDate(dto.endDate),
    travelers: dto.travelers,
    currency: dto.currency,
    budgetTarget: dto.budget.target,
    budgetLimitStay: limits.stay ?? null,
    budgetLimitTransport: limits.transport ?? null,
    budgetLimitActivity: limits.activity ?? null,
    budgetLimitFood: limits.food ?? null,
    budgetLimitOther: limits.other ?? null,
    status: dto.status,
    coverImage: dto.coverImage ?? null,
    activeScenarioId: dto.activeScenarioId,
    primaryScenarioId: dto.primaryScenarioId,
    createdAt: new Date(dto.createdAt),
    updatedAt: new Date(dto.updatedAt),
  };
}

export function toReservationDto(row: Prisma.ReservationGetPayload<object>): ReservationDto {
  return {
    id: row.id,
    scenarioId: row.scenarioId,
    targetType: row.stayId ? 'stay' : row.rentalId ? 'rental' : 'item',
    targetId: (row.stayId ?? row.rentalId ?? row.itineraryItemId)!,
    ...opt('alternativeId', row.alternativeId),
    provider: row.provider,
    ...opt('confirmationCode', row.confirmationCode),
    amount: money(row.amount, row.currency),
    createdAt: row.createdAt.toISOString(),
  };
}

export function reservationColumns(dto: ReservationDto) {
  return {
    scenarioId: dto.scenarioId,
    itineraryItemId: dto.targetType === 'item' ? dto.targetId : null,
    stayId: dto.targetType === 'stay' ? dto.targetId : null,
    rentalId: dto.targetType === 'rental' ? dto.targetId : null,
    alternativeId: dto.alternativeId ?? null,
    provider: dto.provider,
    confirmationCode: dto.confirmationCode ?? null,
    amount: dto.amount.amount,
    currency: dto.amount.currency,
    createdAt: new Date(dto.createdAt),
  };
}

export function toTaskDto(row: Prisma.TaskGetPayload<object>): TaskDto {
  return { id: row.id, title: row.title, done: row.done, ...opt('due', row.due && fromDate(row.due)) };
}

export function taskColumns(dto: TaskDto, position: number) {
  return { position, title: dto.title, done: dto.done, due: optionalDate(dto.due) };
}

// ------------------------------------------------------------------ scenarios

export const scenarioInclude = {
  destinations: { orderBy: { position: 'asc' } },
  stays: { orderBy: { position: 'asc' } },
  rentals: { orderBy: { position: 'asc' } },
  alternativeGroups: { orderBy: { position: 'asc' }, include: { alternatives: { orderBy: { position: 'asc' } } } },
} satisfies Prisma.ScenarioInclude;

export type ScenarioRow = Prisma.ScenarioGetPayload<{ include: typeof scenarioInclude }>;

export function toScenarioDto(row: ScenarioRow): ScenarioDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    ...opt('sourceScenarioId', row.sourceScenarioId),
    destinations: row.destinations.map(toDestinationDto),
    stays: row.stays.map(toStayDto),
    rentals: row.rentals.map(toRentalDto),
    alternativeGroups: row.alternativeGroups.map(toGroupDto),
    createdAt: row.createdAt.toISOString(),
  };
}

function toDestinationDto(row: Prisma.DestinationGetPayload<object>): DestinationDto {
  return {
    id: row.id,
    name: row.name,
    lat: row.lat,
    lng: row.lng,
    ...opt('country', row.country),
    ...opt('notes', row.notes),
    ...(row.dayTrip ? { dayTrip: true } : {}),
    ...opt('timeZone', row.timeZone),
  };
}

export function destinationColumns(dto: DestinationDto, position: number) {
  return { position, name: dto.name, lat: dto.lat, lng: dto.lng, country: dto.country ?? null, notes: dto.notes ?? null, dayTrip: dto.dayTrip ?? false, timeZone: dto.timeZone ?? null };
}

function toStayDto(row: Prisma.StayGetPayload<object>): StayDto {
  return {
    id: row.id,
    destinationId: row.destinationId,
    name: row.name,
    checkIn: fromDate(row.checkIn),
    checkOut: fromDate(row.checkOut),
    ...opt('checkInTime', row.checkInTime),
    ...opt('checkOutTime', row.checkOutTime),
    nightlyRate: money(row.nightlyRateAmount, row.nightlyRateCurrency),
    ...opt('nightlyRateOriginal', original(row.nightlyRateOriginalAmount, row.nightlyRateOriginalCurrency, row.nightlyRateExchangeRate)),
    priceMode: row.priceMode as StayDto['priceMode'],
    rooms: row.rooms,
    ...opt('address', row.address),
    ...opt('location', point(row.locationLat, row.locationLng)),
    ...opt('notes', row.notes),
  };
}

export function stayColumns(dto: StayDto, position: number) {
  return {
    position,
    destinationId: dto.destinationId,
    name: dto.name,
    checkIn: toDate(dto.checkIn),
    checkOut: toDate(dto.checkOut),
    checkInTime: dto.checkInTime ?? null,
    checkOutTime: dto.checkOutTime ?? null,
    nightlyRateAmount: dto.nightlyRate.amount,
    nightlyRateCurrency: dto.nightlyRate.currency,
    nightlyRateOriginalAmount: dto.nightlyRateOriginal?.amount ?? null,
    nightlyRateOriginalCurrency: dto.nightlyRateOriginal?.currency ?? null,
    nightlyRateExchangeRate: dto.nightlyRateOriginal?.rate ?? null,
    priceMode: dto.priceMode ?? 'night',
    // A total is the price of the whole stay: it counts one room.
    rooms: dto.priceMode === 'total' ? 1 : (dto.rooms ?? 1),
    address: dto.address ?? null,
    locationLat: dto.location?.lat ?? null,
    locationLng: dto.location?.lng ?? null,
    notes: dto.notes ?? null,
  };
}

function toRentalDto(row: Prisma.RentalGetPayload<object>): RentalDto {
  return {
    id: row.id,
    ...opt('destinationId', row.destinationId),
    name: row.name,
    ...opt('provider', row.provider),
    ...opt('pickup', place(row.pickupName, row.pickupLat, row.pickupLng)),
    pickupDate: fromDate(row.pickupDate),
    ...opt('pickupTime', row.pickupTime),
    ...opt('pickupZone', row.pickupZone),
    ...opt('dropoff', place(row.dropoffName, row.dropoffLat, row.dropoffLng)),
    dropoffDate: fromDate(row.dropoffDate),
    ...opt('dropoffTime', row.dropoffTime),
    ...opt('dropoffZone', row.dropoffZone),
    priceMode: row.priceMode as RentalDto['priceMode'],
    price: money(row.priceAmount, row.priceCurrency),
    ...opt('priceOriginal', original(row.priceOriginalAmount, row.priceOriginalCurrency, row.priceExchangeRate)),
    ...opt('notes', row.notes),
  };
}

export function rentalColumns(dto: RentalDto, position: number) {
  return {
    position,
    destinationId: dto.destinationId ?? null,
    name: dto.name,
    provider: dto.provider ?? null,
    pickupName: dto.pickup?.name ?? null,
    pickupLat: dto.pickup?.lat ?? null,
    pickupLng: dto.pickup?.lng ?? null,
    pickupDate: toDate(dto.pickupDate),
    pickupTime: dto.pickupTime ?? null,
    pickupZone: dto.pickupZone ?? null,
    dropoffName: dto.dropoff?.name ?? null,
    dropoffLat: dto.dropoff?.lat ?? null,
    dropoffLng: dto.dropoff?.lng ?? null,
    dropoffDate: toDate(dto.dropoffDate),
    dropoffTime: dto.dropoffTime ?? null,
    dropoffZone: dto.dropoffZone ?? null,
    priceMode: dto.priceMode ?? 'day',
    priceAmount: dto.price.amount,
    priceCurrency: dto.price.currency,
    priceOriginalAmount: dto.priceOriginal?.amount ?? null,
    priceOriginalCurrency: dto.priceOriginal?.currency ?? null,
    priceExchangeRate: dto.priceOriginal?.rate ?? null,
    notes: dto.notes ?? null,
  };
}

function toGroupDto(row: ScenarioRow['alternativeGroups'][number]): AlternativeGroupDto {
  return {
    id: row.id,
    kind: row.kind as AlternativeGroupDto['kind'],
    title: row.title,
    targetId: (row.itineraryItemId ?? row.stayId ?? row.rentalId)!,
    selectedAlternativeId: row.selectedAlternativeId ?? row.alternatives[0]?.id ?? '',
    alternatives: row.alternatives.map(toAlternativeDto),
    ...(row.decided ? { decided: true } : {}),
  };
}

/** Columns of a group, without the selected option (set once its options exist). */
export function groupColumns(dto: AlternativeGroupDto, position: number) {
  const on = (kind: 'stay' | 'rental') => (dto.kind === kind ? dto.targetId : null);
  const onPlan = dto.kind === 'transport' || dto.kind === 'activity';
  return { position, kind: dto.kind, title: dto.title, itineraryItemId: onPlan ? dto.targetId : null, stayId: on('stay'), rentalId: on('rental'), decided: dto.decided ?? false };
}

function toAlternativeDto(row: Prisma.AlternativeGetPayload<object>): AlternativeDto {
  return {
    id: row.id,
    title: row.title,
    provider: row.provider,
    details: row.details,
    price: money(row.priceAmount, row.priceCurrency),
    ...opt('startTime', row.startTime),
    ...opt('endTime', row.endTime),
    ...opt('duration', row.duration),
    ...opt('rating', row.rating),
    ...opt('url', row.url),
    ...opt('location', point(row.locationLat, row.locationLng)),
  };
}

export function alternativeColumns(dto: AlternativeDto, position: number) {
  return {
    position,
    title: dto.title,
    provider: dto.provider,
    details: dto.details,
    priceAmount: dto.price.amount,
    priceCurrency: dto.price.currency,
    startTime: dto.startTime ?? null,
    endTime: dto.endTime ?? null,
    duration: dto.duration ?? null,
    rating: dto.rating ?? null,
    url: dto.url ?? null,
    locationLat: dto.location?.lat ?? null,
    locationLng: dto.location?.lng ?? null,
  };
}

/** A scenario with its plans, as the domain functions take it. */
export function toDomainScenario(row: ScenarioRow, plans: Prisma.ItineraryItemGetPayload<object>[]): Scenario {
  return { ...toScenarioDto(row), items: plans.map(toPlanDto) } as Scenario;
}

// ------------------------------------------------------------------ plans

export function toPlanDto(row: Prisma.ItineraryItemGetPayload<object>): PlanDto {
  return {
    id: row.id,
    type: row.type as PlanDto['type'],
    title: row.title,
    ...opt('date', row.date && fromDate(row.date)),
    ...opt('startTime', row.startTime),
    ...opt('endTime', row.endTime),
    ...opt('endDate', row.endDate && fromDate(row.endDate)),
    ...opt('startZone', row.startZone),
    ...opt('endZone', row.endZone),
    ...opt('origin', place(row.originName, row.originLat, row.originLng)),
    ...opt('destinationId', row.destinationId),
    ...opt('location', place(row.locationName, row.locationLat, row.locationLng)),
    cost: money(row.costAmount, row.costCurrency),
    ...opt('costOriginal', original(row.costOriginalAmount, row.costOriginalCurrency, row.costExchangeRate)),
    quantity: row.quantity,
    ...opt('category', row.category as PlanDto['category'] | null),
    ...opt('transportMode', row.transportMode as PlanDto['transportMode'] | null),
    ...opt('segments', row.segments as unknown as PlanDto['segments'] | null),
    ...(row.pinnedLeg ? { pinnedLeg: true } : {}),
    ...opt('subtitle', row.subtitle),
    ...opt('notes', row.notes),
  };
}

export function planColumns(dto: PlanDto, position: number) {
  return {
    position,
    type: dto.type,
    title: dto.title,
    date: optionalDate(dto.date),
    startTime: dto.startTime ?? null,
    endTime: dto.endTime ?? null,
    endDate: optionalDate(dto.endDate),
    startZone: dto.startZone ?? null,
    endZone: dto.endZone ?? null,
    originName: dto.origin?.name ?? null,
    originLat: dto.origin?.lat ?? null,
    originLng: dto.origin?.lng ?? null,
    destinationId: dto.destinationId ?? null,
    locationName: dto.location?.name ?? null,
    locationLat: dto.location?.lat ?? null,
    locationLng: dto.location?.lng ?? null,
    costAmount: dto.cost.amount,
    costCurrency: dto.cost.currency,
    costOriginalAmount: dto.costOriginal?.amount ?? null,
    costOriginalCurrency: dto.costOriginal?.currency ?? null,
    costExchangeRate: dto.costOriginal?.rate ?? null,
    quantity: dto.quantity,
    category: dto.category ?? null,
    transportMode: dto.transportMode ?? null,
    // Plain objects: the DTO instances would carry class metadata into the JSON.
    segments: dto.segments ? (dto.segments.map((leg) => ({ ...leg, from: { ...leg.from }, to: { ...leg.to } })) as Prisma.InputJsonValue) : Prisma.DbNull,
    pinnedLeg: dto.pinnedLeg ?? false,
    subtitle: dto.subtitle ?? null,
    notes: dto.notes ?? null,
  };
}

// ------------------------------------------------------------------ expenses

export function toExpenseDto(row: Prisma.PaymentGetPayload<object>): ExpenseDto {
  return {
    id: row.id,
    reservationId: row.reservationId,
    concept: row.concept,
    amount: money(row.amount, row.currency),
    ...opt('dueDate', row.dueDate && fromDate(row.dueDate)),
    ...opt('dueLabel', row.dueLabel),
    ...opt('paidAt', row.paidAt?.toISOString()),
  };
}

export function expenseColumns(dto: ExpenseDto) {
  return {
    reservationId: dto.reservationId,
    concept: dto.concept,
    amount: dto.amount.amount,
    currency: dto.amount.currency,
    dueDate: optionalDate(dto.dueDate),
    dueLabel: dto.dueLabel ?? null,
    paidAt: dto.paidAt ? new Date(dto.paidAt) : null,
  };
}
