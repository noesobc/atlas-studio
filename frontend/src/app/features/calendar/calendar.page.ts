import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { CdkDrag, CdkDragDrop, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, signal, untracked, viewChild } from '@angular/core';
import { addDays, addMonths, budgetLines, conflictMessage, diffDays, endsOnLaterDay, formatDate, formatHour, formatTime, hasStops, ID, isBetween, ISODate, itemTimeLabel, itemZoneLabel, ItineraryItem, layovers, leaveStopLabel, legItems, LINE_STATUS_LABELS, minutesToTime, routeLabel, Rental, RentalEvent, rentalEventAsItem, rentalEvents, monthLabel, rangeLabel, sentenceDayLabel, shortDayLabel, startOfMonth, startOfWeek, Stay, stopName, StayEvent, stayEventAsItem, stayEvents, timeToMinutes, today, tripCountries } from '@atlas/domain';
import { ToastService } from '../../core/toast.service';
import { MapMarker, TripMapComponent } from '../../map/trip-map.component';
import { IconComponent } from '../../shared/icon.component';
import { ResizeHandleDirective } from '../../shared/resize-handle.directive';
import { LAYOUT_DEFAULTS, LayoutPrefsService } from '../../core/layout-prefs.service';
import { DayPipe, MoneyPipe, RangePipe, PluralPipe, TimePipe } from '../../shared/pipes';
import { itemIcon } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';
import { PlannerActions } from '../planner/planner-actions.service';
import { initialQueryParams, syncQueryParams } from '../../shared/query-state';
import { DaySegment, layoutDay, offsetToTime, PositionedEvent } from './calendar-layout';
import { Viewport } from '../../core/viewport';
import { DayStripComponent, StripDay } from '../../shared/day-strip.component';
import { SwipeDirective } from '../../shared/swipe.directive';

/** `agenda` is the phone view (one day as a list); phones offer only it and `month`. */
type View = 'day' | 'three' | 'week' | 'month' | 'agenda';

/** One line of the phone agenda: a plan, a check-in/out, or part of a journey over several days. */
export interface AgendaRow {
  item: ItineraryItem;
  /** Time shown: departure, arrival, check-in/out; empty for a day spent travelling. */
  time: string;
  part: DaySegment['part'] | null;
  stay?: StayEvent;
  /** A car rental's pick-up or drop-off (a marker like a check-in). */
  rental?: RentalEvent;
  conflict: boolean;
}

/** A check-in/out or a car's pick-up/drop-off in the time grid. */
interface GridMarker {
  id: string;
  time: string;
  explicit: boolean;
  top: number;
  label: string;
  stay?: Stay;
  rental?: Rental;
}

const HOUR_PX = 52;
/** A press only becomes a drag after the pointer moves this far: a click never moves a plan. */
const DRAG_THRESHOLD = 6;
/** Plans land on quarter hours. */
const SNAP_MINUTES = 15;

/** Where the plan being dragged would land (shown as a ghost with its new time). */
interface DragPreview {
  id: ID;
  date: ISODate;
  /** Minutes after midnight. */
  start: number;
  top: number;
  height: number;
  label: string;
  inTrip: boolean;
}
/** Narrowest readable day column in week view. */
const WEEK_COLUMN_MIN = 120;

