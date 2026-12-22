import { t } from '../../core/i18n/locale';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { endsOnLaterDay, formatTime, GeoPoint, hasStops, ID, itemsForDate, ItineraryItem, Layover, layovers, Place, Rental, rentalDays, rentalEvents, Stay, stayEvents, stopName, stayNights, today } from '@atlas/domain';
import { MapMarker } from '../../map/trip-map.component';
import { StripDay } from '../../shared/day-strip.component';
import { itemIcon } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';
import { RouteLogistics, routeLogistics } from './route-logistics';

export type Selection = { kind: 'item' | 'stay' | 'rental' | 'destination'; id: ID } | null;

export type AgendaEntry =
  | { kind: 'item'; id: ID; time: string; item: ItineraryItem; /** Overnight journey shown on its arrival day. */ arrival?: boolean }
  | { kind: 'stay'; id: ID; time: string; stay: Stay; nights: number; moment: 'in' | 'out'; /** Time set by the user (not the usual default). */ explicit: boolean }
  /** A car rental's pick-up or drop-off: a marker like a check-in, never a conflict. */
  | { kind: 'rental'; id: ID; time: string; rental: Rental; days: number; moment: 'pickup' | 'dropoff'; place?: Place; explicit: boolean }
  /** A stop of a journey that day; a free one ("I leave the airport") can take plans. */
  | { kind: 'layover'; id: string; time: string; item: ItineraryItem; layover: Layover };

/** View state of a trip's day, its agenda and its map: shared by the Trip Studio panels (provided by StudioPage) and the phone Map page. */
@Injectable()
export class StudioState {
  private readonly store = inject(AtlasStore);

  readonly mode = signal<'route' | 'agenda'>('agenda');
  readonly mapMode = signal<'day' | 'full'>('day');
  readonly dayIndex = signal(0);
  readonly selection = signal<Selection>(null);

  readonly scenario = this.store.activeScenario;
  readonly days = this.store.days;

  readonly day = computed(() => {
    const days = this.days();
    return days[Math.min(this.dayIndex(), days.length - 1)] ?? null;
  });

  /** Route and logistics: each destination with its stays and journeys, and the way home. */
  readonly logistics = computed<RouteLogistics>(() => {
    const scenario = this.scenario();
    const trip = this.store.currentTrip();
    return scenario && trip ? routeLogistics(scenario, this.days(), trip.endDate) : { stops: [], return: [] };
  });

  /** The trip's days for the day strip (phones), with how many plans each has. */
  readonly stripDays = computed<StripDay[]>(() => {
    const scenario = this.scenario();
    return this.days().map((d) => ({
      date: d.date,
      n: d.index + 1,
      place: d.destinationName ?? undefined,
      plans: scenario ? itemsForDate(scenario, d.date).length + scenario.items.filter((i) => endsOnLaterDay(i) && i.endDate === d.date).length : 0,
    }));
  });

  readonly agenda = computed<AgendaEntry[]>(() => {
    const scenario = this.scenario();
    const day = this.day();
    if (!scenario || !day) return [];
    const entries: AgendaEntry[] = itemsForDate(scenario, day.date).map((item) => ({
      kind: 'item',
      id: item.id,
      time: item.startTime ?? '',
      item,
    }));
    for (const item of scenario.items.filter((i) => endsOnLaterDay(i) && i.endDate === day.date)) {
      entries.push({ kind: 'item', id: item.id, time: item.endTime ?? '', item, arrival: true });
    }
    for (const item of scenario.items.filter(hasStops)) {
      for (const layover of layovers(item).filter((l) => l.startDate === day.date)) {
        entries.push({ kind: 'layover', id: `${item.id}~${layover.index}`, time: layover.start, item, layover });
      }
    }
    for (const e of stayEvents(scenario, day.date)) {
      entries.push({ kind: 'stay', id: e.stay.id, time: e.time, stay: e.stay, nights: stayNights(e.stay), moment: e.moment, explicit: e.explicit });
    }
    for (const e of rentalEvents(scenario, day.date)) {
      entries.push({ kind: 'rental', id: e.rental.id, time: e.time, rental: e.rental, days: rentalDays(e.rental), moment: e.moment, place: e.place, explicit: e.explicit });
    }
    return entries.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  });

  readonly selectedItem = computed(() => {
    const sel = this.selection();
    return sel?.kind === 'item' ? this.scenario()?.items.find((i) => i.id === sel.id) : undefined;
  });

