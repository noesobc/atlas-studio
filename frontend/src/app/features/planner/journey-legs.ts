import { AbstractControl, FormBuilder, FormControl, FormGroup, ValidationErrors } from '@angular/forms';
import { Destination, diffDays, distanceKm, ID, ISODate, ItineraryItem, Place, realMinutes, toInstant, TransportMode, TransportSegment, Day, zoneAt } from '@atlas/domain';

/**
 * A journey in the plan form is a list of legs (one for a plain journey; more
 * for a flight with a layover or a multi-city booking). The plan's own day,
 * times and places come from the first and last legs.
 */
export type LegGroup = FormGroup<{
  from: FormControl<Place | null>;
  to: FormControl<Place | null>;
  departDate: FormControl<string>;
  departTime: FormControl<string>;
  arriveDate: FormControl<string>;
  arriveTime: FormControl<string>;
  carrier: FormControl<string>;
  number: FormControl<string>;
  /** "I leave the airport/station" at the stop this leg lands at (not for the last leg). */
  leaveAirport: FormControl<boolean>;
}>;
export type LegValue = ReturnType<LegGroup['getRawValue']>;

/** Modes that can have several legs; a car or a taxi is a single leg. */
export const MULTI_LEG_MODES: readonly TransportMode[] = ['flight', 'train', 'bus', 'ferry'];

/** Within this distance of a destination, a journey's arrival place is in it. */
export const NEAR_DESTINATION_KM = 50;

export function legGroup(fb: FormBuilder, v: Partial<LegValue> = {}): LegGroup {
  return fb.nonNullable.group({
    from: fb.control<Place | null>(v.from ?? null),
    to: fb.control<Place | null>(v.to ?? null),
    departDate: [v.departDate ?? ''],
    departTime: [v.departTime ?? ''],
    arriveDate: [v.arriveDate ?? ''],
    arriveTime: [v.arriveTime ?? ''],
    carrier: [v.carrier ?? ''],
    number: [v.number ?? ''],
    leaveAirport: [v.leaveAirport ?? false],
  });
}

/** The legs of a plan as the form shows them: its segments, or the plan itself as one leg. */
export function initialLegs(item: Partial<ItineraryItem> | undefined): Partial<LegValue>[] {
  if (item?.segments && item.segments.length > 1) {
    return item.segments.map((s) => ({ ...s, carrier: s.carrier ?? '', number: s.number ?? '', leaveAirport: !!s.leaveAirport }));
  }
  const date = item?.date ?? '';
  return [
    {
      from: item?.origin ?? null,
      to: item?.location ?? null,
      departDate: date,
      departTime: item?.startTime ?? '',
      arriveDate: item?.endDate ?? date,
      arriveTime: item?.endTime ?? '',
    },
  ];
}

/** Zones of a leg's ends: from its places; a last leg without a place lands in its destination's zone. */
export function legZones(leg: Pick<LegValue, 'from' | 'to'>, fallback?: string): { start?: string; end?: string } {
  const end = zoneAt(leg.to) ?? fallback;
  return { start: zoneAt(leg.from) ?? end, end };
}

/** Real minutes of a leg, or null without a day or times. */
export function legMinutes(leg: LegValue, fallback?: string): number | null {
  if (!leg.departDate || !leg.departTime || !leg.arriveTime) return null;
  const { start, end } = legZones(leg, fallback);
  return realMinutes({ date: leg.departDate, endDate: leg.arriveDate && leg.arriveDate > leg.departDate ? leg.arriveDate : undefined, startTime: leg.departTime, endTime: leg.arriveTime, startZone: start, endZone: end });
}

/** Real minutes between landing at a stop and leaving it on the next leg. */
export function stopMinutes(arriving: LegValue, leaving: LegValue): number | null {
  if (!arriving.arriveTime || !leaving.departDate || !leaving.departTime) return null;
  const zone = zoneAt(arriving.to) ?? zoneAt(leaving.from);
  const landed = toInstant(arriving.arriveDate || arriving.departDate, arriving.arriveTime, zone);
  const left = toInstant(leaving.departDate, leaving.departTime, zoneAt(leaving.from) ?? zone);
  return Math.round(left.diff(landed, 'minutes').minutes);
}

