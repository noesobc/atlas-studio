import { HttpClient, HttpParams } from '@angular/common/http';
import { EnvironmentProviders, inject, makeEnvironmentProviders } from '@angular/core';
import type {
  Alternative,
  AlternativeGroup,
  Destination,
  GeoPoint,
  ID,
  ItineraryItem,
  Money,
  OriginalPrice,
  Payment,
  Place,
  Rental,
  Reservation,
  Scenario,
  Stay,
  Task,
} from '@atlas/domain';
import { firstValueFrom, Observable } from 'rxjs';
import { API_URL, apiErrorCode } from '../core/api/api';
import {
  API_REPOSITORIES,
  AppSettings,
  DeleteOptions,
  ExpensesRepository,
  PlansRepository,
  PreferencesRepository,
  RepositorySet,
  ScenarioRecord,
  ScenariosRepository,
  TripRecord,
  TripsRepository,
} from './repositories';

/**
 * The repositories on the API (backend/README.md, "Endpoints"). The server
 * knows the user from the access token, so `ownerId` and `userId` arguments
 * are not sent. Bodies only carry the fields the API accepts (it rejects
 * unknown ones), with amounts rounded to cents as the database stores them.
 */

const send = <T>(request: Observable<T>): Promise<T> => firstValueFrom(request);

/** Deleting something already gone (or in a trip already gone) is fine. */
async function deleted(request: Observable<unknown>): Promise<void> {
  try {
    await firstValueFrom(request);
  } catch (error) {
    if (apiErrorCode(error) !== 'tripNotFound' && apiErrorCode(error) !== 'scenarioNotFound') throw error;
  }
}

const confirmBookings = (options?: DeleteOptions) => (options?.removeBookings ? new HttpParams().set('removeBookings', 'true') : undefined);

// ------------------------------------------------------------------ bodies

const money = (m: Money): Money => ({ amount: Math.round(m.amount * 100) / 100, currency: m.currency });
/** A price as entered (in another currency) and the rate used to convert it. */
const original = (o: OriginalPrice | undefined): OriginalPrice | undefined => (o ? { amount: Math.round(o.amount * 100) / 100, currency: o.currency, rate: o.rate } : undefined);
const point = (p: GeoPoint | undefined): GeoPoint | undefined => (p ? { lat: p.lat, lng: p.lng } : undefined);
const place = (p: Place | undefined): Place | undefined => (p ? { name: p.name, lat: p.lat, lng: p.lng } : undefined);

function reservationBody(r: Reservation) {
  const { id, scenarioId, targetType, targetId, alternativeId, provider, confirmationCode, createdAt } = r;
  return { id, scenarioId, targetType, targetId, alternativeId, provider, confirmationCode, amount: money(r.amount), createdAt };
}

const taskBody = ({ id, title, done, due }: Task) => ({ id, title, done, due });

function tripBody(t: TripRecord) {
  const { id, name, country, startDate, endDate, travelers, currency, status, coverImage, ownerId, activeScenarioId, primaryScenarioId, createdAt, updatedAt } = t;
  return {
    id,
    name,
    country,
    startDate,
    endDate,
    travelers,
    currency,
    budget: { target: Math.round(t.budget.target * 100) / 100, categoryLimits: { ...t.budget.categoryLimits } },
    status,
    coverImage,
    ownerId,
    activeScenarioId,
    primaryScenarioId,
    reservations: t.reservations.map(reservationBody),
    tasks: t.tasks.map(taskBody),
    createdAt,
    updatedAt,
  };
}

const destinationBody = ({ id, name, lat, lng, country, notes, dayTrip, timeZone }: Destination) => ({ id, name, lat, lng, country, notes, dayTrip, timeZone });

function stayBody(s: Stay) {
  const { id, destinationId, name, checkIn, checkOut, checkInTime, checkOutTime, address, notes } = s;
  return { id, destinationId, name, checkIn, checkOut, checkInTime, checkOutTime, nightlyRate: money(s.nightlyRate), nightlyRateOriginal: original(s.nightlyRateOriginal), priceMode: s.priceMode ?? 'night', rooms: s.rooms ?? 1, address, location: point(s.location), notes };
}

