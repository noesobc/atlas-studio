import { t } from '../../core/i18n/locale';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { stayNights } from '../../domain/budget';
import { formatTime, today } from '../../domain/dates';
import { GeoPoint, ID, ItineraryItem, Stay } from '../../domain/models';
import { endsOnLaterDay, itemsForDate, stayEvents } from '../../domain/scenario';
import { MapMarker } from '../../map/trip-map.component';
import { AtlasStore } from '../../state/atlas.store';

export type Selection = { kind: 'item' | 'stay' | 'destination'; id: ID } | null;

export type AgendaEntry =
  | { kind: 'item'; id: ID; time: string; item: ItineraryItem; /** Overnight journey shown on its arrival day. */ arrival?: boolean }
  | { kind: 'stay'; id: ID; time: string; stay: Stay; nights: number; moment: 'in' | 'out'; /** Time set by the user (not the usual default). */ explicit: boolean };

/** View state shared by the Trip Studio panels (provided by StudioPage). */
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
    for (const e of stayEvents(scenario, day.date)) {
      entries.push({ kind: 'stay', id: e.stay.id, time: e.time, stay: e.stay, nights: stayNights(e.stay), moment: e.moment, explicit: e.explicit });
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
          sublabel: entry.item.startTime ? t('studio.map.departureAt', { time: formatTime(entry.item.startTime) }) : t('studio.map.departure'),
          active: sel?.kind === 'item' && sel.id === entry.item.id,
        });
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
      .map((e) => (e.kind === 'item' ? e.item.location : e.stay.location))
      .filter((p): p is NonNullable<typeof p> => !!p);
  });

  /** Origin → arrival of a transport, when both ends are known. */
  private journeyOf(item: ItineraryItem): [GeoPoint, GeoPoint] | null {
    if (item.type !== 'transport' || !item.origin) return null;
    const arrival = item.location ?? this.scenario()?.destinations.find((d) => d.id === item.destinationId);
    return arrival ? [item.origin, arrival] : null;
  }

  readonly links = computed<[GeoPoint, GeoPoint][]>(() => {
    if (this.mapMode() === 'full') return [];
    return this.agenda()
      .map((e) => (e.kind === 'item' && !e.arrival ? this.journeyOf(e.item) : null))
      .filter((j): j is [GeoPoint, GeoPoint] => !!j);
  });

  /** A selected journey frames both ends instead of zooming into one city. */
  readonly fit = computed<GeoPoint[] | null>(() => {
    const item = this.selectedItem();
    return item ? this.journeyOf(item) : null;
  });

  readonly focus = computed<GeoPoint | null>(() => {
    const item = this.selectedItem();
    if (item && this.journeyOf(item)) return null;
    if (item?.location) return item.location;
    const stay = this.selectedStay();
    if (stay?.location) return stay.location;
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

  goToDay(index: number): void {
    const max = this.days().length - 1;
    this.dayIndex.set(Math.max(0, Math.min(max, index)));
    this.selection.set(null);
  }

  /** Map pin click: select the element and bring its panel into view. */
  selectFromMap(markerId: string): void {
    const [kind, id] = markerId.split(':') as ['item' | 'stay' | 'destination', ID];
    this.selection.set({ kind, id });
    if (kind === 'destination' && this.mapMode() === 'full') this.mode.set('route');
    if (kind === 'item') this.mode.set('agenda');
  }

  /** Selecting a destination from the route list jumps to its first day. */
  focusDestination(id: ID): void {
    this.selection.set({ kind: 'destination', id });
    const idx = this.days().findIndex((d) => d.destinationId === id);
    if (idx >= 0) this.dayIndex.set(idx);
  }
}