  readonly selectedStay = computed(() => {
    const sel = this.selection();
    return sel?.kind === 'stay' ? this.scenario()?.stays.find((s) => s.id === sel.id) : undefined;
  });

  readonly selectedRental = computed(() => {
    const sel = this.selection();
    return sel?.kind === 'rental' ? (this.scenario()?.rentals ?? []).find((r) => r.id === sel.id) : undefined;
  });

  readonly selectedDestination = computed(() => {
    const sel = this.selection();
    return sel?.kind === 'destination' ? this.scenario()?.destinations.find((d) => d.id === sel.id) : undefined;
  });

  readonly markers = computed<MapMarker[]>(() => {
    const scenario = this.scenario();
    if (!scenario) return [];
    const sel = this.selection();
    const day = this.day();

    if (this.mapMode() === 'full') {
      return scenario.destinations.map((d, i) => ({
        id: `destination:${d.id}`,
        kind: 'stop',
        lat: d.lat,
        lng: d.lng,
        label: d.name,
        order: i + 1,
        active: (sel?.kind === 'destination' && sel.id === d.id) || (!sel && d.id === day?.destinationId),
      }));
    }

    const markers: MapMarker[] = [];
    const destination = scenario.destinations.find((d) => d.id === day?.destinationId);
    if (destination) {
      markers.push({
        id: `destination:${destination.id}`,
        kind: 'stop',
        lat: destination.lat,
        lng: destination.lng,
        label: destination.name,
        order: scenario.destinations.indexOf(destination) + 1,
        active: sel?.kind === 'destination' && sel.id === destination.id,
      });
    }
    const stay = scenario.stays.find((s) => s.id === day?.stayId);
    if (stay?.location) {
      markers.push({ id: `stay:${stay.id}`, kind: 'stay', ...stay.location, label: stay.name, sublabel: t('studio.map.accommodation'), active: sel?.kind === 'stay' && sel.id === stay.id });
    }
    for (const entry of this.agenda()) {
      // Where the car is picked up or dropped off that day.
      if (entry.kind === 'rental' && entry.place) {
        markers.push({
          id: `rental:${entry.rental.id}`,
          kind: 'poi',
          lat: entry.place.lat,
          lng: entry.place.lng,
          label: entry.rental.name,
          icon: 'car',
          sublabel: t(entry.moment === 'pickup' ? 'studio.map.pickupAt' : 'studio.map.dropoffAt', { time: formatTime(entry.time) }),
          active: sel?.kind === 'rental' && sel.id === entry.rental.id,
        });
      }
      if (entry.kind !== 'item') continue;
      // A journey shows where it leaves from too, so the map frames both ends.
      const origin = entry.item.type === 'transport' && !entry.arrival ? entry.item.origin : undefined;
      if (origin) {
        markers.push({
          id: `item:${entry.item.id}`,
          kind: 'poi',
          lat: origin.lat,
          lng: origin.lng,
          label: origin.name,
          icon: itemIcon(entry.item),
          sublabel: entry.item.startTime ? t('studio.map.departureAt', { time: formatTime(entry.item.startTime) }) : t('studio.map.departure'),
          active: sel?.kind === 'item' && sel.id === entry.item.id,
        });
      }
      // Each stop of a journey, so the map shows the whole way.
      if (origin) {
        for (const l of layovers(entry.item)) {
          markers.push({
            id: `item:${entry.item.id}`,
            kind: 'poi',
            lat: l.place.lat,
            lng: l.place.lng,
            label: stopName(l.place),
            icon: itemIcon(entry.item),
            sublabel: t('studio.map.layover', { start: formatTime(l.start), end: formatTime(l.end) }),
            active: sel?.kind === 'item' && sel.id === entry.item.id,
          });
        }
      }
      if (!entry.item.location) continue;
      const loc = entry.item.location;
      if (destination && Math.abs(loc.lat - destination.lat) < 0.002 && Math.abs(loc.lng - destination.lng) < 0.002) continue;
      markers.push({
        id: `item:${entry.item.id}`,
        kind: 'poi',
        lat: loc.lat,
        lng: loc.lng,
        label: entry.item.title,
        sublabel: formatTime(entry.item.startTime) || loc.name,
        icon: itemIcon(entry.item),
        active: sel?.kind === 'item' && sel.id === entry.item.id,
      });
    }
    return markers;
  });

