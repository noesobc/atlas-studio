import { inject, Injectable, signal } from '@angular/core';
import type { ID, ItineraryItem, Payment, Reservation, Scenario, Trip } from '@atlas/domain';
import { RepositorySelector } from '../data/repository-selector';
import { AppSettings, RepositorySet, ScenarioRecord, scenarioRecord, TripRecord, tripRecord } from '../data/repositories';

/** One call to a repository. */
export type WriteOp =
  | { type: 'saveTrip'; trip: TripRecord }
  | { type: 'deleteTrip'; tripId: ID; removeBookings: boolean }
  | { type: 'deleteTripsOf'; ownerId: ID }
  | { type: 'saveScenario'; tripId: ID; scenario: ScenarioRecord }
  | { type: 'deleteScenario'; tripId: ID; scenarioId: ID }
  | { type: 'duplicateScenario'; tripId: ID; scenarioId: ID; name: string; done: (copy: Scenario) => void; fail: (error: unknown) => void }
  | { type: 'savePlan'; tripId: ID; scenarioId: ID; plan: ItineraryItem }
  | { type: 'deletePlan'; tripId: ID; scenarioId: ID; planId: ID }
  | { type: 'reorderPlans'; tripId: ID; scenarioId: ID; planIds: ID[] }
  | { type: 'saveExpense'; tripId: ID; expense: Payment }
  | { type: 'deleteExpense'; tripId: ID; expenseId: ID }
  | { type: 'savePreferences'; userId: ID; settings: AppSettings };

/** True if any property differs by reference. */
function shallowChanged<T extends object>(a: T, b: T): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof T>;
  for (const key of keys) if (a[key] !== b[key]) return true;
  return false;
}

/** Whether everything a booking points at (scenario, plan, stay or rental, option) was already stored. */
function storedTarget(before: Trip | null, r: Reservation): boolean {
  const scenario = before?.scenarios.find((s) => s.id === r.scenarioId);
  if (!scenario) return false;
  const target =
    r.targetType === 'item'
      ? scenario.items.some((i) => i.id === r.targetId)
      : r.targetType === 'rental'
        ? (scenario.rentals ?? []).some((x) => x.id === r.targetId)
        : scenario.stays.some((s) => s.id === r.targetId);
  const option = !r.alternativeId || scenario.alternativeGroups.some((g) => g.alternatives.some((a) => a.id === r.alternativeId));
  return target && option;
}

/**
 * The repository calls that turn `before` into `after` (null = the trip does
 * not exist). The store changes trips immutably, so anything that kept its
 * reference is unchanged and is not written again.
 *
 * Records are written after what they point at (the API checks it):
 * - the trip goes first, without the bookings of plans, stays or options that
 *   are new in this change, and again at the end with them;
 * - a scenario goes before its plans, without the comparisons of new plans,
 *   and again after the plans with them.
 * `stored` is a scenario already saved by the repository (a duplicate).
 */
