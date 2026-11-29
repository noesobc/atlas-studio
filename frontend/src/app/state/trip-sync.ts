import { inject, Injectable, signal } from '@angular/core';
import {
  AppSettings,
  ExpensesRepository,
  PlansRepository,
  PreferencesRepository,
  ScenarioRecord,
  scenarioRecord,
  ScenariosRepository,
  TripRecord,
  tripRecord,
  TripsRepository,
} from '../data/repositories';
import type { ID, ItineraryItem, Payment, Trip } from '../domain/models';

/** One call to a repository. */
export type WriteOp =
  | { type: 'saveTrip'; trip: TripRecord }
  | { type: 'deleteTrip'; tripId: ID }
  | { type: 'deleteTripsOf'; ownerId: ID }
  | { type: 'saveScenario'; tripId: ID; scenario: ScenarioRecord }
  | { type: 'deleteScenario'; tripId: ID; scenarioId: ID }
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

/**
 * The repository calls that turn `before` into `after` (null = the trip does
 * not exist). The store changes trips immutably, so anything that kept its
 * reference is unchanged and is not written again.
 */
export function tripChanges(before: Trip | null, after: Trip | null): WriteOp[] {
  if (!after) return before ? [{ type: 'deleteTrip', tripId: before.id }] : [];
  const tripId = after.id;
  const ops: WriteOp[] = [];

  const record = tripRecord(after);
  if (!before || shallowChanged(tripRecord(before), record)) ops.push({ type: 'saveTrip', trip: record });

  // Scenarios and their plans.
  const oldScenarios = new Map((before?.scenarios ?? []).map((s) => [s.id, s]));
  for (const scenario of after.scenarios) {
    const old = oldScenarios.get(scenario.id);
    oldScenarios.delete(scenario.id);
    if (old === scenario) continue;
    const scenarioId = scenario.id;
    if (!old || shallowChanged(scenarioRecord(old), scenarioRecord(scenario))) {
      ops.push({ type: 'saveScenario', tripId, scenario: scenarioRecord(scenario) });
    }
    const oldItems = new Map((old?.items ?? []).map((i) => [i.id, i]));
    for (const plan of scenario.items) {
      if (oldItems.get(plan.id) !== plan) ops.push({ type: 'savePlan', tripId, scenarioId, plan });
    }
    const ids = new Set(scenario.items.map((i) => i.id));
    for (const id of oldItems.keys()) if (!ids.has(id)) ops.push({ type: 'deletePlan', tripId, scenarioId, planId: id });
    // New plans are appended; anything else needs the order sent explicitly.
    const expected = [...(old?.items ?? []).filter((i) => ids.has(i.id)).map((i) => i.id), ...scenario.items.filter((i) => !oldItems.has(i.id)).map((i) => i.id)];
    const actual = scenario.items.map((i) => i.id);
    if (expected.join() !== actual.join()) ops.push({ type: 'reorderPlans', tripId, scenarioId, planIds: actual });
  }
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

/**
 * Talks to the repositories for the store: assembles trips from their
 * resources and sends changes in order. Writes run one at a time; if one
 * fails, it and the following ones wait (`failed()`) until `retry()`, so no
 * change is lost or applied out of order.
 */
@Injectable({ providedIn: 'root' })
export class TripSync {
  private readonly tripsRepo = inject(TripsRepository);
  private readonly scenariosRepo = inject(ScenariosRepository);
  private readonly plansRepo = inject(PlansRepository);
  private readonly expensesRepo = inject(ExpensesRepository);
  private readonly preferencesRepo = inject(PreferencesRepository);

  private queue: WriteOp[] = [];
  private running: Promise<void> | null = null;
  private readonly _failed = signal(false);
  /** A write failed; it and the later ones are waiting for `retry()`. */
  readonly failed = this._failed.asReadonly();

  // ------------------------------------------------------------------ reads

  /** The user's trips with their scenarios, plans and expenses. */
  async loadTrips(ownerId: ID): Promise<Trip[]> {
    const records = await this.tripsRepo.list(ownerId);
    return Promise.all(records.map((record) => this.loadTrip(record)));
  }

  private async loadTrip(record: TripRecord): Promise<Trip> {
    const [scenarios, payments] = await Promise.all([this.scenariosRepo.list(record.id), this.expensesRepo.list(record.id)]);
    const withPlans = await Promise.all(scenarios.map(async (s) => ({ ...s, items: await this.plansRepo.list(record.id, s.id) })));
    return { ...record, scenarios: withPlans, payments };
  }

  loadPreferences(userId: ID): Promise<Partial<AppSettings>> {
    return this.preferencesRepo.load(userId);
  }

  // ------------------------------------------------------------------ writes

  /** Sends the changes from `before` to `after` (either may be null). */
  saveTrip(before: Trip | null, after: Trip | null): void {
    this.enqueue(tripChanges(before, after));
  }

  /** Replaces all the user's trips (restoring the sample data). */
  replaceTrips(ownerId: ID, trips: Trip[]): void {
    this.enqueue([{ type: 'deleteTripsOf', ownerId }, ...trips.flatMap((t) => tripChanges(null, t))]);
  }

  savePreferences(userId: ID, settings: AppSettings): void {
    // Only the latest preferences matter.
    this.queue = this.queue.filter((op) => !(op.type === 'savePreferences' && op.userId === userId && !this.isHead(op)));
    this.enqueue([{ type: 'savePreferences', userId, settings }]);
  }

  /** Sends the waiting writes again. */
  retry(): Promise<void> {
    this._failed.set(false);
    return this.run();
  }

  /** Drops writes that could not be sent (e.g. when another user signs in). */
  discard(): void {
    if (!this._failed()) return;
    this.queue = [];
    this._failed.set(false);
  }

  /** Resolves when every queued write has been sent, or one failed. */
  async whenIdle(): Promise<void> {
    while (this.running) await this.running;
  }

  private enqueue(ops: WriteOp[]): void {
    if (!ops.length) return;
    this.queue.push(...ops);
    void this.run();
  }

  private isHead(op: WriteOp): boolean {
    return !!this.running && this.queue[0] === op;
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
          this._failed.set(true);
          break;
        }
      }
    })().finally(() => (this.running = null));
    return this.running;
  }

  private send(op: WriteOp): Promise<void> {
    switch (op.type) {
      case 'saveTrip':
        return this.tripsRepo.save(op.trip);
      case 'deleteTrip':
        return this.tripsRepo.delete(op.tripId);
      case 'deleteTripsOf':
        return this.tripsRepo.deleteAllOf(op.ownerId);
      case 'saveScenario':
        return this.scenariosRepo.save(op.tripId, op.scenario);
      case 'deleteScenario':
        return this.scenariosRepo.delete(op.tripId, op.scenarioId);
      case 'savePlan':
        return this.plansRepo.save(op.tripId, op.scenarioId, op.plan);
      case 'deletePlan':
        return this.plansRepo.delete(op.tripId, op.scenarioId, op.planId);
      case 'reorderPlans':
        return this.plansRepo.reorder(op.tripId, op.scenarioId, op.planIds);
      case 'saveExpense':
        return this.expensesRepo.save(op.tripId, op.expense);
      case 'deleteExpense':
        return this.expensesRepo.delete(op.tripId, op.expenseId);
      case 'savePreferences':
        return this.preferencesRepo.save(op.userId, op.settings);
    }
  }
}
