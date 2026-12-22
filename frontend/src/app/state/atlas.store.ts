import { activeLocale, t } from '../core/i18n/locale';
import { isPlatformBrowser } from '@angular/common';
import { computed, effect, inject, Injectable, PLATFORM_ID, signal, untracked } from '@angular/core';
import { apiErrorCode } from '../core/api/api';
import { AuthService, normalizeEmail } from '../core/auth/auth.service';
import { DEMO } from '../core/demo';
import { AppSettings } from '../data/repositories';
import { TripSync } from './trip-sync';
import { addDays, Alternative, AlternativeGroup, applyAlternative, budgetLines, BudgetSummary, buildDays, convert, CURRENCIES, currenciesInUse, CurrencyCode, currencyName, currencySymbol, DEFAULT_RATES, Destination, diffDays, emptyScenario, ExchangeRates, findConflicts, ID, isBuiltInCurrency, isCurrencyCode, ISODate, ItineraryItem, itemInTripCurrency, migrateTripZones, Money, moveItem, Payment, pendingPayments, removeDestination, Rental, rentalDayPrice, rentalInTripCurrency, repriceScenario, Reservation, sentenceDayLabel, ReservationTargetType, resolveConflicts, Scenario, shiftScenario, Stay, STATUS_LABELS, stayInTripCurrency, stayNightPrice, summarize, today, Trip, TripStatus, uid, withDestinationZone, withRentalZones, withInferredArrival, withSegments, withZones } from '@atlas/domain';
import { ToastService } from '../core/toast.service';

export interface NewTripDraft {
  name: string;
  country: string;
  startDate: ISODate;
  endDate: ISODate;
  travelers: number;
  currency: CurrencyCode;
  target: number;
  /** Cover photo as a data URL (already resized); optional. */
  coverImage?: string;
  /** Ordered stops. Only stops with nights get a dated stay; day trips never do. */
  route: { name: string; lat: number; lng: number; country?: string; nights: number | null; dayTrip?: boolean }[];
}

export type TripInfoPatch = Partial<Pick<Trip, 'name' | 'country' | 'startDate' | 'endDate' | 'travelers' | 'currency' | 'status' | 'coverImage'>> & {
  target?: number;
};

/** Loading the signed-in user's trips: in progress, done, or failed (the screens show a retry). */
export type LoadStatus = 'loading' | 'ready' | 'error';

/** A currency offered in forms: name and symbol in the active language. */
export interface CurrencyOption {
  code: CurrencyCode;
  symbol: string;
  name: string;
  /** Added by the user (any ISO 4217 code); built-in ones are always there. */
  custom: boolean;
}

export type AddCurrencyResult = 'added' | 'invalidCode' | 'exists' | 'invalidRate';
export type RemoveCurrencyResult = 'removed' | 'inUse' | 'builtIn' | 'unknown';

/** A booking to record, with the payments already made or still due. */
export interface BookingInput {
  provider: string;
  confirmationCode?: string;
  amount: Money;
  /** The compared option booked; defaults to the chosen one. */
  alternativeId?: ID;
  payments: { concept: string; amount: Money; dueDate?: ISODate; dueLabel?: string; paid: boolean }[];
}

/** A booking as its element's form edits it: its payments keep their ids. */
export interface BookingEdit extends BookingInput {
  payments: (BookingInput['payments'][number] & { id?: ID })[];
}

/**
 * Single source of truth. Components read signals and call intent methods;
 * every mutation produces a new Trip object, shown at once and sent to the
 * repositories through TripSync (which keeps failed writes for a retry).
 */