/**
 * The legs' times must follow each other: each arrival after its departure
 * (`legOrder`, with the leg's index) and each departure after the previous
 * arrival (`legGap`, with the index of the leg that leaves). With several legs,
 * each needs both places, its day and both times (`legsIncomplete`). A single
 * leg without a day compares plain clock times, as any plan.
 */
export function legsCheck(fallbackZone: () => string | undefined) {
  return (group: AbstractControl): ValidationErrors | null => {
    const v = group.value as { type: string; legs?: LegValue[] };
    const legs = v.legs ?? [];
    if (v.type !== 'transport' || !legs.length) return null;
    const zone = fallbackZone();
    if (legs.length > 1 && legs.some((l) => !l.from || !l.to || !l.departDate || !l.departTime || !l.arriveTime)) return { legsIncomplete: true };
    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i];
      if (!leg.departTime || !leg.arriveTime) continue;
      if (!leg.departDate) {
        if (leg.arriveTime <= leg.departTime) return { legOrder: i };
        continue;
      }
      const minutes = legMinutes(leg, i === legs.length - 1 ? zone : undefined);
      if (minutes !== null && minutes <= 0) return { legOrder: i };
      if (i > 0) {
        const gap = stopMinutes(legs[i - 1], leg);
        if (gap !== null && gap < 0) return { legGap: i };
      }
    }
    return null;
  };
}

/**
 * The destination a journey arrives in: the nearest one within 50 km of the
 * last leg's place (of a place visited more than once, the visit nearest the
 * arrival day); without a place, the one it was opened with (a leg of the
 * route); otherwise the destination of the arrival day.
 */
export function arrivalDestination(destinations: Destination[], days: Pick<Day, 'date' | 'destinationId'>[], to: Place | null, arrivalDate: ISODate | '', fallback?: ID): ID | undefined {
  if (to) {
    const near = destinations
      .map((d) => ({ d, km: distanceKm(d, to) }))
      .filter((x) => x.km < NEAR_DESTINATION_KM)
      .sort((a, b) => a.km - b.km);
    if (near.length) {
      // The same city twice (two visits): the one whose days are nearest the arrival.
      const visits = near.filter((x) => x.km - near[0].km < 5);
      if (visits.length > 1 && arrivalDate) {
        const gap = (id: ID) => Math.min(Infinity, ...days.filter((d) => d.destinationId === id).map((d) => Math.abs(diffDays(d.date, arrivalDate))));
        return [...visits].sort((a, b) => gap(a.d.id) - gap(b.d.id))[0].d.id;
      }
      return near[0].d.id;
    }
  } else if (fallback) {
    return fallback;
  }
  return days.find((d) => d.date === arrivalDate)?.destinationId ?? (to ? undefined : fallback);
}

/** A plan's day, times and places from its legs, and the legs themselves when there are several. */
export function journeyFields(legs: LegValue[]): Pick<ItineraryItem, 'date' | 'startTime' | 'endTime' | 'endDate' | 'origin' | 'location' | 'segments'> {
  const first = legs[0];
  const last = legs.at(-1)!;
  const date = first.departDate || undefined;
  const arrival = last.arriveDate || last.departDate;
  return {
    date,
    startTime: first.departTime || undefined,
    endTime: last.arriveTime || undefined,
    endDate: date && arrival && arrival > date ? arrival : undefined,
    origin: first.from ?? undefined,
    location: last.to ?? undefined,
    segments: legs.length > 1 ? legs.map((l, i) => segment(l, i === legs.length - 1)) : undefined,
  };
}

function segment(l: LegValue, last: boolean): TransportSegment {
  const leg: TransportSegment = {
    from: l.from!,
    to: l.to!,
    departDate: l.departDate,
    departTime: l.departTime,
    arriveDate: l.arriveDate || l.departDate,
    arriveTime: l.arriveTime,
  };
  if (l.carrier.trim()) leg.carrier = l.carrier.trim();
  if (l.number.trim()) leg.number = l.number.trim();
  if (l.leaveAirport && !last) leg.leaveAirport = true;
  return leg;
}

/** Several legs as one, for a mode with a single leg (a taxi): from the first departure to the last arrival. */
export function mergedLeg(legs: LegValue[]): Partial<LegValue> {
  const first = legs[0];
  const last = legs.at(-1)!;
  return { ...first, to: last.to, arriveDate: last.arriveDate, arriveTime: last.arriveTime, leaveAirport: false };
}
