import { plural, t, translatedLabels } from './i18n';
import { addDays, compactRange, diffDays, formatDate } from './dates';
import { convert, ExchangeRates } from './money';
import { rentalQuantityLabel, rentalTotal, rentalUnits } from './rentals';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  ExpenseCategory,
  ID,
  ISODate,
  ItineraryItem,
  Money,
  Payment,
  Reservation,
  ReservationTargetType,
  Scenario,
  Stay,
  Trip,
} from './models';

export type LineStatus = 'estimated' | 'reserved' | 'paid';

export const LINE_STATUS_LABELS = translatedLabels<LineStatus>('shared.lineStatus', ['estimated', 'reserved', 'paid']);

/** A single cost line of a scenario: one stay, rental or itinerary item. */
export interface BudgetLine {
  targetType: ReservationTargetType;
  targetId: ID;
  title: string;
  category: ExpenseCategory;
  date?: ISODate;
  dateLabel: string;
  unit: Money;
  quantity: number;
  quantityLabel: string;
  /** What the line costs: the confirmed amount once booked, otherwise the estimate (own currency). */
  total: Money;
  /** `total` converted to the trip currency. */
  totalBase: number;
  /** For a price entered in another currency (and not booked): the total as entered. */
  original?: Money;
  /** Plan estimate (unit × quantity) in the trip currency; differs from totalBase only when booked. */
  estimateBase: number;
  status: LineStatus;
  reservation?: Reservation;
  /** Paid amount (trip currency). */
  paidBase: number;
}

export interface BudgetSummary {
  target: number;
  total: number;
  byCategory: Record<ExpenseCategory, number>;
  /** Sum of reservations for this scenario. */
  confirmed: number;
  /** Paid towards this scenario's reservations. */
  paid: number;
  /** Confirmed but not yet paid. */
  pendingConfirmed: number;
  /** Estimated cost of lines with no reservation. */
  unconfirmed: number;
  available: number;
  perPerson: number;
  usage: number;
}

export function stayNights(stay: Pick<Stay, 'checkIn' | 'checkOut'>): number {
  return Math.max(0, diffDays(stay.checkIn, stay.checkOut));
}

/** Two stays of one scenario that share nights: from `from` (first shared night) to `to` (the morning after the last). */
export interface StayOverlap {
  first: Stay;
  second: Stay;
  from: ISODate;
  to: ISODate;
  nights: number;
}

/**
 * Stays of the scenario booked for the same night. Not a schedule conflict
 * (check-in and check-out never clash): a warning that one of them is probably
 * a mistake or paid twice. A check-out on the day of the next check-in shares
 * no night.
 */
export function overlappingStays(scenario: Pick<Scenario, 'stays'>): StayOverlap[] {
  // By check-in; on the same day, in the order of the scenario (sort is stable).
  const stays = scenario.stays.filter((s) => s.checkOut > s.checkIn).sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  const out: StayOverlap[] = [];
  stays.forEach((first, i) => {
    for (const second of stays.slice(i + 1)) {
      if (second.checkIn >= first.checkOut) break;
      const to = first.checkOut < second.checkOut ? first.checkOut : second.checkOut;
      out.push({ first, second, from: second.checkIn, to, nights: diffDays(second.checkIn, to) });
    }
  });
  return out;
}

/** "«A» and «B» share 2 nights (20–21 May)." in the active language. */
export function stayOverlapMessage(o: StayOverlap): string {
  const last = addDays(o.to, -1);
  const dates = o.from === last ? formatDate(o.from, { day: 'numeric', month: 'short' }) : compactRange(o.from, last);
  return t('shared.stayOverlap.message', { first: o.first.name, second: o.second.name, nights: plural(o.nights, 'night'), dates });
}

/** Rooms a stay's price counts (at least 1). A price for the whole stay is already the total: always 1. */
export function stayRooms(stay: Pick<Stay, 'rooms' | 'priceMode'>): number {
  return stay.priceMode === 'total' ? 1 : Math.max(1, Math.floor(stay.rooms ?? 1));
}

/** What a stay's price is multiplied by: nights × rooms for a price per night, 1 for a total. */
export function stayUnits(stay: Pick<Stay, 'checkIn' | 'checkOut' | 'priceMode' | 'rooms'>): number {
  return (stay.priceMode === 'total' ? 1 : stayNights(stay)) * stayRooms(stay);
}