export function tripChanges(before: Trip | null, after: Trip | null, stored?: ID): WriteOp[] {
  if (!after) return before ? [{ type: 'deleteTrip', tripId: before.id, removeBookings: before.reservations.length > 0 }] : [];
  const tripId = after.id;
  const ops: WriteOp[] = [];

  const record = tripRecord(after);
  const pending = after.reservations.filter((r) => !storedTarget(before, r));
  const previous = new Map((before?.reservations ?? []).map((r) => [r.id, r]));
  // A booking that moves to a target not saved yet (a plan converted into a stay) keeps
  // its old target, without its option, in the first save: leaving it out would delete
  // it with its payments. It moves in the second save, once its new target exists.
  const firstReservations = after.reservations.flatMap((r) => {
    if (!pending.includes(r)) return [r];
    const old = previous.get(r.id);
    const kept = old && { ...r, targetType: old.targetType, targetId: old.targetId, alternativeId: undefined };
    return kept && storedTarget(before, kept) ? [kept] : [];
  });
  const first = pending.length ? { ...record, reservations: firstReservations } : record;
  // Plans whose booking moved elsewhere are deleted only after the booking has moved.
  const movedFrom = new Set(
    after.reservations.flatMap((r) => {
      const old = previous.get(r.id);
      return old && old.targetType === 'item' && (old.targetType !== r.targetType || old.targetId !== r.targetId) ? [old.targetId] : [];
    }),
  );
  const lateDeletes: WriteOp[] = [];
  if (!before || shallowChanged(tripRecord(before), first)) ops.push({ type: 'saveTrip', trip: first });

  // Scenarios and their plans.
  const oldScenarios = new Map((before?.scenarios ?? []).map((s) => [s.id, s]));
  for (const scenario of after.scenarios) {
    const old = oldScenarios.get(scenario.id);
    oldScenarios.delete(scenario.id);
    if (old === scenario || scenario.id === stored) continue;
    const scenarioId = scenario.id;
    const oldItems = new Map((old?.items ?? []).map((i) => [i.id, i]));
    const fullRecord = scenarioRecord(scenario);
    const waiting = scenario.alternativeGroups.filter((g) => g.kind !== 'stay' && g.kind !== 'rental' && !oldItems.has(g.targetId));
    const firstRecord = waiting.length ? { ...fullRecord, alternativeGroups: scenario.alternativeGroups.filter((g) => !waiting.includes(g)) } : fullRecord;
    if (!old || shallowChanged(scenarioRecord(old), firstRecord)) ops.push({ type: 'saveScenario', tripId, scenario: firstRecord });
    for (const plan of scenario.items) {
      if (oldItems.get(plan.id) !== plan) ops.push({ type: 'savePlan', tripId, scenarioId, plan });
    }
    const ids = new Set(scenario.items.map((i) => i.id));
    for (const id of oldItems.keys()) if (!ids.has(id)) (movedFrom.has(id) ? lateDeletes : ops).push({ type: 'deletePlan', tripId, scenarioId, planId: id });
    // New plans are appended; anything else needs the order sent explicitly.
    const expected = [...(old?.items ?? []).filter((i) => ids.has(i.id)).map((i) => i.id), ...scenario.items.filter((i) => !oldItems.has(i.id)).map((i) => i.id)];
    const actual = scenario.items.map((i) => i.id);
    if (expected.join() !== actual.join()) ops.push({ type: 'reorderPlans', tripId, scenarioId, planIds: actual });
    if (waiting.length) ops.push({ type: 'saveScenario', tripId, scenario: fullRecord });
  }
  if (pending.length) ops.push({ type: 'saveTrip', trip: record });
  ops.push(...lateDeletes);
  for (const id of oldScenarios.keys()) ops.push({ type: 'deleteScenario', tripId, scenarioId: id });

  // Expenses.
  const oldExpenses = new Map((before?.payments ?? []).map((p) => [p.id, p]));
  for (const expense of after.payments) {
    if (oldExpenses.get(expense.id) !== expense) ops.push({ type: 'saveExpense', tripId, expense });
    oldExpenses.delete(expense.id);
  }
  for (const id of oldExpenses.keys()) ops.push({ type: 'deleteExpense', tripId, expenseId: id });

  return ops;
}

/** A queued write, bound to the storage of the account it was made for. */
interface QueuedWrite {
  op: WriteOp;
  repos: RepositorySet;
}

/**
 * Talks to the repositories for the store: assembles trips from their
 * resources and sends changes in order. Writes run one at a time; if one
 * fails, it and the following ones wait (`failed()`) until `retry()`, so no
 * change is lost or applied out of order. Each write keeps the storage
 * (local or API) of the account it was made for, so a write that waits never
 * lands in the next account's storage.
 */
@Injectable({ providedIn: 'root' })
export class TripSync {
  private readonly selector = inject(RepositorySelector);

  private queue: QueuedWrite[] = [];
  private running: Promise<void> | null = null;
  private readonly _failed = signal(false);
  /** A write failed; it and the later ones are waiting for `retry()`. */
  readonly failed = this._failed.asReadonly();
  private readonly _lastError = signal<unknown>(null);
  /** Why the waiting write failed (e.g. an API error with a `code`). */
  readonly lastError = this._lastError.asReadonly();

  // ------------------------------------------------------------------ reads

  /** The user's trips with their scenarios, plans and expenses. */
  async loadTrips(ownerId: ID): Promise<Trip[]> {
    const repos = this.selector.current();
    const records = await repos.trips.list(ownerId);
    return Promise.all(records.map((record) => this.loadTrip(repos, record)));
  }

