import { t, translatedLabels } from '../../core/i18n/locale';
import { plural } from '../../core/i18n/plural';
import { findReservation, stayNights } from '../../domain/budget';
import { Alternative, AlternativeGroup, Scenario, Trip } from '../../domain/models';
import { convert, ExchangeRates } from '../../domain/money';
import { compactRange, formatDate, formatTime } from '../../domain/dates';
import { IconName } from '../../shared/icon.component';
import { itemIcon } from '../../shared/ui-helpers';

export interface AlternativeOption {
  alternative: Alternative;
  selected: boolean;
  reserved: boolean;
  /** Line total for this option (unit × quantity or nights), in the trip currency. */
  totalBase: number;
  /** Difference vs. the currently selected option, in the trip currency. */
  delta: number;
  multiplier: number;
}

/** Units the alternative's price is multiplied by (travellers for transport, nights for stays). */
export function groupMultiplier(scenario: Scenario, group: AlternativeGroup): number {
  if (group.kind === 'stay') {
    const stay = scenario.stays.find((s) => s.id === group.targetId);
    return stay ? stayNights(stay) : 1;
  }
  return scenario.items.find((i) => i.id === group.targetId)?.quantity ?? 1;
}

export function alternativeOptions(trip: Trip, scenario: Scenario, group: AlternativeGroup, rates: ExchangeRates): AlternativeOption[] {
  const multiplier = groupMultiplier(scenario, group);
  const reservation = findReservation(trip, scenario.id, group.targetId);
  const totals = group.alternatives.map((a) => convert(a.price, trip.currency, rates) * multiplier);
  const selectedIdx = group.alternatives.findIndex((a) => a.id === group.selectedAlternativeId);
  const selectedTotal = totals[selectedIdx] ?? 0;
  return group.alternatives.map((alternative, i) => ({
    alternative,
    selected: alternative.id === group.selectedAlternativeId,
    reserved: !!reservation && (reservation.alternativeId ? reservation.alternativeId === alternative.id : alternative.id === group.selectedAlternativeId),
    totalBase: totals[i],
    delta: totals[i] - selectedTotal,
    multiplier,
  }));
}

export type GroupStatus = 'pending' | 'decided' | 'reserved' | 'single';

export const GROUP_KIND_LABELS = translatedLabels<AlternativeGroup['kind']>('studio.alternatives.kind', ['transport', 'stay', 'activity']);

export const GROUP_STATUS_LABELS = translatedLabels<GroupStatus>('studio.alternatives.status', ['pending', 'decided', 'reserved', 'single']);

export interface GroupView {
  group: AlternativeGroup;
  options: AlternativeOption[];
  chosen?: AlternativeOption;
  context: string;
  icon: IconName;
  status: GroupStatus;
  cheapest: number;
}

/**
 * A decision is pending while there is something to choose (2+ options), it
 * has not been booked, and the traveller has not explicitly picked one yet.
 */
export function groupStatus(group: AlternativeGroup, options: AlternativeOption[]): GroupStatus {
  if (options.some((o) => o.reserved)) return 'reserved';
  if (options.length < 2) return 'single';
  return group.decided ? 'decided' : 'pending';
}

export function describeGroup(trip: Trip, scenario: Scenario, group: AlternativeGroup, rates: ExchangeRates): GroupView {
  const options = alternativeOptions(trip, scenario, group, rates);
  const item = group.kind !== 'stay' ? scenario.items.find((i) => i.id === group.targetId) : undefined;
  const stay = group.kind === 'stay' ? scenario.stays.find((s) => s.id === group.targetId) : undefined;
  let context = '';
  if (item) {
    const when = item.date ? formatDate(item.date, { weekday: 'short', day: 'numeric', month: 'short' }) : t('shared.noDate');
    context = `${when} · ${plural(item.quantity, 'person')}`;
  } else if (stay) {
    const nights = stayNights(stay);
    context = `${compactRange(stay.checkIn, stay.checkOut)} · ${plural(nights, 'night')}`;
  }
  return {
    group,
    options,
    chosen: options.find((o) => o.selected),
    context,
    icon: item ? itemIcon(item) : 'hotel',
    status: groupStatus(group, options),
    cheapest: Math.min(...options.map((o) => o.totalBase)),
  };
}

/** "Vueling · 7:15 AM → 9:10 AM · 1h 55m · ★ 4.6", skipping empty parts. */
export function alternativeMeta(a: Alternative): string {
  return [a.provider, a.startTime ? `${formatTime(a.startTime)} → ${formatTime(a.endTime)}` : '', a.duration, a.rating ? `★ ${a.rating}` : '']
    .filter(Boolean)
    .join(' · ');
}