export function stayTotal(stay: Stay): Money {
  return { amount: stay.nightlyRate.amount * stayUnits(stay), currency: stay.nightlyRate.currency };
}

/** Price of one night of one room (comparisons of stays are per night). */
export function stayNightPrice(stay: Stay): Money {
  const amount = stay.priceMode === 'total' ? stay.nightlyRate.amount / Math.max(1, stayNights(stay)) : stay.nightlyRate.amount;
  return { amount: Math.round(amount * 100) / 100, currency: stay.nightlyRate.currency };
}

/** "3 nights", "3 nights × 2 rooms", "whole stay". */
export function stayQuantityLabel(stay: Stay): string {
  const rooms = stayRooms(stay);
  const base = stay.priceMode === 'total' ? t('shared.stayForm.priceModes.total') : plural(stayNights(stay), 'night');
  return rooms > 1 ? `${base} × ${plural(rooms, 'room')}` : base;
}

export function itemTotal(item: ItineraryItem): Money {
  return { amount: item.cost.amount * (item.quantity || 1), currency: item.cost.currency };
}

export function itemCategory(item: ItineraryItem): ExpenseCategory {
  return item.category ?? item.type;
}

/**
 * A plan without a date (travel insurance, an eSIM, a pass…): it counts only in
 * the budget (in the expenses table, "No date") and in the PDF's last row.
 */
export function isGeneralExpense(item: Pick<ItineraryItem, 'date'>): boolean {
  return !item.date;
}

/** "Travel insurance", or "City tax (Stay)": the concept, always, with its category unless it is "Other". */
export function generalExpenseLabel(item: ItineraryItem): string {
  const category = itemCategory(item);
  return category === 'other' ? item.title : `${item.title} (${CATEGORY_LABELS[category]})`;
}

function paidFor(reservationId: ID, payments: Payment[], trip: Trip, rates: ExchangeRates): number {
  return payments
    .filter((p) => p.reservationId === reservationId && p.paidAt)
    .reduce((sum, p) => sum + convert(p.amount, trip.currency, rates), 0);
}

export function findReservation(trip: Trip, scenarioId: ID, targetId: ID): Reservation | undefined {
  return trip.reservations.find((r) => r.scenarioId === scenarioId && r.targetId === targetId);
}

export function budgetLines(trip: Trip, scenario: Scenario, rates: ExchangeRates): BudgetLine[] {
  const lines: BudgetLine[] = [];

  const withStatus = (base: Omit<BudgetLine, 'status' | 'reservation' | 'paidBase' | 'estimateBase'>): BudgetLine => {
    const reservation = findReservation(trip, scenario.id, base.targetId);
    if (!reservation) return { ...base, estimateBase: base.totalBase, status: 'estimated', paidBase: 0 };
    // Booked: the line is what was confirmed, in the booking's currency.
    delete base.original;
    const paidBase = paidFor(reservation.id, trip.payments, trip, rates);
    const reservedBase = convert(reservation.amount, trip.currency, rates);
    // Once booked, the trip costs what was confirmed. Later edits to the plan
    // (price, chosen alternative) only change the estimate, never the commitment.
    return {
      ...base,
      total: reservation.amount,
      totalBase: reservedBase,
      estimateBase: base.totalBase,
      reservation,
      paidBase,
      status: paidBase >= reservedBase - 0.5 ? 'paid' : 'reserved',
    };
  };

  for (const stay of scenario.stays) {
    const units = stayUnits(stay);
    const total = stayTotal(stay);
    lines.push(
      withStatus({
        targetType: 'stay',
        targetId: stay.id,
        title: stay.name,
        category: 'stay',
        date: stay.checkIn,
        dateLabel: `${compactRange(stay.checkIn, stay.checkOut)}`,
        unit: stay.nightlyRate,
        quantity: units,
        quantityLabel: stayQuantityLabel(stay),
        total,
        totalBase: convert(total, trip.currency, rates),
        ...(stay.nightlyRateOriginal ? { original: { amount: stay.nightlyRateOriginal.amount * units, currency: stay.nightlyRateOriginal.currency } } : {}),
      }),
    );
  }

  // A rental car counts as transport, per day or in total.
  for (const rental of scenario.rentals ?? []) {
    const units = rentalUnits(rental);
    const total = rentalTotal(rental);
    lines.push(
      withStatus({
        targetType: 'rental',
        targetId: rental.id,
        title: rental.name,
        category: 'transport',
        date: rental.pickupDate,
        dateLabel: compactRange(rental.pickupDate, rental.dropoffDate),
        unit: rental.price,
        quantity: units,
        quantityLabel: rentalQuantityLabel(rental),
        total,
        totalBase: convert(total, trip.currency, rates),
        ...(rental.priceOriginal ? { original: { amount: rental.priceOriginal.amount * units, currency: rental.priceOriginal.currency } } : {}),
      }),
    );
  }

  for (const item of scenario.items) {
    const total = itemTotal(item);
    lines.push(
      withStatus({
        targetType: 'item',
        targetId: item.id,
        title: item.title,
        category: itemCategory(item),
        date: item.date,
        dateLabel: !item.date ? t('shared.noDate') : item.endDate && item.endDate > item.date ? compactRange(item.date, item.endDate) : formatDate(item.date, { day: 'numeric', month: 'short', year: 'numeric' }),
        unit: item.cost,
        quantity: item.quantity || 1,
        quantityLabel: `${item.quantity || 1}`,
        total,
        totalBase: convert(total, trip.currency, rates),
        ...(item.costOriginal ? { original: { amount: item.costOriginal.amount * (item.quantity || 1), currency: item.costOriginal.currency } } : {}),
      }),
    );
  }

  return lines.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
}