  private async loadTrip(repos: RepositorySet, record: TripRecord): Promise<Trip> {
    const [scenarios, payments] = await Promise.all([repos.scenarios.list(record.id), repos.expenses.list(record.id)]);
    const withPlans = await Promise.all(scenarios.map(async (s) => ({ ...s, items: await repos.plans.list(record.id, s.id) })));
    return { ...record, scenarios: withPlans, payments };
  }

  loadPreferences(userId: ID): Promise<Partial<AppSettings>> {
    return this.selector.current().preferences.load(userId);
  }

  // ------------------------------------------------------------------ writes

  /** Sends the changes from `before` to `after` (either may be null); `stored` is a scenario the repository already saved. */
  saveTrip(before: Trip | null, after: Trip | null, stored?: ID): void {
    this.enqueue(tripChanges(before, after, stored));
  }

  /** Replaces all the user's trips (restoring the sample data). */
  replaceTrips(ownerId: ID, trips: Trip[]): void {
    this.enqueue([{ type: 'deleteTripsOf', ownerId }, ...trips.flatMap((t) => tripChanges(null, t))]);
  }

  /** Has the repository store a copy of a scenario, after the writes already waiting; resolves with the copy. */
  duplicateScenario(tripId: ID, scenarioId: ID, name: string): Promise<Scenario> {
    return new Promise((done, fail) => this.enqueue([{ type: 'duplicateScenario', tripId, scenarioId, name, done, fail }]));
  }

  savePreferences(userId: ID, settings: AppSettings): void {
    // Only the latest preferences matter.
    this.queue = this.queue.filter(({ op }, i) => !(op.type === 'savePreferences' && op.userId === userId && !(i === 0 && this.running)));
    this.enqueue([{ type: 'savePreferences', userId, settings }]);
  }

  /** Sends the waiting writes again. */
  retry(): Promise<void> {
    this._failed.set(false);
    this._lastError.set(null);
    return this.run();
  }

  /** Drops writes that could not be sent (e.g. when another user signs in). */
  discard(): void {
    if (!this._failed()) return;
    for (const { op } of this.queue) if (op.type === 'duplicateScenario') op.fail(new Error('Discarded'));
    this.queue = [];
    this._failed.set(false);
    this._lastError.set(null);
  }

  /** Resolves when every queued write has been sent, or one failed. */
  async whenIdle(): Promise<void> {
    while (this.running) await this.running;
  }

  private enqueue(ops: WriteOp[]): void {
    if (!ops.length) return;
    const repos = this.selector.current();
    this.queue.push(...ops.map((op) => ({ op, repos })));
    void this.run();
  }

  private run(): Promise<void> {
    if (this.running || this._failed()) return this.running ?? Promise.resolve();
    this.running = (async () => {
      while (this.queue.length) {
        try {
          await this.send(this.queue[0]);
          this.queue.shift();
        } catch (err) {
          console.error(err);
          this._lastError.set(err);
          this._failed.set(true);
          break;
        }
      }
    })().finally(() => (this.running = null));
    return this.running;
  }

  private async send({ op, repos }: QueuedWrite): Promise<void> {
    switch (op.type) {
      case 'saveTrip':
        return repos.trips.save(op.trip);
      case 'deleteTrip':
        return repos.trips.delete(op.tripId, { removeBookings: op.removeBookings });
      case 'deleteTripsOf':
        return repos.trips.deleteAllOf(op.ownerId);
      case 'saveScenario':
        return repos.scenarios.save(op.tripId, op.scenario);
      case 'deleteScenario':
        return repos.scenarios.delete(op.tripId, op.scenarioId);
      case 'duplicateScenario':
        return op.done(await repos.scenarios.duplicate(op.tripId, op.scenarioId, op.name));
      case 'savePlan':
        return repos.plans.save(op.tripId, op.scenarioId, op.plan);
      case 'deletePlan':
        return repos.plans.delete(op.tripId, op.scenarioId, op.planId);
      case 'reorderPlans':
        return repos.plans.reorder(op.tripId, op.scenarioId, op.planIds);
      case 'saveExpense':
        return repos.expenses.save(op.tripId, op.expense);
      case 'deleteExpense':
        return repos.expenses.delete(op.tripId, op.expenseId);
      case 'savePreferences':
        return repos.preferences.save(op.userId, op.settings);
    }
  }
}