  readonly route = computed<GeoPoint[]>(() => {
    const scenario = this.scenario();
    if (!scenario) return [];
    if (this.mapMode() === 'full') return scenario.destinations;
    // Journeys with an origin are drawn as their own arc (see links), not as part of the day's walk.
    return this.agenda()
      .filter((e) => !(e.kind === 'item' && !e.arrival && this.journeyOf(e.item)))
      .filter((e) => e.kind !== 'layover')
      .map((e) => (e.kind === 'item' ? e.item.location : e.kind === 'stay' ? e.stay.location : e.kind === 'rental' ? e.place : undefined))
      .filter((p): p is NonNullable<typeof p> => !!p);
  });

  /** Origin → arrival of a transport, when both ends are known; through each stop when it has them. */
  private journeyOf(item: ItineraryItem): GeoPoint[] | null {
    if (item.type !== 'transport' || !item.origin) return null;
    const arrival = item.location ?? this.scenario()?.destinations.find((d) => d.id === item.destinationId);
    return arrival ? [item.origin, ...layovers(item).map((l) => l.place), arrival] : null;
  }

  /** One arc per leg of each journey of the day. */
  readonly links = computed<[GeoPoint, GeoPoint][]>(() => {
    if (this.mapMode() === 'full') return [];
    return this.agenda()
      .map((e) => (e.kind === 'item' && !e.arrival ? this.journeyOf(e.item) : null))
      .filter((j): j is GeoPoint[] => !!j)
      .flatMap((points) => points.slice(1).map((to, i): [GeoPoint, GeoPoint] => [points[i], to]));
  });

  /** A selected journey frames its ends (and stops) instead of zooming into one city. */
  readonly fit = computed<GeoPoint[] | null>(() => {
    const item = this.selectedItem();
    return item ? this.journeyOf(item) : null;
  });

  /**
   * What the phone map frames: a selected journey's two ends, else the chosen
   * day's places, else the whole route. Empty only when the trip has no place
   * at all (the map is then replaced by a message, never a world view).
   */
  readonly dayFit = computed<GeoPoint[]>(() => {
    const journey = this.fit();
    if (journey) return journey;
    const day = [...this.markers(), ...this.route()];
    if (day.length) return day;
    return this.scenario()?.destinations ?? [];
  });

  readonly focus = computed<GeoPoint | null>(() => {
    const item = this.selectedItem();
    if (item && this.journeyOf(item)) return null;
    if (item?.location) return item.location;
    const stay = this.selectedStay();
    if (stay?.location) return stay.location;
    const rental = this.selectedRental();
    if (rental?.pickup) return rental.pickup;
    const dest = this.selectedDestination();
    return dest ?? null;
  });

  constructor() {
    // Start on today's day if the trip is under way.
    effect(() => {
      const days = this.days();
      untracked(() => {
        const idx = days.findIndex((d) => d.date === today());
        if (idx >= 0 && this.dayIndex() === 0) this.dayIndex.set(idx);
        if (this.dayIndex() > days.length - 1) this.dayIndex.set(Math.max(0, days.length - 1));
      });
    });
  }

  select(selection: Selection): void {
    this.selection.set(selection);
  }

  /** Day strip: picks a day by its date. */
  goToDate(date: string): void {
    const index = this.days().findIndex((d) => d.date === date);
    if (index >= 0) this.goToDay(index);
  }

  goToDay(index: number): void {
    const max = this.days().length - 1;
    this.dayIndex.set(Math.max(0, Math.min(max, index)));
    this.selection.set(null);
  }

  /** Map pin click: select the element and bring its panel into view. */
  selectFromMap(markerId: string): void {
    const [kind, id] = markerId.split(':') as ['item' | 'stay' | 'rental' | 'destination', ID];
    this.selection.set({ kind, id });
    if (kind === 'destination' && this.mapMode() === 'full') this.mode.set('route');
    if (kind === 'item') this.mode.set('agenda');
  }

  /**
   * "Edit in Route & logistics" from the daily agenda: a journey, stay or rental is
   * edited there; the route tab opens with it selected.
   */
  showInRoute(selection: NonNullable<Selection>): void {
    this.selection.set(selection);
    this.mode.set('route');
    this.mapMode.set('full');
  }

  /** Selecting a destination from the route list jumps to its first day. */
  focusDestination(id: ID): void {
    this.selection.set({ kind: 'destination', id });
    const idx = this.days().findIndex((d) => d.destinationId === id);
    if (idx >= 0) this.dayIndex.set(idx);
  }
}