function rentalBody(r: Rental) {
  const { id, destinationId, name, provider, pickupDate, pickupTime, pickupZone, dropoffDate, dropoffTime, dropoffZone, notes } = r;
  return {
    id,
    destinationId,
    name,
    provider,
    pickup: place(r.pickup),
    pickupDate,
    pickupTime,
    pickupZone,
    dropoff: place(r.dropoff),
    dropoffDate,
    dropoffTime,
    dropoffZone,
    priceMode: r.priceMode ?? 'day',
    price: money(r.price),
    priceOriginal: original(r.priceOriginal),
    notes,
  };
}

function alternativeBody(a: Alternative) {
  const { id, title, provider, details, startTime, endTime, duration, rating, url } = a;
  return { id, title, provider, details, price: money(a.price), startTime, endTime, duration, rating, url, location: point(a.location) };
}

function groupBody(g: AlternativeGroup) {
  const { id, kind, title, targetId, selectedAlternativeId, decided } = g;
  return { id, kind, title, targetId, selectedAlternativeId, alternatives: g.alternatives.map(alternativeBody), decided };
}

function scenarioBody(s: ScenarioRecord) {
  const { id, name, description, sourceScenarioId, createdAt } = s;
  return {
    id,
    name,
    description,
    sourceScenarioId,
    destinations: s.destinations.map(destinationBody),
    stays: s.stays.map(stayBody),
    rentals: (s.rentals ?? []).map(rentalBody),
    alternativeGroups: s.alternativeGroups.map(groupBody),
    createdAt,
  };
}

function planBody(p: ItineraryItem) {
  const { id, type, title, date, startTime, endTime, endDate, startZone, endZone, destinationId, quantity, category, transportMode, segments, pinnedLeg, subtitle, notes } = p;
  return {
    id,
    type,
    title,
    date,
    startTime,
    endTime,
    endDate,
    startZone,
    endZone,
    origin: place(p.origin),
    destinationId,
    location: place(p.location),
    cost: money(p.cost),
    costOriginal: original(p.costOriginal),
    quantity,
    category,
    transportMode,
    segments: segments?.map((leg) => ({ ...leg, from: place(leg.from)!, to: place(leg.to)! })),
    pinnedLeg: pinnedLeg || undefined,
    subtitle,
    notes,
  };
}

function expenseBody(p: Payment) {
  const { id, reservationId, concept, dueDate, dueLabel, paidAt } = p;
  return { id, reservationId, concept, amount: money(p.amount), dueDate, dueLabel, paidAt };
}

// ------------------------------------------------------------------ repositories

export class HttpTripsRepository implements TripsRepository {
  constructor(
    private readonly http: HttpClient,
    private readonly api: string,
  ) {}

  list(_ownerId: ID): Promise<TripRecord[]> {
    return send(this.http.get<TripRecord[]>(`${this.api}/trips`));
  }

  async save(trip: TripRecord): Promise<void> {
    await send(this.http.put(`${this.api}/trips/${trip.id}`, tripBody(trip)));
  }

  delete(tripId: ID, options?: DeleteOptions): Promise<void> {
    return deleted(this.http.delete(`${this.api}/trips/${tripId}`, { params: confirmBookings(options) }));
  }

  /** Every trip of the signed-in user, bookings included (an explicit action). */
  async deleteAllOf(_ownerId: ID): Promise<void> {
    await send(this.http.delete(`${this.api}/trips`, { params: confirmBookings({ removeBookings: true }) }));
  }
}

export class HttpScenariosRepository implements ScenariosRepository {
  constructor(
    private readonly http: HttpClient,
    private readonly api: string,
  ) {}

  list(tripId: ID): Promise<ScenarioRecord[]> {
    return send(this.http.get<ScenarioRecord[]>(`${this.api}/trips/${tripId}/scenarios`));
  }