@Component({
  selector: 'app-calendar-page',
  imports: [TimePipe, TranslocoPipe, PluralPipe, IconComponent, MoneyPipe, DayPipe, RangePipe, TripMapComponent, CdkDropListGroup, CdkDropList, CdkDrag, CdkScrollable, ResizeHandleDirective, DayStripComponent, SwipeDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./calendar.page.scss', './calendar-mobile.scss', './calendar-drag.scss', './calendar-markers.scss'],
  templateUrl: './calendar.page.html',
})
export class CalendarPage {
  protected readonly store = inject(AtlasStore);
  protected readonly planner = inject(PlannerActions);
  private readonly toast = inject(ToastService);
  protected readonly layout = inject(LayoutPrefsService);
  protected readonly defaults = LAYOUT_DEFAULTS;
  private readonly layoutEl = viewChild<ElementRef<HTMLElement>>('layoutEl');

  protected readonly hourPx = HOUR_PX;
  protected readonly statusLabels = LINE_STATUS_LABELS;
  protected readonly icon = itemIcon;
  protected readonly timeLabel = itemTimeLabel;

  /**
   * The line under a plan in the phone agenda, whose start is already in the
   * time column: when it ends ("Until 14:00") and where. A check-in or a
   * pick-up is a moment: only its place.
   */
  protected agendaDetail(item: ItineraryItem, marker: boolean): string {
    const place = item.location?.name ?? '';
    if (marker || !item.startTime || !item.endTime) return place;
    const end = endsOnLaterDay(item) ? itemTimeLabel(item).split(' → ')[1] : t('calendar.until', { time: formatTime(item.endTime) });
    return [endsOnLaterDay(item) ? '→ ' + end : end, place].filter(Boolean).join(' · ');
  }
  /** "… ends on Sun 11 at 01:05 …" when the first plan ends another day. */
  protected readonly conflictMessage = conflictMessage;
  /** Labels: `calendar.views.<value>`. */
  protected readonly views: { value: View }[] = [{ value: 'day' }, { value: 'three' }, { value: 'week' }, { value: 'month' }];

  /** Weekday headers of the month grid (Monday first), in the active locale. */
  protected readonly weekdays = computed(() => {
    const monday = startOfWeek(this.anchor());
    return Array.from({ length: 7 }, (_, i) => formatDate(addDays(monday, i), { weekday: 'short' }).replace('.', '').toUpperCase());
  });

  protected readonly trip = this.store.currentTrip;
  private readonly query = initialQueryParams();
  /**
   * Every view opens on today if it falls within the trip, else on its first
   * day. A date in the URL (a reload) is kept only inside the trip: an old link,
   * or dates changed since, would otherwise open on days outside it.
   */
  private readonly initialDate = (() => {
    const t = this.trip()!;
    const fromUrl = this.query('date');
    if (fromUrl && /^\d{4}-\d{2}-\d{2}$/.test(fromUrl) && isBetween(fromUrl, t.startDate, t.endDate)) return fromUrl;
    return this.startDate();
  })();

  /** Phones: the agenda and month views, a day strip, no map and no dragging. */
  protected readonly mobile = inject(Viewport).mobile;
  protected readonly view = signal<View>(
    this.mobile()
      ? ((['agenda', 'month'] as View[]).find((v) => v === this.query('view')) ?? 'agenda')
      : ((['day', 'three', 'week', 'month'] as View[]).find((v) => v === this.query('view')) ?? 'week'),
  );
  /** The view on screen: on phones anything but the month is the agenda. */
  protected readonly shownView = computed<View>(() => {
    const view = this.view();
    if (this.mobile()) return view === 'month' ? 'month' : 'agenda';
    return view === 'agenda' ? 'week' : view;
  });
  protected readonly mobileViews: View[] = ['agenda', 'month'];
  protected readonly anchor = signal<ISODate>(this.view() === 'week' ? this.weekAnchor(this.initialDate) : this.initialDate);
  protected readonly selectedDate = signal<ISODate>(this.initialDate);
  protected readonly selectedItemId = signal<ID | null>(null);
  protected readonly mapOpen = signal(true);

  /** The view came from the URL or a click: never override it automatically. */
  private viewChosen = !!this.query('view');

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopDrag());
    syncQueryParams(() => ({ view: this.shownView(), date: this.selectedDate() }));
    afterNextRender(() => this.fitWeekToSpace());
    // Crossing the phone width (a rotation, a resized window) swaps to the views it offers.
    effect(() => {
      const mobile = this.mobile();
      untracked(() => {
        const view = this.view();
        if (mobile && view !== 'month' && view !== 'agenda') this.view.set('agenda');
        if (!mobile && view === 'agenda') this.setView('week');
      });
    });
    // New trip dates that leave the chosen day outside the trip start over from today or the first day.
    let range = '';
    effect(() => {
      const { startDate, endDate } = this.trip()!;
      untracked(() => {
        const changed = !!range && range !== `${startDate}/${endDate}`;
        range = `${startDate}/${endDate}`;
        if (changed && !isBetween(this.selectedDate(), startDate, endDate)) this.goToday();
      });
    });
  }

  protected readonly countries = computed(() => tripCountries(this.trip()!));
  /** Empty state: nothing with a date to place on the calendar yet. */
  protected readonly hasDatedPlans = computed(() => (this.store.activeScenario()?.items ?? []).some((i) => !!i.date));

  /** With the map open, a week that would need horizontal scrolling starts as three days instead. */
  private fitWeekToSpace(): void {
    if (this.viewChosen || this.view() !== 'week' || !this.mapOpen()) return;
    const calendar = this.layoutEl()?.nativeElement.querySelector<HTMLElement>('.week-calendar');
    if (!calendar || calendar.clientWidth >= 56 + 7 * WEEK_COLUMN_MIN) return;
    this.view.set('three');
    this.anchor.set(this.selectedDate());
  }

  protected toggleMap(): void {
    this.mapOpen.set(!this.mapOpen());
    if (this.mapOpen()) requestAnimationFrame(() => this.fitWeekToSpace());
  }

  /** Full text of an event for its tooltip and accessible name (short blocks truncate). */
  protected eventTooltip(ev: PositionedEvent): string {
    const item = ev.item;
    const parts = [item.title, this.timeLabel(item)];
    const zones = itemZoneLabel(item);
    if (zones) parts.push(zones);
    if (item.origin && item.location) parts.push(`${item.origin.name} → ${item.location.name}`);
    else if (item.location) parts.push(item.location.name);
    if (ev.part) parts.push(t('calendar.spansDays'));
    // A leg or a stop: the whole way of its journey, with its stops.
    if (ev.source) parts.push(routeLabel(ev.source));
    return parts.join(' · ');
  }

  /** "Madrid → Frankfurt → Tokyo · 2h layover in Frankfurt" (month view and phone agenda). */
  protected readonly routeLabel = routeLabel;

  protected readonly todayInTrip = computed(() => {
    const t = this.trip()!;
    return isBetween(today(), t.startDate, t.endDate);
  });

  protected readonly visibleDates = computed<ISODate[]>(() => {
    const count = { day: 1, three: 3, week: 7, month: 0, agenda: 1 }[this.view()];
    return Array.from({ length: count }, (_, i) => addDays(this.anchor(), i));
  });

  protected readonly navLabel = computed(() => {
    const dates = this.visibleDates();
    if (this.view() === 'month') return monthLabel(this.anchor());
    if (dates.length === 1) return formatDate(dates[0], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    return rangeLabel(dates[0], dates.at(-1)!);
  });

  /** Hours shown in the time grid: at least 07–22, widened to fit every plan. */
  protected readonly hourRange = computed(() => {
    const scenario = this.store.activeScenario();
    const items = [...(scenario?.items ?? []), ...(scenario ? stayEvents(scenario).map(stayEventAsItem) : []), ...(scenario ? rentalEvents(scenario).map(rentalEventAsItem) : [])].filter((i) => i.startTime);
    let min = 7;
    let max = 22;
    for (const i of items) {
      min = Math.min(min, Math.floor(timeToMinutes(i.startTime!) / 60));
      // Overnight journeys run off the bottom of the grid rather than stretching it to midnight.
      const lastMinute = endsOnLaterDay(i) ? timeToMinutes(i.startTime!) + 60 : timeToMinutes(i.endTime ?? i.startTime!);
      max = Math.max(max, Math.ceil(lastMinute / 60));
    }
    return { min, max: Math.min(24, max) };
  });

  protected readonly hours = computed(() => {
    const { min, max } = this.hourRange();
    return Array.from({ length: max - min }, (_, i) => formatHour(min + i));
  });

  private readonly conflictIds = computed(() => new Set(this.store.conflicts().flatMap((c) => [c.first.id, c.second.id])));

  private readonly lineStatus = computed(() => {
    const trip = this.trip()!;
    const scenario = this.store.activeScenario()!;
    return new Map(budgetLines(trip, scenario, this.store.rates()).map((l) => [l.targetId, l.status]));
  });

  /**
   * What the time grid draws for each plan: itself, or for a journey with stops
   * one block per leg plus each stop spent at the airport (faint, but busy).
   * Their ids are the journey's with a suffix; `source` leads back to it.
   */
  private readonly gridItems = computed(() => {
    const pieces = new Map<ID, { source: ItineraryItem; layover?: boolean }>();
    const items = (this.store.activeScenario()?.items ?? []).flatMap((item): ItineraryItem[] => {
      if (!hasStops(item)) return [item];
      const legs = legItems(item).map((leg, k) => ({ ...leg, id: `${item.id}~leg${k}`, origin: item.segments[k].from, location: item.segments[k].to }));
      const stops = layovers(item)
        .filter((l) => !l.free)
        .map((l): ItineraryItem => ({
          ...item,
          id: `${item.id}~stop${l.index}`,
          title: t('studio.agenda.layover.title', { place: stopName(l.place) }),
          date: l.startDate,
          startTime: l.start,
          endDate: l.endDate > l.startDate ? l.endDate : undefined,
          endTime: l.end,
          startZone: l.zone,
          endZone: l.zone,
          origin: undefined,
          location: l.place,
        }));
      for (const leg of legs) pieces.set(leg.id, { source: item });
      for (const stop of stops) pieces.set(stop.id, { source: item, layover: true });
      return [...legs, ...stops];
    });
    return { items, pieces };
  });

  /** A free stop ("I leave the airport") on a day: a faint band behind the plans, taking no lane. */
  private bands(date: ISODate, min: number, max: number) {
    return (this.store.activeScenario()?.items ?? []).filter(hasStops).flatMap((item) =>
      layovers(item)
        .filter((l) => l.free && l.startDate <= date && l.endDate >= date)
        .map((l) => {
          const start = l.startDate === date ? timeToMinutes(l.start) : min * 60;
          const end = l.endDate === date ? timeToMinutes(l.end) : max * 60;
          return {
            id: `${item.id}~stop${l.index}`,
            top: ((start - min * 60) / 60) * HOUR_PX,
            height: Math.max(0, ((end - start) / 60) * HOUR_PX),
            label: `${t('studio.agenda.layover.title', { place: stopName(l.place) })} · ${leaveStopLabel(item)}`,
          };
        }),
    );
  }

  protected readonly columns = computed(() => {
    const { items: gridItems, pieces } = this.gridItems();
    const scenario = this.store.activeScenario()!;
    const trip = this.trip()!;
    const { min, max } = this.hourRange();
    const days = this.store.days();
    const conflictIds = this.conflictIds();
    return this.visibleDates().map((date) => {
      // Items that start here, plus overnight journeys still under way or arriving here.
      const items = gridItems.filter((i) => i.date === date || (endsOnLaterDay(i) && i.date! < date && i.endDate! >= date));
      const segments = new Map<ID, DaySegment>();
      for (const i of items) {
        if (!endsOnLaterDay(i) || !i.startTime) continue;
        if (i.date === date) segments.set(i.id, { start: timeToMinutes(i.startTime), end: max * 60, part: 'departure' });
        else if (i.endDate === date) segments.set(i.id, { start: min * 60, end: timeToMinutes(i.endTime ?? '00:00'), part: 'arrival' });
        else segments.set(i.id, { start: min * 60, end: max * 60, part: 'through' });
      }
      const day = days.find((d) => d.date === date);
      return {
        date,
        label: formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').toUpperCase(),
        inTrip: isBetween(date, trip.startDate, trip.endDate),
        dayNumber: diffDays(trip.startDate, date) + 1,
        destination: day?.destinationName,
        events: layoutDay(items, min, HOUR_PX, conflictIds, segments).map((ev) => {
          const piece = pieces.get(ev.item.id);
          return piece ? { ...ev, ...piece, conflict: !piece.layover && conflictIds.has(piece.source.id) } : ev;
        }),
        bands: this.bands(date, min, max),
        // Check-in and check-out, and a car's pick-up and drop-off: a marker at their time, over the plans, never a block of the grid.
        markers: [
          ...stayEvents(scenario, date).map((event): GridMarker => ({
            id: event.id,
            time: event.time,
            explicit: event.explicit,
            top: ((timeToMinutes(event.time) - min * 60) / 60) * HOUR_PX,
            label: stayEventAsItem(event).title,
            stay: event.stay,
          })),
          ...rentalEvents(scenario, date).map((event): GridMarker => ({
            id: event.id,
            time: event.time,
            explicit: event.explicit,
            top: ((timeToMinutes(event.time) - min * 60) / 60) * HOUR_PX,
            label: rentalEventAsItem(event).title,
            rental: event.rental,
          })),
        ],
        untimed: items.filter((i) => !i.startTime && i.date === date),
      };
    });
  });

  protected readonly gridTemplate = computed(() => {
    const min = this.view() === 'day' ? 320 : this.view() === 'three' ? 170 : WEEK_COLUMN_MIN;
    const trip = this.trip();
    // A day outside the trip gets half the width of a trip day: it only gives context.
    const column = (date: ISODate) =>
      !trip || isBetween(date, trip.startDate, trip.endDate) ? `minmax(${min}px, 1fr)` : `minmax(${Math.round(min / 2)}px, 0.5fr)`;
    return `56px ${this.visibleDates().map(column).join(' ')}`;
  });


  protected readonly visibleConflicts = computed(() => {
    const dates = new Set(this.view() === 'month' ? [] : this.visibleDates());
    return this.store.conflicts().filter((c) => dates.has(c.date));
  });

  protected readonly monthCells = computed(() => {
    const trip = this.trip()!;
    const scenario = this.store.activeScenario()!;
    const first = startOfMonth(this.anchor());
    const month = first.slice(0, 7);
    const start = startOfWeek(first);
    const lastOfMonth = addDays(addMonths(first, 1), -1);
    const weeks = Math.ceil((diffDays(start, lastOfMonth) + 1) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => {
      const date = addDays(start, i);
      // Journeys over several days also appear on the days they are under way and on their arrival day.
      const items = scenario.items
        .filter((it) => it.date === date || (endsOnLaterDay(it) && it.date! < date && it.endDate! >= date))
        // By the time shown that day: departure, arrival, or none for a day spent travelling (first).
        .sort((a, b) => {
          const at = (it: ItineraryItem) => (it.date === date ? it.startTime : it.endDate === date ? it.endTime : '') ?? '';
          return at(a).localeCompare(at(b));
        });
      return {
        date,
        day: Number(date.slice(8)),
        outside: date.slice(0, 7) !== month,
        inTrip: isBetween(date, trip.startDate, trip.endDate),
        isToday: date === today(),
        items: items.slice(0, 3),
        more: Math.max(0, items.length - 3),
      };
    });
  });

  // ----------------------------------------------------------------- phones

  /** The trip's days, with a dot on those that have plans. */
  protected readonly stripDays = computed<StripDay[]>(() => {
    const scenario = this.store.activeScenario()!;
    return this.store.days().map((d) => ({
      date: d.date,
      n: d.index + 1,
      place: d.destinationName ?? undefined,
      plans: scenario.items.filter((i) => i.date === d.date || (endsOnLaterDay(i) && i.date! < d.date && i.endDate! >= d.date)).length,
    }));
  });

  /**
   * The chosen day as a list: its plans and check-ins/outs by time, and a
   * journey over several days on each of them (leaves, on the way, arrives),
   * the days spent travelling first.
   */
  protected readonly agendaRows = computed<AgendaRow[]>(() => {
    const scenario = this.store.activeScenario()!;
    const date = this.selectedDate();
    const conflicts = this.conflictIds();
    const rows: AgendaRow[] = [];
    for (const item of scenario.items) {
      const spans = endsOnLaterDay(item);
      if (item.date === date) rows.push({ item, time: item.startTime ?? '', part: spans ? 'departure' : null, conflict: conflicts.has(item.id) });
      else if (spans && item.date! < date && item.endDate! > date) rows.push({ item, time: '', part: 'through', conflict: false });
      else if (spans && item.date! < date && item.endDate === date) rows.push({ item, time: item.endTime ?? '', part: 'arrival', conflict: false });
    }
    for (const e of stayEvents(scenario, date)) {
      const item = stayEventAsItem(e);
      rows.push({ item, time: e.time, part: null, stay: e, conflict: conflicts.has(item.id) });
    }
    for (const e of rentalEvents(scenario, date)) rows.push({ item: rentalEventAsItem(e), time: e.time, part: null, rental: e, conflict: false });
    const key = (r: AgendaRow) => (r.part === 'through' ? '' : r.time || '99');
    return rows.sort((a, b) => key(a).localeCompare(key(b)));
  });

  protected readonly dayConflicts = computed(() => this.store.conflicts().filter((c) => c.date === this.selectedDate()));

  protected setMobileView(view: View): void {
    this.swipeFrom.set('none');
    this.viewChosen = true;
    this.view.set(view);
    if (view === 'month') this.anchor.set(this.selectedDate());
  }

  /** Which side the new day or month slides in from after a swipe (phones). */
  protected readonly swipeFrom = signal<'right' | 'left' | 'none'>('none');

  /**
   * Phones: a swipe to the left shows the next day of the trip (agenda) or the
   * next month; to the right, the previous one. The agenda stops at the trip's
   * first and last days.
   */
  protected swipe(step: 1 | -1): void {
    if (this.shownView() === 'month') {
      this.swipeFrom.set(step > 0 ? 'right' : 'left');
      this.shift(step);
      return;
    }
    const days = this.stripDays();
    const index = days.findIndex((d) => d.date === this.selectedDate());
    const next = index < 0 ? (step > 0 ? 0 : days.length - 1) : index + step;
    if (!days[next]) return;
    this.swipeFrom.set(step > 0 ? 'right' : 'left');
    this.selectedDate.set(days[next].date);
  }

  /** Month (phones): a day opens its agenda. */
  protected openAgenda(date: ISODate): void {
    this.swipeFrom.set('none');
    this.selectedDate.set(date);
    this.view.set('agenda');
  }

  /** Phones: a plan opens for editing; a check-in/out opens its stay, a pick-up/drop-off its rental. */
  protected openRow(row: AgendaRow): void {
    if (row.stay) void this.planner.editStay({ stay: row.stay.stay });
    else if (row.rental) this.planner.editRental({ rental: row.rental.rental });
    else void this.planner.editItem({ item: row.item });
  }

  /** The month in rows of seven days (phones). */
  protected readonly monthWeeks = computed(() => {
    const cells = this.monthCells();
    return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  });

  protected readonly selectedItem = computed(() => {
    const id = this.selectedItemId();
    return id ? this.store.activeScenario()?.items.find((i) => i.id === id) : undefined;
  });

  protected readonly selectedStatus = computed(() => {
    const id = this.selectedItemId();
    return id ? this.lineStatus().get(id) : undefined;
  });

  /** Destinations of the days on screen (the whole route if none is in view). */
  private readonly visibleDestinations = computed(() => {
    const scenario = this.store.activeScenario()!;
    const month = this.anchor().slice(0, 7);
    const inView = (date: ISODate) => (this.view() === 'month' ? date.startsWith(month) : this.visibleDates().includes(date));
    const ids = new Set(
      this.store
        .days()
        .filter((d) => inView(d.date))
        .map((d) => d.destinationId),
    );
    // Journeys arriving on a visible day bring their destination too.
    for (const i of scenario.items) if (i.type === 'transport' && i.destinationId && i.date && inView(i.endDate ?? i.date)) ids.add(i.destinationId);
    const visible = scenario.destinations.filter((d) => ids.has(d.id));
    return visible.length ? visible : scenario.destinations;
  });

  protected readonly mapMarkers = computed<MapMarker[]>(() => {
    const scenario = this.store.activeScenario()!;
    const date = this.selectedDate();
    const day = this.store.days().find((d) => d.date === date);
    const visible = new Set(this.visibleDestinations());
    const markers: MapMarker[] = scenario.destinations.filter((d) => visible.has(d)).map((d) => ({
      id: `destination:${d.id}`,
      kind: 'stop',
      lat: d.lat,
      lng: d.lng,
      label: d.name,
      order: scenario.destinations.indexOf(d) + 1,
      active: d.id === day?.destinationId,
      muted: !!day?.destinationId && d.id !== day.destinationId,
    }));
    for (const item of scenario.items.filter((i) => i.date === date && i.location)) {
      markers.push({
        id: `item:${item.id}`,
        kind: 'poi',
        lat: item.location!.lat,
        lng: item.location!.lng,
        label: item.title,
        sublabel: formatTime(item.startTime),
        icon: itemIcon(item),
        active: item.id === this.selectedItemId(),
      });
    }
    return markers;
  });

  protected readonly mapRoute = computed(() => this.visibleDestinations());
  /**
   * Frame the chosen day's places: its destination and the plans with a place
   * that day. A day without any frames the destinations on screen instead.
   */
  protected readonly mapFit = computed(() => {
    const markers = this.mapMarkers();
    const day = markers.filter((m) => m.active || m.kind !== 'stop');
    return (day.length ? day : markers).map((m) => ({ lat: m.lat, lng: m.lng }));
  });
  protected readonly mapFocus = computed(() => this.selectedItem()?.location ?? null);

  protected readonly selectedDayNumber = computed(() => diffDays(this.trip()!.startDate, this.selectedDate()) + 1);

  /** Dragging the splitter left widens the map; the calendar keeps at least 420 px. */
  protected resizeMap(dx: number): void {
    const total = this.layoutEl()?.nativeElement.getBoundingClientRect().width ?? 0;
    const next = this.layout.calendarMap() - dx;
    this.layout.calendarMap.set(Math.round(Math.max(260, Math.min(next, total - 420))));
  }

  // ----------------------------------------------------------------- navigation

  protected setView(view: View): void {
    this.viewChosen = true;
    this.view.set(view);
    if (view === 'month') this.anchor.set(this.selectedDate());
    else if (view === 'week') this.anchor.set(this.weekAnchor(this.selectedDate()));
    else this.anchor.set(this.selectedDate());
  }

  /** Weeks are aligned to the trip start so the whole trip fits in view (as in the prototype). */
  private weekAnchor(date: ISODate): ISODate {
    const start = this.trip()!.startDate;
    const offset = diffDays(start, date);
    return addDays(start, Math.floor(offset / 7) * 7);
  }

  protected shift(direction: 1 | -1): void {
    const v = this.view();
    if (v === 'month') this.anchor.set(addMonths(this.anchor(), direction));
    else this.anchor.set(addDays(this.anchor(), direction * { day: 1, three: 3, week: 7, agenda: 1 }[v]));
    if (v !== 'month') this.selectedDate.set(this.anchor());
  }

  /** Today if it falls within the trip, else the trip's first day. */
  private startDate(): ISODate {
    const t = this.trip()!;
    return isBetween(today(), t.startDate, t.endDate) ? today() : t.startDate;
  }

  protected goToday(): void {
    const target = this.startDate();
    this.selectedDate.set(target);
    this.anchor.set(this.view() === 'week' ? this.weekAnchor(target) : target);
  }

  protected openDay(date: ISODate): void {
    this.selectedDate.set(date);
    this.view.set('day');
    this.anchor.set(date);
  }

  // ----------------------------------------------------------------- selection & editing

  protected selectItem(item: ItineraryItem, event?: Event): void {
    event?.stopPropagation();
    this.selectedItemId.set(item.id === this.selectedItemId() ? null : item.id);
    if (item.date) this.selectedDate.set(item.date);
  }

  /** Stay check-in/out blocks, keyed by their synthetic item id. */

  /** Click: plans get selected (inspector + map), check-in/out open their stay. */
  protected openEvent(item: ItineraryItem, event: Event): void {
    if (this.suppressClick) return;
    this.selectItem(item, event);
  }

  /** A check-in or check-out marker opens its stay; a pick-up or drop-off, its rental. */
  protected openMarker(marker: GridMarker, event: Event): void {
    event.stopPropagation();
    if (marker.stay) this.planner.editStay({ stay: marker.stay });
    else if (marker.rental) this.planner.editRental({ rental: marker.rental });
  }

  protected edit(item: ItineraryItem, event?: Event): void {
    event?.stopPropagation();
    void this.planner.editItem({ item });
  }

  protected addActivity(date?: ISODate, startTime?: string): void {
    const trip = this.trip()!;
    const d = date ?? this.selectedDate();
    const day = this.store.days().find((x) => x.date === d);
    void this.planner
      .editItem({ date: isBetween(d, trip.startDate, trip.endDate) ? d : trip.startDate, startTime, type: 'activity', destinationId: day?.destinationId })
      .then((id) => id && this.selectedItemId.set(id));
  }

  protected createAt(date: ISODate, event: MouseEvent): void {
    if (event.target !== event.currentTarget) return;
    this.addActivity(date, offsetToTime(event.offsetY, this.hourRange().min, HOUR_PX));
  }

  protected onMapMarker(id: string): void {
    const [kind, ref] = id.split(':');
    if (kind === 'item') this.selectedItemId.set(ref);
  }

  // ----------------------------------------------------------------- drag & drop

  /** Day, 3 days and week: where the plan being dragged would land. */
  protected readonly dragPreview = signal<DragPreview | null>(null);
  private drag: {
    /** The block pressed: a plan, or a leg or stop of a journey. */
    item: ItineraryItem;
    /** What moves: the plan, or the whole journey. */
    source: ItineraryItem;
    fromDate: ISODate;
    x: number;
    y: number;
    scroller: HTMLElement;
    scrollTop: number;
    start: number;
    duration: number;
    height: number;
    started: boolean;
  } | null = null;
  /** The click that ends a drag must not also open the plan. */
  private suppressClick = false;

  /**
   * Starts following a press on a plan of the time grid (mouse or pen; touch
   * scrolls). Nothing moves until the pointer travels DRAG_THRESHOLD pixels.
   * The plan keeps its duration, lands on quarter hours and can change day
   * across the columns; Escape cancels. The keyboard is unaffected: Enter
   * still opens the plan.
   */
  protected startDrag(ev: PositionedEvent, date: ISODate, event: PointerEvent): void {
    if (event.button !== 0 || event.pointerType === 'touch' || ev.part || !ev.item.startTime) return;
    const scroller = this.layoutEl()?.nativeElement.querySelector<HTMLElement>('.week-calendar');
    if (!scroller) return;
    const start = timeToMinutes(ev.item.startTime);
    const end = ev.item.endTime ? timeToMinutes(ev.item.endTime) : start + 60;
    this.drag = { item: ev.item, source: ev.source ?? ev.item, fromDate: date, x: event.clientX, y: event.clientY, scroller, scrollTop: scroller.scrollTop, start, duration: Math.max(0, end - start), height: ev.height, started: false };
    window.addEventListener('pointermove', this.onDragMove);
    window.addEventListener('pointerup', this.onDragEnd);
    window.addEventListener('pointercancel', this.onDragCancel);
    window.addEventListener('keydown', this.onDragKey);
  }

  private readonly onDragMove = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag) return;
    if (!drag.started && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD) return;
    drag.started = true;
    event.preventDefault();
    // Near the top or bottom edge, the grid scrolls so later or earlier hours can be reached.
    const box = drag.scroller.getBoundingClientRect();
    if (event.clientY < box.top + 40) drag.scroller.scrollTop -= 12;
    else if (event.clientY > box.bottom - 40) drag.scroller.scrollTop += 12;
    // The vertical move, plus any scrolling since the press, is the time shift.
    const dy = event.clientY - drag.y + (drag.scroller.scrollTop - drag.scrollTop);
    const { min, max } = this.hourRange();
    const raw = drag.start + (dy / HOUR_PX) * 60;
    const latest = Math.max(min * 60, Math.min(max * 60, 24 * 60) - drag.duration);
    const start = Math.min(latest, Math.max(min * 60, Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES));
    // The column under the pointer is the day; outside the columns it stays on the last one.
    const column = [...drag.scroller.querySelectorAll<HTMLElement>('.day-column[data-date]')].find((c) => {
      const r = c.getBoundingClientRect();
      return event.clientX >= r.left && event.clientX < r.right;
    });
    const date = (column?.dataset['date'] as ISODate | undefined) ?? this.dragPreview()?.date ?? drag.fromDate;
    const trip = this.trip()!;
    const times = `${formatTime(minutesToTime(start))} – ${formatTime(minutesToTime(start + drag.duration))}`;
    this.dragPreview.set({
      id: drag.source.id,
      date,
      start,
      top: ((start - min * 60) / 60) * HOUR_PX,
      height: drag.height,
      label: date === drag.fromDate ? times : `${shortDayLabel(date)} · ${times}`,
      inTrip: isBetween(date, trip.startDate, trip.endDate),
    });
  };

  private readonly onDragEnd = (): void => {
    const drag = this.drag;
    const drop = this.dragPreview();
    this.stopDrag();
    if (!drag?.started || !drop) return;
    this.suppressClick = true;
    setTimeout(() => (this.suppressClick = false));
    const time = minutesToTime(drop.start);
    if (drop.date === drag.fromDate && time === drag.item.startTime) return;
    if (!this.canDropOn(drop.date)) return;
    // A leg or a stop moves its whole journey by the same time, from its first departure.
    const target = drag.source === drag.item ? { date: drop.date, time } : this.shiftedStart(drag.source, diffDays(drag.fromDate, drop.date) * 24 * 60 + drop.start - drag.start);
    this.store.moveItem(drag.source.id, target.date, target.time);
    this.selectedItemId.set(drag.source.id);
    this.selectedDate.set(drop.date);
  };

  /** A plan's start moved by some minutes (wall clock), as a day and a time. */
  private shiftedStart(item: ItineraryItem, minutes: number): { date: ISODate; time: string } {
    const total = timeToMinutes(item.startTime!) + minutes;
    const days = Math.floor(total / (24 * 60));
    return { date: addDays(item.date!, days), time: minutesToTime(total - days * 24 * 60) };
  }

  private readonly onDragCancel = (): void => this.stopDrag();

  private readonly onDragKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !this.drag) return;
    event.preventDefault();
    if (this.drag.started) {
      this.suppressClick = true;
      setTimeout(() => (this.suppressClick = false));
    }
    this.stopDrag();
  };

  private stopDrag(): void {
    this.drag = null;
    this.dragPreview.set(null);
    window.removeEventListener('pointermove', this.onDragMove);
    window.removeEventListener('pointerup', this.onDragEnd);
    window.removeEventListener('pointercancel', this.onDragCancel);
    window.removeEventListener('keydown', this.onDragKey);
  }

  protected onDropMonth(event: CdkDragDrop<ISODate, ISODate, ID>): void {
    const date = event.container.data;
    if (!this.canDropOn(date) || date === event.previousContainer.data) return;
    this.store.moveItem(event.item.data, date);
    this.toast.show(t('calendar.toast.moved', { date: sentenceDayLabel(date) }));
  }

  private canDropOn(date: ISODate): boolean {
    const trip = this.trip()!;
    if (isBetween(date, trip.startDate, trip.endDate)) return true;
    this.toast.show(t('calendar.toast.outsideTrip'), 'warning');
    return false;
  }

  /** Side-by-side lanes when columns are wide; cascading offsets in week view. */
  protected eventLeft(ev: PositionedEvent): string {
    if (ev.lanes === 1) return '4px';
    return this.view() === 'week' ? `calc(4px + ${ev.lane * 18}%)` : `calc(${(ev.lane / ev.lanes) * 100}% + 4px)`;
  }

  protected eventWidth(ev: PositionedEvent): string {
    if (ev.lanes === 1) return 'calc(100% - 8px)';
    return this.view() === 'week' ? `calc(${100 - (ev.lanes - 1) * 18}% - 8px)` : `calc(${(100 * ev.span) / ev.lanes}% - 8px)`;
  }

  protected eventClass(item: ItineraryItem): string {
    return `ev-${item.type}`;
  }
}