@Injectable({ providedIn: 'root' })
export class AtlasStore {
  private readonly sync = inject(TripSync);
  private readonly toast = inject(ToastService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly auth = inject(AuthService);
  /** Sample data, only present in development builds. */
  private readonly demo = inject(DEMO);
  /** Only the demo account can restore the sample trips. */
  readonly isDemoUser = computed(() => {
    const email = this.auth.user()?.email;
    return !!this.demo && !!email && normalizeEmail(email) === normalizeEmail(this.demo.account.email);
  });
  /** Owner of the trips currently loaded. */
  private userId: string | null = null;
  private loading: Promise<void> = Promise.resolve();

  private readonly _trips = signal<Trip[]>([]);
  private readonly _currentTripId = signal<ID | null>(null);
  private readonly _rates = signal<ExchangeRates>(DEFAULT_RATES);
  private readonly _status = signal<LoadStatus>('loading');
  readonly sidebarCollapsed = signal(false);

  readonly status = this._status.asReadonly();
  /** The user's trips are in memory. */
  readonly loaded = computed(() => this._status() === 'ready');
  /** Some changes could not be saved yet (see retrySave). */
  readonly saveFailed = this.sync.failed;
  /** Text for that error: the API's reason when the app already has words for it. */
  readonly saveFailedKey = computed(() => SAVE_ERROR_KEYS[apiErrorCode(this.sync.lastError()) ?? ''] ?? 'shared.store.saveFailed');
  readonly rates = this._rates.asReadonly();

  /** Every currency something of the user is priced in, across all their trips. */
  readonly usedCurrencies = computed(() => currenciesInUse(this._trips()));

  /** Currencies the user added: their rate is kept with the built-in ones. */
  readonly customCurrencies = computed(() =>
    Object.keys(this._rates())
      .filter((code) => !isBuiltInCurrency(code))
      .sort(),
  );

  /**
   * Currencies for the forms: the built-in ones, then the ones the user added,
   * then any other a trip already uses (so a select never shows an empty value).
   * Names follow the active language: translated for the built-in ones, from
   * Intl for the rest.
   */
  readonly currencyOptions = computed<CurrencyOption[]>(() => {
    const builtIn = CURRENCIES.map((c) => ({ code: c.code, symbol: c.symbol, name: t(`shared.currencies.${c.code}`), custom: false }));
    const others = new Set([...this.customCurrencies(), ...this.usedCurrencies()]);
    const added = [...others]
      .filter((code) => !isBuiltInCurrency(code) && isCurrencyCode(code))
      .sort()
      .map((code) => ({ code, symbol: currencySymbol(code), name: currencyName(code), custom: true }));
    return [...builtIn, ...added];
  });

  readonly trips = computed(() =>
    [...this._trips()].sort((a, b) => {
      const rank = (t: Trip) => (this.statusOf(t) === 'finished' ? 1 : 0);
      return rank(a) - rank(b) || a.startDate.localeCompare(b.startDate);
    }),
  );

  readonly currentTrip = computed(() => {
    const trips = this._trips();
    return trips.find((t) => t.id === this._currentTripId()) ?? this.trips()[0] ?? null;
  });

  readonly activeScenario = computed(() => {
    const trip = this.currentTrip();
    if (!trip) return null;
    return trip.scenarios.find((s) => s.id === trip.activeScenarioId) ?? trip.scenarios[0] ?? null;
  });

  readonly summary = computed<BudgetSummary | null>(() => {
    const trip = this.currentTrip();
    const scenario = this.activeScenario();
    return trip && scenario ? summarize(trip, scenario, this._rates()) : null;
  });

  readonly lines = computed(() => {
    const trip = this.currentTrip();
    const scenario = this.activeScenario();
    return trip && scenario ? budgetLines(trip, scenario, this._rates()) : [];
  });

  readonly pending = computed(() => {
    const trip = this.currentTrip();
    const scenario = this.activeScenario();
    return trip && scenario ? pendingPayments(trip, scenario, this._rates()) : [];
  });

  readonly days = computed(() => {
    const trip = this.currentTrip();
    const scenario = this.activeScenario();
    return trip && scenario ? buildDays(trip, scenario) : [];
  });

  readonly conflicts = computed(() => {
    const scenario = this.activeScenario();
    return scenario ? findConflicts(scenario) : [];
  });

  /** Next trip that has not finished yet. */
  readonly nextTrip = computed(() => {
    const now = today();
    return this.trips().find((t) => t.endDate >= now) ?? null;
  });

  constructor() {
    // Trips follow the signed-in user: sign-in loads theirs, sign-out clears them.
    effect(() => {
      const id = this.auth.user()?.id ?? null;
      untracked(() => this.switchUser(id));
    });
  }

  /** Resolves when the current user's trips are in memory. */
  whenLoaded(): Promise<void> {
    return this.loading;
  }

  private switchUser(id: string | null): void {
    if (id === this.userId && this._status() !== 'loading') return;
    this.userId = id;
    this._trips.set([]);
    this._currentTripId.set(null);
    this._rates.set(DEFAULT_RATES);
    this.sync.discard();
    if (!id || !this.isBrowser) {
      this._status.set('ready');
      this.loading = Promise.resolve();
      return;
    }
    this.loading = this.load(id);
  }

  /** Loads the user's trips again (the "Retry" of the error state). */
  reload(): Promise<void> {
    if (!this.userId || !this.isBrowser) return Promise.resolve();
    this.loading = this.load(this.userId);
    return this.loading;
  }

  /** Sends again the changes that could not be saved. */
  retrySave(): Promise<void> {
    return this.sync.retry();
  }

  // ------------------------------------------------------------------ loading

  private async load(userId: string): Promise<void> {
    this._status.set('loading');
    try {
      // Changes still being sent (e.g. just before signing out and back in) land first.
      await this.sync.whenIdle();
      const [settings, loaded] = await Promise.all([this.sync.loadPreferences(userId), this.sync.loadTrips(userId)]);
      if (this.userId !== userId) return; // signed out or switched meanwhile
      // Data saved before time zones existed gets them once (idempotent).
      const trips = loaded.map((t) => {
        const { trip, changed } = migrateTripZones(t);
        if (changed) this.sync.saveTrip(t, trip);
        return trip;
      });
      const currentTripId = settings.currentTripId && trips.some((t) => t.id === settings.currentTripId) ? settings.currentTripId : null;
      this._trips.set(trips);
      this._currentTripId.set(currentTripId ?? trips[0]?.id ?? null);
      this._rates.set({ ...DEFAULT_RATES, ...(settings.rates ?? {}) });
      this.sidebarCollapsed.set(!!settings.sidebarCollapsed);
      this._status.set('ready');
    } catch (err) {
      console.error(err);
      if (this.userId === userId) this._status.set('error');
    }
  }

  private saveSettings(): void {
    if (!this.userId) return;
    const settings: AppSettings = {
      currentTripId: this._currentTripId(),
      rates: this._rates(),
      sidebarCollapsed: this.sidebarCollapsed(),
    };
    this.sync.savePreferences(this.userId, settings);
  }

  /** Sends the changes of a trip of the signed-in user; anything else is refused. */
  private persist(before: Trip | null, after: Trip | null): void {
    const owner = (after ?? before)?.ownerId;
    if (!this.userId || owner !== this.userId) return;
    this.sync.saveTrip(before, after);
  }

  // ------------------------------------------------------------------ helpers

  statusOf(trip: Trip): TripStatus {
    return trip.endDate < today() ? 'finished' : trip.status;
  }

  /** The status as shown: "Under way" from the first day to the last, else the trip's own. */
  statusLabel(trip: Trip): string {
    const status = this.statusOf(trip);
    return status !== 'finished' && trip.startDate <= today() ? t('shared.tripStatus.ongoing') : STATUS_LABELS[status];
  }

  tripById(id: ID): Trip | undefined {
    return this._trips().find((t) => t.id === id);
  }

  summaryFor(trip: Trip, scenario: Scenario): BudgetSummary {
    return summarize(trip, scenario, this._rates());
  }

  /** Progress shown on trip cards: booked share for confirmed trips, tasks for planning ones. */
  progressOf(trip: Trip): { value: number; label: string } {
    const status = this.statusOf(trip);
    if (status === 'finished') return { value: 100, label: t('trips.progress.completed') };
    if (status === 'confirmed') {
      const scenario = trip.scenarios.find((s) => s.id === trip.primaryScenarioId) ?? trip.scenarios[0];
      const s = summarize(trip, scenario, this._rates());
      return { value: s.total ? Math.round((s.confirmed / s.total) * 100) : 0, label: t('trips.progress.bookings') };
    }
    const done = trip.tasks.filter((t) => t.done).length;
    return { value: trip.tasks.length ? Math.round((done / trip.tasks.length) * 100) : 0, label: t('trips.progress.tasks') };
  }

  private mutateTrip(tripId: ID, fn: (trip: Trip) => Trip): void {
    const before = this.tripById(tripId);
    if (!before) return;
    const changed = fn(before);
    if (changed === before) return;
    const after: Trip = { ...changed, updatedAt: new Date().toISOString() };
    this._trips.update((trips) => trips.map((t) => (t.id === tripId ? after : t)));
    this.persist(before, after);
  }

  private mutateCurrent(fn: (trip: Trip) => Trip): void {
    const trip = this.currentTrip();
    if (trip) this.mutateTrip(trip.id, fn);
  }

  /** Applies `fn` to a scenario of the current trip (the active one by default). */
  private mutateScenario(fn: (scenario: Scenario) => Scenario, scenarioId?: ID): void {
    this.mutateCurrent((trip) => {
      const id = scenarioId ?? trip.activeScenarioId;
      return { ...trip, scenarios: trip.scenarios.map((s) => (s.id === id ? fn(s) : s)) };
    });
  }

  // ------------------------------------------------------------------ trips

  selectTrip(id: ID | null): void {
    if (id === this._currentTripId()) return;
    if (id && !this.tripById(id)) return;
    this._currentTripId.set(id);
    this.saveSettings();
  }

  createTrip(draft: NewTripDraft): Trip {
    const scenario = emptyScenario(t('shared.store.mainPlan'), t('shared.store.mainPlanDescription'));
    let cursor = draft.startDate;
    // Dates are only certain until the first overnight stop whose nights are still undecided.
    let datesKnown = true;
    for (const stop of draft.route) {
      const destination: Destination = withDestinationZone({ id: uid('dst'), name: stop.name, lat: stop.lat, lng: stop.lng, country: stop.country, dayTrip: stop.dayTrip || undefined });
      scenario.destinations.push(destination);
      if (stop.dayTrip) continue;
      if (!stop.nights) {
        datesKnown = false;
        continue;
      }
      if (datesKnown) {
        const checkOut = addDaysClamped(cursor, stop.nights, draft.endDate);
        scenario.stays.push({
          id: uid('sty'),
          destinationId: destination.id,
          name: t('studio.agenda.stayIn', { place: stop.name }),
          checkIn: cursor,
          checkOut,
          nightlyRate: { amount: 0, currency: draft.currency },
        });
        cursor = checkOut;
      }
    }
    const trip: Trip = {
      id: uid('trp'),
      name: draft.name.trim(),
      country: draft.country.trim(),
      startDate: draft.startDate,
      endDate: draft.endDate,
      travelers: draft.travelers,
      currency: draft.currency,
      budget: { target: draft.target, categoryLimits: {} },
      status: 'planning',
      coverImage: draft.coverImage,
      ownerId: this.userId ?? undefined,
      scenarios: [scenario],
      activeScenarioId: scenario.id,
      primaryScenarioId: scenario.id,
      reservations: [],
      payments: [],
      tasks: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this._trips.update((t) => [...t, trip]);
    this.persist(null, trip);
    this.selectTrip(trip.id);
    this.toast.show(t('shared.store.tripCreated', { name: trip.name }));
    return trip;
  }

  updateTripInfo(tripId: ID, patch: TripInfoPatch): void {
    this.mutateTrip(tripId, (trip) => {
      const { target, ...rest } = patch;
      let scenarios = trip.scenarios;
      // Moving the start date moves the whole plan with it.
      if (patch.startDate && patch.startDate !== trip.startDate) {
        const shift = diffDays(trip.startDate, patch.startDate);
        scenarios = scenarios.map((s) => shiftScenario(s, shift));
      }
      // A new currency prices every plan and stay again from what was entered.
      if (patch.currency && patch.currency !== trip.currency) {
        const rates = this._rates();
        scenarios = scenarios.map((s) => repriceScenario(s, patch.currency!, rates));
      }
      return {
        ...trip,
        ...rest,
        scenarios,
        budget: target !== undefined ? { ...trip.budget, target } : trip.budget,
      };
    });
  }

  /**
   * Deletes a trip with everything in it. If it holds bookings, the caller must
   * pass `removeReservations` (an explicit user choice) or nothing happens.
   */
  deleteTrip(tripId: ID, opts: { removeReservations?: boolean } = {}): boolean {
    const trip = this.tripById(tripId);
    if (!trip) return false; // not one of the signed-in user's trips
    if (trip.reservations.length && !opts.removeReservations) return false;
    this._trips.update((t) => t.filter((x) => x.id !== tripId));
    this.persist(trip, null);
    if (this._currentTripId() === tripId) {
      this._currentTripId.set(this.trips()[0]?.id ?? null);
      this.saveSettings();
    }
    this.toast.show(t('shared.store.tripDeleted', { name: trip.name }));
    return true;
  }

  /** Puts back a snapshot taken before a change (powers "Undo" toasts). */
  restoreTrip(snapshot: Trip): void {
    const current = this.tripById(snapshot.id);
    if (!current) return;
    this._trips.update((trips) => trips.map((t) => (t.id === snapshot.id ? snapshot : t)));
    this.persist(current, snapshot);
  }

  /**
   * Changes the trip's currency. The target and category limits are converted so
   * they keep their value, and every plan and stay is priced again from what was
   * entered (its original price, when it was converted), with today's rates.
   */
  setTripCurrency(currency: CurrencyCode): void {
    const rates = this._rates();
    this.mutateCurrent((trip) => {
      if (trip.currency === currency) return trip;
      const conv = (amount: number) => Math.round(convert({ amount, currency: trip.currency }, currency, rates));
      const categoryLimits = Object.fromEntries(Object.entries(trip.budget.categoryLimits).map(([k, v]) => [k, conv(v as number)]));
      const scenarios = trip.scenarios.map((s) => repriceScenario(s, currency, rates));
      return { ...trip, currency, scenarios, budget: { target: conv(trip.budget.target), categoryLimits } };
    });
  }

  setCategoryLimit(category: keyof Trip['budget']['categoryLimits'], value: number | null): void {
    this.mutateCurrent((trip) => {
      const categoryLimits = { ...trip.budget.categoryLimits };
      if (value === null || isNaN(value)) delete categoryLimits[category];
      else categoryLimits[category] = value;
      return { ...trip, budget: { ...trip.budget, categoryLimits } };
    });
  }

  // ------------------------------------------------------------------ scenarios

  setActiveScenario(scenarioId: ID): void {
    this.mutateCurrent((trip) => (trip.scenarios.some((s) => s.id === scenarioId) ? { ...trip, activeScenarioId: scenarioId } : trip));
  }

  setPrimaryScenario(scenarioId: ID): void {
    this.mutateCurrent((trip) => ({ ...trip, primaryScenarioId: scenarioId }));
    this.toast.show(t('shared.store.primarySet'));
  }

  createScenario(name: string, description = ''): void {
    const scenario = emptyScenario(name, description);
    this.mutateCurrent((trip) => ({ ...trip, scenarios: [...trip.scenarios, scenario], activeScenarioId: scenario.id }));
    this.toast.show(t('shared.store.scenarioCreated', { name }));
  }

  /**
   * Copies a scenario (duplicateScenario from @atlas/domain: new ids, never
   * bookings or payments). The repository stores the copy (with the API, in one
   * request: POST …/duplicate) after the writes already waiting; then it is
   * added to the trip and becomes the active scenario.
   */
  async duplicateScenario(scenarioId: ID, name?: string): Promise<void> {
    const trip = this.currentTrip();
    const source = trip?.scenarios.find((s) => s.id === scenarioId);
    if (!trip || !source) return;
    const copy = await this.sync.duplicateScenario(trip.id, scenarioId, name?.trim() || t('shared.scenarioForm.copyName', { name: source.name }));
    const before = this.tripById(trip.id);
    if (!before) return; // signed out or deleted meanwhile
    const after: Trip = { ...before, scenarios: [...before.scenarios, copy], activeScenarioId: copy.id, updatedAt: new Date().toISOString() };
    this._trips.update((trips) => trips.map((x) => (x.id === after.id ? after : x)));
    if (this.userId && after.ownerId === this.userId) this.sync.saveTrip(before, after, copy.id);
    this.toast.show(t('shared.store.scenarioDuplicated'));
  }

  renameScenario(scenarioId: ID, name: string, description?: string): void {
    this.mutateScenario((s) => ({ ...s, name: name.trim() || s.name, description: description ?? s.description }), scenarioId);
  }

  /**
   * Deletes a scenario. If it holds confirmed bookings, the caller must pass
   * `removeReservations` (an explicit user choice) or nothing happens.
   */
  deleteScenario(scenarioId: ID, opts: { removeReservations?: boolean } = {}): boolean {
    const trip = this.currentTrip();
    if (!trip || trip.scenarios.length <= 1) {
      this.toast.show(t('shared.store.needsScenario'), 'warning');
      return false;
    }
    if (trip.reservations.some((r) => r.scenarioId === scenarioId) && !opts.removeReservations) return false;
    this.mutateCurrent((t) => {
      const scenarios = t.scenarios.filter((s) => s.id !== scenarioId);
      const removedReservations = new Set(t.reservations.filter((r) => r.scenarioId === scenarioId).map((r) => r.id));
      return {
        ...t,
        scenarios,
        activeScenarioId: t.activeScenarioId === scenarioId ? scenarios[0].id : t.activeScenarioId,
        primaryScenarioId: t.primaryScenarioId === scenarioId ? scenarios[0].id : t.primaryScenarioId,
        reservations: t.reservations.filter((r) => !removedReservations.has(r.id)),
        payments: t.payments.filter((p) => !removedReservations.has(p.reservationId)),
      };
    });
    this.toast.show(t('shared.store.scenarioDeleted'));
    return true;
  }

  // ------------------------------------------------------------------ route

  addDestination(data: Omit<Destination, 'id'>, index?: number): Destination {
    const destination: Destination = withDestinationZone({ ...data, id: uid('dst') });
    this.mutateScenario((s) => {
      const destinations = [...s.destinations];
      destinations.splice(index ?? destinations.length, 0, destination);
      return { ...s, destinations };
    });
    return destination;
  }

  /**
   * "Add another visit": the same city again, as a destination of its own right
   * after the original (to be dragged elsewhere if needed), with no stays or plans.
   */
  addVisit(destinationId: ID): Destination | undefined {
    const destinations = this.activeScenario()?.destinations ?? [];
    const index = destinations.findIndex((d) => d.id === destinationId);
    if (index < 0) return undefined;
    const { name, lat, lng, country, timeZone } = destinations[index];
    // Right after the original, where another visit usually goes (it can be dragged elsewhere).
    const visit = this.addDestination({ name, lat, lng, country, timeZone }, index + 1);
    this.toast.show(t('shared.store.visitAdded', { name }), 'success', 6000);
    return visit;
  }

  updateDestination(id: ID, patch: Partial<Omit<Destination, 'id'>>): void {
    // Moving a destination re-derives its zone.
    this.mutateScenario((s) => ({
      ...s,
      destinations: s.destinations.map((d) => (d.id === id ? withDestinationZone({ ...d, ...patch, timeZone: undefined }) : d)),
    }));
  }

  /** Removes a destination and its stays; refuses if one of those stays is booked (unless the user chose to drop the records). */
  removeDestination(id: ID, opts: { removeReservations?: boolean } = {}): boolean {
    const scenario = this.activeScenario();
    const stayIds = scenario?.stays.filter((x) => x.destinationId === id).map((x) => x.id) ?? [];
    if (stayIds.some((sid) => this.reservationFor(sid)) && !opts.removeReservations) return false;
    this.mutateCurrent((trip) => {
      const cleared = stayIds.reduce((t, sid) => this.withoutTarget(t, sid), trip);
      return { ...cleared, scenarios: cleared.scenarios.map((s) => (s.id === cleared.activeScenarioId ? removeDestination(s, id) : s)) };
    });
    return true;
  }

  /** A stay dropped on another stop in Route & logistics: it belongs to that destination now. */
  moveStayTo(stayId: ID, destinationId: ID): void {
    this.mutateScenario((s) => ({ ...s, stays: s.stays.map((x) => (x.id === stayId ? { ...x, destinationId } : x)) }));
  }

  /**
   * A journey dropped on a leg of Route & logistics: it arrives in that leg's
   * destination, set by hand (`pinnedLeg`), like "Arrives in … · Change" in its form.
   */
  pinJourneyToLeg(itemId: ID, destinationId: ID): void {
    this.mutateScenario((s) => ({ ...s, items: s.items.map((i) => (i.id === itemId ? withZones({ ...i, destinationId, pinnedLeg: true }, s) : i)) }));
  }

  reorderDestinations(from: number, to: number): void {
    if (from === to) return;
    this.mutateScenario((s) => {
      const destinations = [...s.destinations];
      const [moved] = destinations.splice(from, 1);
      destinations.splice(to, 0, moved);
      return { ...s, destinations };
    });
  }

  /**
   * Creates or edits a stay. A price per night in another currency is converted
   * to the trip's with today's rates; the price as entered and the rate are kept
   * (see itemInTripCurrency in @atlas/domain).
   */
  saveStay(stay: Omit<Stay, 'id'> & { id?: ID }): ID {
    const currency = this.currentTrip()?.currency;
    const rates = this._rates();
    const priced = (next: Stay, previous?: Stay) => (currency ? stayInTripCurrency(next, previous, currency, rates) : next);
    const id = stay.id ?? uid('sty');
    this.mutateScenario((s) => {
      if (stay.id) return { ...s, stays: s.stays.map((x) => (x.id === stay.id ? priced({ ...x, ...stay } as Stay, x) : x)) };
      return { ...s, stays: [...s.stays, priced({ ...stay, id })].sort((a, b) => a.checkIn.localeCompare(b.checkIn)) };
    });
    return id;
  }

  /**
   * Replaces a plan (e.g. an accommodation entered as "Other") with a stay, in
   * one change: the stay is added, the plan and its comparison removed, and its
   * booking (with its payments) moves to the stay. TripSync saves the stay
   * first, then the booking, then deletes the plan.
   */
  convertItemToStay(itemId: ID, draft: Omit<Stay, 'id'>): ID {
    const id = uid('sty');
    const rates = this._rates();
    this.mutateCurrent((trip) => {
      const scenarios = trip.scenarios.map((s) =>
        s.id !== trip.activeScenarioId
          ? s
          : {
              ...s,
              items: s.items.filter((i) => i.id !== itemId),
              alternativeGroups: s.alternativeGroups.filter((g) => g.targetId !== itemId),
              stays: [...s.stays, stayInTripCurrency({ ...draft, id } as Stay, undefined, trip.currency, rates)].sort((a, b) => a.checkIn.localeCompare(b.checkIn)),
            },
      );
      const reservations = trip.reservations.map((r) =>
        r.scenarioId === trip.activeScenarioId && r.targetType === 'item' && r.targetId === itemId ? { ...r, targetType: 'stay' as const, targetId: id, alternativeId: undefined } : r,
      );
      return { ...trip, scenarios, reservations };
    });
    this.toast.show(t('shared.store.convertedToStay', { name: draft.name }));
    return id;
  }

  /** Refuses to delete a booked stay unless the user explicitly chose to delete its booking record. */
  removeStay(id: ID, opts: { removeReservation?: boolean } = {}): boolean {
    return this.removeTarget(id, 'stay', !!opts.removeReservation);
  }

  // ------------------------------------------------------------------ rentals

  /**
   * Creates or edits a car rental. Its zones follow its places (else its
   * destination's), and a price in another currency is converted like a stay's.
   * Returns its id.
   */
  saveRental(rental: Omit<Rental, 'id'> & { id?: ID }): ID {
    const id = rental.id ?? uid('rnt');
    const rates = this._rates();
    this.mutateCurrent((trip) => {
      const priced = (next: Rental, previous: Rental | undefined, s: Scenario) => withRentalZones(rentalInTripCurrency(next, previous, trip.currency, rates), s.destinations);
      const scenarios = trip.scenarios.map((s) => {
        if (s.id !== trip.activeScenarioId) return s;
        const rentals = s.rentals ?? [];
        const next = rental.id
          ? rentals.map((x) => (x.id === rental.id ? priced({ ...rental, id } as Rental, x, s) : x))
          : [...rentals, priced({ ...rental, id } as Rental, undefined, s)];
        return { ...s, rentals: next.sort((a, b) => a.pickupDate.localeCompare(b.pickupDate)) };
      });
      return { ...trip, scenarios };
    });
    return id;
  }

  /**
   * Replaces a car journey with a rental, in one change (like convertItemToStay):
   * the rental is added, the plan and its comparison removed, and its booking
   * (with its payments) moves to the rental.
   */
  convertItemToRental(itemId: ID, draft: Omit<Rental, 'id'>): ID {
    const id = uid('rnt');
    const rates = this._rates();
    this.mutateCurrent((trip) => {
      const scenarios = trip.scenarios.map((s) =>
        s.id !== trip.activeScenarioId
          ? s
          : {
              ...s,
              items: s.items.filter((i) => i.id !== itemId),
              alternativeGroups: s.alternativeGroups.filter((g) => g.targetId !== itemId),
              rentals: [...(s.rentals ?? []), withRentalZones(rentalInTripCurrency({ ...draft, id } as Rental, undefined, trip.currency, rates), s.destinations)].sort((a, b) =>
                a.pickupDate.localeCompare(b.pickupDate),
              ),
            },
      );
      const reservations = trip.reservations.map((r) =>
        r.scenarioId === trip.activeScenarioId && r.targetType === 'item' && r.targetId === itemId ? { ...r, targetType: 'rental' as const, targetId: id, alternativeId: undefined } : r,
      );
      return { ...trip, scenarios, reservations };
    });
    this.toast.show(t('shared.store.convertedToRental', { name: draft.name }));
    return id;
  }

  /** Refuses to delete a booked rental unless the user explicitly chose to delete its booking record. */
  removeRental(id: ID, opts: { removeReservation?: boolean } = {}): boolean {
    return this.removeTarget(id, 'rental', !!opts.removeReservation);
  }

  // ------------------------------------------------------------------ itinerary

  /**
   * Creates or edits a plan of the active scenario. With `booking`, the plan,
   * its booking and the booking's payments are one change of the trip, so
   * TripSync sends them in that order (each after what it points at).
   *
   * A cost in another currency is converted to the trip's with today's rates:
   * that is the price everything shows and adds up. The cost as entered and the
   * rate are kept in `costOriginal` (an unchanged price keeps its earlier rate).
   */
  saveItem(item: Omit<ItineraryItem, 'id'> & { id?: ID }, booking?: BookingInput): ID {
    const id = item.id ?? uid('itm');
    const rates = this._rates();
    this.mutateCurrent((trip) => {
      const priced = (next: ItineraryItem, previous?: ItineraryItem) => itemInTripCurrency(next, previous, trip.currency, rates);
      // Zones always follow the places, so durations stay right after any edit.
      const scenarios = trip.scenarios.map((s) => {
        if (s.id !== trip.activeScenarioId) return s;
        if (item.id) return { ...s, items: s.items.map((x) => (x.id === item.id ? withSegments(withZones(priced({ ...x, ...item } as ItineraryItem, x), s)) : x)) };
        return { ...s, items: [...s.items, withSegments(withZones(priced({ ...item, id } as ItineraryItem), s))] };
      });
      const withItem = { ...trip, scenarios };
      return booking ? this.withReservation(withItem, { ...booking, targetType: 'item', targetId: id }) : withItem;
    });
    if (booking) this.toast.show(t('shared.store.bookingConfirmed'));
    return id;
  }

  /** Refuses to delete a booked plan unless the user explicitly chose to delete its booking record. */
  removeItem(id: ID, opts: { removeReservation?: boolean } = {}): boolean {
    return this.removeTarget(id, 'item', !!opts.removeReservation);
  }

  /** Booking of an item, stay or rental in the active scenario, if any. */
  reservationFor(targetId: ID): Reservation | undefined {
    const trip = this.currentTrip();
    return trip?.reservations.find((r) => r.targetId === targetId && r.scenarioId === trip.activeScenarioId);
  }

  private removeTarget(id: ID, kind: 'item' | 'stay' | 'rental', removeReservation: boolean): boolean {
    if (this.reservationFor(id) && !removeReservation) return false;
    // One mutation, so the plan and its booking can never get out of step.
    this.mutateCurrent((trip) => {
      const cleared = removeReservation ? this.withoutTarget(trip, id) : trip;
      return {
        ...cleared,
        scenarios: cleared.scenarios.map((s) =>
          s.id !== cleared.activeScenarioId
            ? s
            : {
                ...s,
                items: kind === 'item' ? s.items.filter((x) => x.id !== id) : s.items,
                stays: kind === 'stay' ? s.stays.filter((x) => x.id !== id) : s.stays,
                rentals: kind === 'rental' ? (s.rentals ?? []).filter((x) => x.id !== id) : s.rentals,
                alternativeGroups: s.alternativeGroups.filter((g) => g.targetId !== id),
              },
        ),
      };
    });
    return true;
  }

  moveItem(id: ID, date: ISODate, startTime?: string): void {
    this.mutateScenario((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? moveItem(i, date, startTime) : i)) }));
    if (this.reservationFor(id)) this.toast.show(t('shared.store.movedBooked'), 'warning', 5000);
  }

  /** Replaces a hand-picked arrival day with the one the time zones give. */
  useInferredArrival(id: ID): void {
    this.mutateScenario((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? withInferredArrival(i) : i)) }));
    if (this.reservationFor(id)) this.toast.show(t('shared.store.movedBooked'), 'warning', 5000);
  }

  /** Moves overlapping plans apart; booked plans keep their time. */
  resolveConflicts(date: ISODate): void {
    const trip = this.currentTrip();
    const locked = new Set(trip?.reservations.filter((r) => r.scenarioId === trip.activeScenarioId).map((r) => r.targetId) ?? []);
    const scenario = this.activeScenario();
    if (!scenario) return;
    // Check-in and check-out are markers, not plans: they never block a time.
    const { items, moved, unplaced } = resolveConflicts(scenario.items, date, locked);
    if (moved.length) this.mutateScenario((s) => ({ ...s, items }));
    if (!unplaced.length) {
      this.toast.show(t(locked.size ? 'shared.store.resolvedLocked' : 'shared.store.resolved'));
      return;
    }
    // Some plans did not fit before midnight: they stay where they were, and the toast says so.
    const titles = unplaced.map((id) => `«${scenario.items.find((i) => i.id === id)?.title ?? ''}»`);
    const plans = new Intl.ListFormat(activeLocale(), { type: 'conjunction' }).format(titles);
    const day = sentenceDayLabel(date);
    this.toast.show(t(moved.length ? 'shared.store.resolvedNoRoom' : 'shared.store.noRoom', { date: day, plans, count: unplaced.length }), 'warning');
  }

  // ------------------------------------------------------------------ alternatives

  /**
   * Creates a comparison group for an item or stay, seeded with its current
   * option. Returns the group id (the existing one if the target is already compared).
   */
  createAlternativeGroup(kind: AlternativeGroup['kind'], targetId: ID, title: string): ID | null {
    const existing = this.activeScenario()?.alternativeGroups.find((g) => g.targetId === targetId);
    if (existing) return existing.id;
    const groupId = uid('grp');
    let created = false;
    this.mutateScenario((s) => {
      let current: Alternative;
      if (kind === 'activity') {
        const item = s.items.find((i) => i.id === targetId);
        if (!item) return s;
        current = {
          id: uid('alt'),
          title: item.title,
          provider: '',
          details: item.subtitle ?? '',
          price: { ...item.cost },
          startTime: item.startTime,
          endTime: item.endTime,
        };
      } else if (kind === 'transport') {
        const item = s.items.find((i) => i.id === targetId);
        if (!item) return s;
        current = {
          id: uid('alt'),
          title: item.subtitle?.split(' · ')[0] || item.title,
          provider: item.subtitle?.split(' · ')[1] ?? '',
          details: t('shared.store.currentOption'),
          price: { ...item.cost },
          startTime: item.startTime,
          endTime: item.endTime,
        };
      } else if (kind === 'rental') {
        const rental = (s.rentals ?? []).find((x) => x.id === targetId);
        if (!rental) return s;
        current = { id: uid('alt'), title: rental.name, provider: rental.provider ?? '', details: t('shared.store.currentOption'), price: rentalDayPrice(rental), location: rental.pickup };
      } else {
        const stay = s.stays.find((x) => x.id === targetId);
        if (!stay) return s;
        current = { id: uid('alt'), title: stay.name, provider: '', details: t('shared.store.currentOption'), price: stayNightPrice(stay), location: stay.location };
      }
      const group: AlternativeGroup = { id: groupId, kind, title, targetId, alternatives: [current], selectedAlternativeId: current.id };
      created = true;
      return { ...s, alternativeGroups: [...s.alternativeGroups, group] };
    });
    return created ? groupId : null;
  }

  saveAlternative(groupId: ID, alternative: Omit<Alternative, 'id'> & { id?: ID }): void {
    this.mutateScenario((s) => {
      const next = {
        ...s,
        alternativeGroups: s.alternativeGroups.map((g) => {
          if (g.id !== groupId) return g;
          const alternatives = alternative.id
            ? g.alternatives.map((a) => (a.id === alternative.id ? ({ ...a, ...alternative } as Alternative) : a))
            : [...g.alternatives, { ...alternative, id: uid('alt') }];
          return { ...g, alternatives };
        }),
      };
      // Editing the selected option must flow through to the itinerary and budget.
      const group = next.alternativeGroups.find((g) => g.id === groupId);
      return group && alternative.id === group.selectedAlternativeId ? applyAlternative(next, groupId, alternative.id) : next;
    });
  }

  removeAlternative(groupId: ID, alternativeId: ID): void {
    this.mutateScenario((s) => ({
      ...s,
      alternativeGroups: s.alternativeGroups.map((g) =>
        g.id === groupId && g.selectedAlternativeId !== alternativeId ? { ...g, alternatives: g.alternatives.filter((a) => a.id !== alternativeId) } : g,
      ),
    }));
  }

  /** Choosing an option applies it to the plan (and budget) and settles the decision. */
  selectAlternative(groupId: ID, alternativeId: ID): boolean {
    const group = this.activeScenario()?.alternativeGroups.find((g) => g.id === groupId);
    // A booked choice is locked: switching would make the plan disagree with the booking.
    if (group && group.selectedAlternativeId !== alternativeId && this.reservationFor(group.targetId)) {
      this.toast.show(t('shared.store.optionLocked'), 'warning');
      return false;
    }
    this.mutateScenario((s) => {
      const next = applyAlternative(s, groupId, alternativeId);
      return { ...next, alternativeGroups: next.alternativeGroups.map((g) => (g.id === groupId ? { ...g, decided: true } : g)) };
    });
    return true;
  }

  setGroupDecided(groupId: ID, decided: boolean): void {
    this.mutateScenario((s) => ({
      ...s,
      alternativeGroups: s.alternativeGroups.map((g) => (g.id === groupId ? { ...g, decided } : g)),
    }));
  }

  renameAlternativeGroup(groupId: ID, title: string): void {
    if (!title.trim()) return;
    this.mutateScenario((s) => ({
      ...s,
      alternativeGroups: s.alternativeGroups.map((g) => (g.id === groupId ? { ...g, title: title.trim() } : g)),
    }));
  }

  /**
   * Removes a comparison. If a booking points at one of its options, the caller
   * must pass `removeReservations` (an explicit user choice, as the API asks)
   * and the booking record goes with its payments; otherwise nothing happens.
   */
  removeAlternativeGroup(groupId: ID, opts: { removeReservations?: boolean } = {}): boolean {
    const trip = this.currentTrip();
    const group = this.activeScenario()?.alternativeGroups.find((g) => g.id === groupId);
    if (!trip || !group) return false;
    const options = new Set(group.alternatives.map((a) => a.id));
    const booked = new Set(trip.reservations.filter((r) => r.scenarioId === trip.activeScenarioId && r.alternativeId && options.has(r.alternativeId)).map((r) => r.id));
    if (booked.size && !opts.removeReservations) return false;
    this.mutateCurrent((t) => ({
      ...t,
      reservations: t.reservations.filter((r) => !booked.has(r.id)),
      payments: t.payments.filter((p) => !booked.has(p.reservationId)),
      scenarios: t.scenarios.map((s) => (s.id === t.activeScenarioId ? { ...s, alternativeGroups: s.alternativeGroups.filter((g) => g.id !== groupId) } : s)),
    }));
    return true;
  }

  // ------------------------------------------------------------------ reservations & payments

  reserve(input: BookingInput & { targetType: ReservationTargetType; targetId: ID }): void {
    this.mutateCurrent((trip) => this.withReservation(trip, input));
    this.toast.show(t('shared.store.bookingConfirmed'));
  }

  /**
   * Adds a booking of a target in the active scenario, with its payments,
   * replacing the one it had. A compared target is booked with its chosen
   * option unless another one is given.
   */
  private withReservation(trip: Trip, input: BookingInput & { targetType: ReservationTargetType; targetId: ID }): Trip {
    const scenario = trip.scenarios.find((s) => s.id === trip.activeScenarioId);
    const reservation: Reservation = {
      id: uid('res'),
      scenarioId: trip.activeScenarioId,
      targetType: input.targetType,
      targetId: input.targetId,
      alternativeId: input.alternativeId ?? scenario?.alternativeGroups.find((g) => g.targetId === input.targetId)?.selectedAlternativeId,
      provider: input.provider,
      confirmationCode: input.confirmationCode,
      amount: input.amount,
      createdAt: new Date().toISOString(),
    };
    const payments: Payment[] = input.payments.map((p) => ({
      id: uid('pay'),
      reservationId: reservation.id,
      concept: p.concept,
      amount: p.amount,
      dueDate: p.dueDate,
      dueLabel: p.dueLabel,
      paidAt: p.paid ? new Date().toISOString() : undefined,
    }));
    const clean = this.withoutTarget(trip, input.targetId);
    return { ...clean, reservations: [...clean.reservations, reservation], payments: [...clean.payments, ...payments] };
  }

  /**
   * Saves the booking of a plan, stay or rental of the active scenario, as its
   * form left it: a new booking (with its payments), the same booking edited
   * (it keeps its id, option and date; payments keep their ids and when they
   * were paid), or none (`null` deletes the record and its payments: the form
   * asked first).
   */
  saveBooking(targetType: ReservationTargetType, targetId: ID, booking: BookingEdit | null): void {
    const existing = this.reservationFor(targetId);
    if (!booking) {
      if (existing) this.removeReservation(existing.id);
      return;
    }
    if (!existing) {
      this.reserve({ ...booking, targetType, targetId });
      return;
    }
    const now = new Date().toISOString();
    this.mutateCurrent((trip) => {
      const before = new Map(trip.payments.filter((p) => p.reservationId === existing.id).map((p) => [p.id, p]));
      const payments: Payment[] = booking.payments.map((p) => {
        const old = p.id ? before.get(p.id) : undefined;
        return {
          id: old?.id ?? uid('pay'),
          reservationId: existing.id,
          concept: p.concept,
          amount: p.amount,
          dueDate: p.dueDate,
          dueLabel: p.dueLabel,
          paidAt: p.paid ? (old?.paidAt ?? now) : undefined,
        };
      });
      return {
        ...trip,
        reservations: trip.reservations.map((r) => (r.id === existing.id ? { ...r, provider: booking.provider, confirmationCode: booking.confirmationCode, amount: booking.amount } : r)),
        payments: [...trip.payments.filter((p) => p.reservationId !== existing.id), ...payments],
      };
    });
  }

  removeReservation(reservationId: ID): void {
    this.mutateCurrent((trip) => ({
      ...trip,
      reservations: trip.reservations.filter((r) => r.id !== reservationId),
      payments: trip.payments.filter((p) => p.reservationId !== reservationId),
    }));
    this.toast.show(t('shared.store.bookingRemoved'), 'success', 5000);
  }

  addPayment(reservationId: ID, payment: Omit<Payment, 'id' | 'reservationId'>): void {
    this.mutateCurrent((trip) => ({ ...trip, payments: [...trip.payments, { ...payment, id: uid('pay'), reservationId }] }));
  }

  markPaid(paymentId: ID, paid = true): void {
    this.mutateCurrent((trip) => ({
      ...trip,
      payments: trip.payments.map((p) => (p.id === paymentId ? { ...p, paidAt: paid ? new Date().toISOString() : undefined } : p)),
    }));
  }

  removePayment(paymentId: ID): void {
    this.mutateCurrent((trip) => ({ ...trip, payments: trip.payments.filter((p) => p.id !== paymentId) }));
  }

  /** Drops the active scenario's reservation (and payments) for a target. */
  private withoutTarget(trip: Trip, targetId: ID): Trip {
    const ids = new Set(trip.reservations.filter((r) => r.targetId === targetId && r.scenarioId === trip.activeScenarioId).map((r) => r.id));
    if (!ids.size) return trip;
    return {
      ...trip,
      reservations: trip.reservations.filter((r) => !ids.has(r.id)),
      payments: trip.payments.filter((p) => !ids.has(p.reservationId)),
    };
  }

  // ------------------------------------------------------------------ tasks

  toggleTask(tripId: ID, taskId: ID): void {
    this.mutateTrip(tripId, (trip) => ({ ...trip, tasks: trip.tasks.map((t) => (t.id === taskId ? { ...t, done: !t.done } : t)) }));
  }

  addTask(tripId: ID, title: string, due?: ISODate): void {
    if (!title.trim()) return;
    this.mutateTrip(tripId, (trip) => ({ ...trip, tasks: [...trip.tasks, { id: uid('tsk'), title: title.trim(), done: false, due }] }));
  }

  removeTask(tripId: ID, taskId: ID): void {
    this.mutateTrip(tripId, (trip) => ({ ...trip, tasks: trip.tasks.filter((t) => t.id !== taskId) }));
  }

  // ------------------------------------------------------------------ settings

  setRate(currency: CurrencyCode, value: number): void {
    if (!(value > 0) || currency === 'EUR') return;
    this._rates.update((r) => ({ ...r, [currency]: value }));
    this.saveSettings();
  }

  /** Adds an ISO 4217 currency with its rate (units per 1 EUR), so plans and trips can use it. */
  addCurrency(code: string, ratePerEur: number): AddCurrencyResult {
    const normalized = code.trim().toUpperCase();
    if (!isCurrencyCode(normalized)) return 'invalidCode';
    if (isBuiltInCurrency(normalized) || normalized in this._rates()) return 'exists';
    if (!(ratePerEur > 0) || !Number.isFinite(ratePerEur)) return 'invalidRate';
    this._rates.update((r) => ({ ...r, [normalized]: ratePerEur }));
    this.saveSettings();
    return 'added';
  }

  /** Removes a currency the user added; refused while any of their trips uses it. */
  removeCurrency(code: CurrencyCode): RemoveCurrencyResult {
    if (isBuiltInCurrency(code)) return 'builtIn';
    if (!(code in this._rates())) return 'unknown';
    if (this.usedCurrencies().has(code)) return 'inUse';
    this._rates.update(({ [code]: _removed, ...rest }) => rest);
    this.saveSettings();
    return 'removed';
  }

  toggleSidebar(): void {
    this.sidebarCollapsed.update((v) => !v);
    this.saveSettings();
  }

  /** Development builds, demo account only: replaces the user's trips with the sample ones. */
  async resetDemo(): Promise<void> {
    const userId = this.userId;
    if (!this.demo || !userId || !this.isDemoUser()) return;
    const trips = this.demo.sampleTrips(userId);
    this.sync.replaceTrips(userId, trips);
    this._trips.set(trips);
    this._currentTripId.set(trips[0]?.id ?? null);
    this._rates.set(DEFAULT_RATES);
    this.saveSettings();
    await this.sync.whenIdle();
    this.toast.show(t('shared.store.demoRestored'));
  }
}

/** API error codes (backend/README.md) that already have a text in the app. */
const SAVE_ERROR_KEYS: Record<string, string> = {
  currencyInUse: 'budget.currency.errors.inUse',
  optionLocked: 'shared.store.optionLocked',
  lastScenario: 'shared.store.needsScenario',
  notSignedIn: 'auth.errors.notSignedIn',
};

function addDaysClamped(date: ISODate, days: number, max: ISODate): ISODate {
  const iso = addDays(date, days);
  return iso > max ? max : iso;
}