  async save(tripId: ID, scenario: ScenarioRecord): Promise<void> {
    await send(this.http.put(`${this.api}/trips/${tripId}/scenarios/${scenario.id}`, scenarioBody(scenario)));
  }

  delete(tripId: ID, scenarioId: ID): Promise<void> {
    return deleted(this.http.delete(`${this.api}/trips/${tripId}/scenarios/${scenarioId}`));
  }

  /** The server copies it (POST …/duplicate), so its comparisons and plans are stored together. */
  duplicate(tripId: ID, scenarioId: ID, name: string): Promise<Scenario> {
    return send(this.http.post<Scenario>(`${this.api}/trips/${tripId}/scenarios/${scenarioId}/duplicate`, { name }));
  }
}

export class HttpPlansRepository implements PlansRepository {
  constructor(
    private readonly http: HttpClient,
    private readonly api: string,
  ) {}

  list(tripId: ID, scenarioId: ID): Promise<ItineraryItem[]> {
    return send(this.http.get<ItineraryItem[]>(`${this.plans(tripId, scenarioId)}`));
  }

  async save(tripId: ID, scenarioId: ID, plan: ItineraryItem): Promise<void> {
    await send(this.http.put(`${this.plans(tripId, scenarioId)}/${plan.id}`, planBody(plan)));
  }

  delete(tripId: ID, scenarioId: ID, planId: ID): Promise<void> {
    return deleted(this.http.delete(`${this.plans(tripId, scenarioId)}/${planId}`));
  }

  async reorder(tripId: ID, scenarioId: ID, planIds: ID[]): Promise<void> {
    await send(this.http.put(`${this.plans(tripId, scenarioId)}/order`, { planIds }));
  }

  private plans(tripId: ID, scenarioId: ID): string {
    return `${this.api}/trips/${tripId}/scenarios/${scenarioId}/plans`;
  }
}

export class HttpExpensesRepository implements ExpensesRepository {
  constructor(
    private readonly http: HttpClient,
    private readonly api: string,
  ) {}

  list(tripId: ID): Promise<Payment[]> {
    return send(this.http.get<Payment[]>(`${this.api}/trips/${tripId}/expenses`));
  }

  async save(tripId: ID, expense: Payment): Promise<void> {
    await send(this.http.put(`${this.api}/trips/${tripId}/expenses/${expense.id}`, expenseBody(expense)));
  }

  delete(tripId: ID, expenseId: ID): Promise<void> {
    return deleted(this.http.delete(`${this.api}/trips/${tripId}/expenses/${expenseId}`));
  }
}

export class HttpPreferencesRepository implements PreferencesRepository {
  constructor(
    private readonly http: HttpClient,
    private readonly api: string,
  ) {}

  load(_userId: ID): Promise<Partial<AppSettings>> {
    return send(this.http.get<AppSettings>(`${this.api}/users/me/preferences`));
  }

  async save(_userId: ID, settings: AppSettings): Promise<void> {
    const body = { currentTripId: settings.currentTripId, rates: settings.rates, sidebarCollapsed: settings.sidebarCollapsed };
    try {
      await send(this.http.put(`${this.api}/users/me/preferences`, body));
    } catch (error) {
      // The current trip may have been deleted meanwhile: keep the rest.
      if (apiErrorCode(error) !== 'tripNotFound') throw error;
      await send(this.http.put(`${this.api}/users/me/preferences`, { ...body, currentTripId: null }));
    }
  }

  /** The API deletes them with the account. */
  async delete(_userId: ID): Promise<void> {}
}

/** Provides API_REPOSITORIES, the HTTP repositories against environment.apiUrl. */
export function provideApiRepositories(): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: API_REPOSITORIES,
      useFactory: (): RepositorySet => {
        const http = inject(HttpClient);
        const api = inject(API_URL);
        return {
          kind: 'api',
          trips: new HttpTripsRepository(http, api),
          scenarios: new HttpScenariosRepository(http, api),
          plans: new HttpPlansRepository(http, api),
          expenses: new HttpExpensesRepository(http, api),
          preferences: new HttpPreferencesRepository(http, api),
        };
      },
    },
  ]);
}