export function emptyCategories(): Record<ExpenseCategory, number> {
  return Object.fromEntries(CATEGORY_ORDER.map((c) => [c, 0])) as Record<ExpenseCategory, number>;
}

export function summarize(trip: Trip, scenario: Scenario, rates: ExchangeRates): BudgetSummary {
  const lines = budgetLines(trip, scenario, rates);
  const byCategory = emptyCategories();
  let total = 0;
  let unconfirmed = 0;
  for (const line of lines) {
    byCategory[line.category] += line.totalBase;
    total += line.totalBase;
    if (!line.reservation) unconfirmed += line.totalBase;
  }

  const reservations = trip.reservations.filter((r) => r.scenarioId === scenario.id);
  const confirmed = reservations.reduce((s, r) => s + convert(r.amount, trip.currency, rates), 0);
  const paid = reservations.reduce((s, r) => s + paidFor(r.id, trip.payments, trip, rates), 0);
  const target = trip.budget.target;

  return {
    target,
    total,
    byCategory,
    confirmed,
    paid,
    pendingConfirmed: Math.max(0, confirmed - paid),
    unconfirmed,
    available: target - total,
    perPerson: total / Math.max(1, trip.travelers),
    usage: target > 0 ? total / target : 0,
  };
}

export interface PendingPayment {
  payment: Payment;
  reservation: Reservation;
  title: string;
  category: ExpenseCategory;
  amountBase: number;
}

/** Unpaid payments for the scenario's reservations, soonest first. */
export function pendingPayments(trip: Trip, scenario: Scenario, rates: ExchangeRates): PendingPayment[] {
  const titleOf = (r: Reservation): { title: string; category: ExpenseCategory } => {
    if (r.targetType === 'stay') {
      const stay = scenario.stays.find((s) => s.id === r.targetId);
      return { title: stay?.name ?? r.provider, category: 'stay' };
    }
    if (r.targetType === 'rental') {
      const rental = scenario.rentals?.find((x) => x.id === r.targetId);
      return { title: rental?.name ?? r.provider, category: 'transport' };
    }
    const item = scenario.items.find((i) => i.id === r.targetId);
    return { title: item?.title ?? r.provider, category: item ? itemCategory(item) : 'other' };
  };

  return trip.payments
    .filter((p) => !p.paidAt)
    .map((payment) => {
      const reservation = trip.reservations.find((r) => r.id === payment.reservationId);
      return reservation && reservation.scenarioId === scenario.id ? { payment, reservation } : null;
    })
    .filter((x): x is { payment: Payment; reservation: Reservation } => !!x)
    .map(({ payment, reservation }) => ({
      payment,
      reservation,
      ...titleOf(reservation),
      amountBase: convert(payment.amount, trip.currency, rates),
    }))
    .sort((a, b) => (a.payment.dueDate ?? '9999').localeCompare(b.payment.dueDate ?? '9999'));
}
