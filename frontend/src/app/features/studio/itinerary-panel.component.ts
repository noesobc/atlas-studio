import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { StayOverlapNoticeComponent } from '../../shared/stay-overlap-notice.component';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Injector, signal } from '@angular/core';
import { CATEGORY_LABELS, ITEM_TYPE_LABELS, arrivalDayIssue, formatMinutes, budgetLines, compactRange, Destination, formatDate, ID, ItemType, ItineraryItem, itemTimeLabel, itemZoneLabel, Layover, layoverSummary, leaveStopLabel, stopKind, LINE_STATUS_LABELS, LineStatus, Place, plural, Rental, rentalQuantityLabel, rentalTotal, dropoffPlace, DEFAULT_PICKUP, DEFAULT_DROPOFF, shortDayLabel, Stay, stopName, stayRooms, stayTotal, DEFAULT_CHECK_IN, DEFAULT_CHECK_OUT, formatTime, totalNights } from '@atlas/domain';
import { ClickOutsideDirective } from '../../shared/click-outside.directive';
import { MenuDirective } from '../../shared/menu.directive';
import { IconComponent } from '../../shared/icon.component';
import { DayPipe, MoneyPipe, PluralPipe, TimePipe } from '../../shared/pipes';
import { itemIcon } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';
import { AlternativeActions } from '../alternatives/alternative-actions.service';
import { describeGroup } from '../alternatives/alternatives.logic';
import { PlannerActions } from '../planner/planner-actions.service';
import { AgendaEntry, Selection, StudioState } from './studio-state';
import { RouteStop } from './route-logistics';
import { Viewport } from '../../core/viewport';
import { DayStripComponent } from '../../shared/day-strip.component';
import { IconName } from '../../shared/icon.component';
import { visitForDate, visitRanges } from '../../shared/destination-visits';
import { ToastService } from '../../core/toast.service';

/** Distance in km between two points (haversine). */
function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

@Component({
  selector: 'app-itinerary-panel',
  imports: [NgTemplateOutlet, TimePipe, TranslocoPipe, PluralPipe, IconComponent, MoneyPipe, DayPipe, CdkDropList, CdkDrag, CdkDragHandle, ClickOutsideDirective, MenuDirective, DayStripComponent, StayOverlapNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './itinerary-panel.component.scss',
  templateUrl: './itinerary-panel.component.html',
})
export class ItineraryPanelComponent {
  /** A stay's price: per night × nights × rooms, or the total. */
  protected readonly stayTotal = stayTotal;
  /** Rooms the price counts (1 for a total). */
  protected readonly stayRooms = stayRooms;
  /** A rental's price: per day × days, or the total. */
  protected readonly rentalTotal = rentalTotal;
  protected readonly store = inject(AtlasStore);
  protected readonly state = inject(StudioState);
  protected readonly planner = inject(PlannerActions);
  protected readonly alternatives = inject(AlternativeActions);
  protected readonly statusLabels = LINE_STATUS_LABELS;
  protected readonly typeLabels = ITEM_TYPE_LABELS;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly menuFor = signal<ID | null>(null);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** The daily agenda adds these; journeys are added in Route & logistics. */
  private readonly agendaTypes: ItemType[] = ['activity', 'food', 'other'];
  /** Phones: day strip, tap to edit, a floating add button, no dragging. */
  protected readonly mobile = inject(Viewport).mobile;
  private readonly toast = inject(ToastService);

  // ---------- Dragging stays and journeys in Route & logistics (desktop) ----------
  /** The legs a journey can be dropped on (each stop's way in). */
  protected readonly legLists = computed(() => this.state.logistics().stops.map((s) => 'leg-' + s.destination.id));
  /** The stops a stay can be dropped on. */
  protected readonly stopLists = computed(() => this.state.logistics().stops.map((s) => 'stop-' + s.destination.id));
  /** Local journeys and the way home can be dragged out to a leg, but nothing is dropped there. */
  protected readonly noEntry = () => false;
  /** Escape pressed during a drag: the drop that ends it changes nothing. */
  private dragCancelled = false;

  /** While dragging, Escape cancels: the item goes back where it was. */
  protected dragStarted(): void {
    this.dragCancelled = false;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.dragCancelled = true;
      // End the drag where it is; the drop handlers see the cancel and do nothing.
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    };
    document.addEventListener('keydown', onKey, true);
    const stop = () => document.removeEventListener('keydown', onKey, true);
    document.addEventListener('mouseup', stop, { once: true, capture: true });
    document.addEventListener('touchend', stop, { once: true, capture: true });
  }

  /** A journey dropped on another leg arrives there, set by hand (like "Arrives in … · Change"). */
  protected dropJourney(event: CdkDragDrop<ID>): void {
    if (this.takeCancel() || event.previousContainer === event.container) return;
    this.store.pinJourneyToLeg(event.item.data as ID, event.container.data);
  }

  /** A stay dropped on another stop belongs to it; a discreet warning when its dates are outside that visit. */
  protected dropStay(event: CdkDragDrop<ID>): void {
    if (this.takeCancel() || event.previousContainer === event.container) return;
    const stayId = event.item.data as ID;
    const target = this.state.logistics().stops.find((s) => s.destination.id === event.container.data);
    const stay = this.scenario()?.stays.find((x) => x.id === stayId);
    if (!target || !stay) return;
    // The visit's dates before the stay joins it (its own stays, else its plans).
    const outside = !!target.start && !!target.end && (stay.checkIn < target.start || stay.checkOut > target.end);
    this.store.moveStayTo(stayId, target.destination.id);
    if (outside) this.toast.show(t('shared.store.stayOutsideVisit', { name: stay.name, place: target.destination.name, dates: compactRange(stay.checkIn, stay.checkOut) }), 'warning', 6000);
  }

  private takeCancel(): boolean {
    const cancelled = this.dragCancelled;
    this.dragCancelled = false;
    return cancelled;
  }
  /** The same order on every screen: the route first, then the daily agenda. */
  protected readonly modes: { mode: 'route' | 'agenda'; icon: IconName; label: string }[] = [
    { mode: 'route', icon: 'route', label: 'studio.route.title' },
    { mode: 'agenda', icon: 'calendar', label: 'studio.agenda.title' },
  ];

  protected readonly trip = this.store.currentTrip;
  protected readonly scenario = this.store.activeScenario;

  /** Elements with 2+ options get a small tag in the agenda (pending ones stand out). */
  protected readonly optionTags = computed(() => {
    const trip = this.trip();
    const scenario = this.scenario();
    const tags: Record<ID, { count: number; pending: boolean }> = {};
    if (!trip || !scenario) return tags;
    for (const g of scenario.alternativeGroups) {
      const v = describeGroup(trip, scenario, g, this.store.rates());
      if (v.options.length > 1) tags[g.targetId] = { count: v.options.length, pending: v.status === 'pending' };
    }
    return tags;
  });

  protected readonly lineStatus = computed(() => {
    const trip = this.trip();
    const scenario = this.scenario();
    if (!trip || !scenario) return {} as Record<ID, LineStatus>;
    return Object.fromEntries(budgetLines(trip, scenario, this.store.rates()).map((l) => [l.targetId, l.status])) as Record<ID, LineStatus>;
  });

  protected readonly nights = computed(() => (this.scenario() ? totalNights(this.scenario()!) : 0));

  protected icon = itemIcon;
  protected timeLabel = itemTimeLabel;
  /** Only an arrival before the departure, or a journey over 72 hours: a later day with a layover is fine. */
  protected arrivalIssue = arrivalDayIssue;
  protected duration = formatMinutes;
  protected stayTitle = (place: string) => t('studio.agenda.stayIn', { place });
  protected rentalTitle = (place: string) => t('studio.route.rentalIn', { place });
  protected zoneLabel = itemZoneLabel;

  /** "12h layover in Zurich Airport · you leave the airport" under a journey with stops. */
  protected layoverSummary = layoverSummary;
  protected stopName = stopName;

  /** Journeys, their stops, stays and rentals: context in the agenda, edited in Route & logistics. */
  protected isContext(entry: AgendaEntry): boolean {
    return entry.kind !== 'item' || entry.item.type === 'transport';
  }

  /** "08:00–20:00 · 12h · you leave the airport" (a stop that ends another day says so). */
  protected layoverLine(l: Layover, item: ItineraryItem): string {
    const end = l.endDate !== l.startDate ? `${formatTime(l.end)} (${formatDate(l.endDate, { weekday: 'short', day: 'numeric' })})` : formatTime(l.end);
    const times = { start: formatTime(l.start), end, duration: formatMinutes(l.minutes) };
    return l.free ? t('studio.agenda.layover.free', { ...times, leave: leaveStopLabel(item) }) : t(`studio.agenda.layover.stay.${stopKind(item.transportMode)}`, times);
  }

  /**
   * "+" on a free stop: a plan for those hours, at the stop (in the scenario's
   * destination there when it has one, e.g. a stopover in Zurich).
   */
  protected addDuringLayover(entry: Extract<AgendaEntry, { kind: 'layover' }>): void {
    const { place, startDate, start } = entry.layover;
    const scenario = this.scenario();
    const near = scenario?.destinations.find((d) => distanceKm(d, place) < 50);
    // A city visited twice: the visit of that day.
    const destinationId = scenario ? visitForDate(scenario, visitRanges(scenario, this.store.days()), near?.id, startDate) : undefined;
    void this.planner.editItem({ date: startDate, startTime: start, destinationId, location: place, types: this.agendaTypes }).then((id) => {
      if (id) this.state.select({ kind: 'item', id });
    });
  }

  /** A row of the template that lists journeys (its context is untyped). */
  protected asItem(item: ItineraryItem): ItineraryItem {
    return item;
  }

  /** "Edit in Route & logistics": opens the route tab with the element selected and in view. */
  protected showInRoute(entry: AgendaEntry): void {
    const target = this.target(entry);
    this.state.showInRoute(target);
    afterNextRender(() => this.host.nativeElement.querySelector(`[data-route-id="${target.id}"]`)?.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
  }

  /** What an agenda row stands for: a stop is part of its journey. */
  private target(entry: AgendaEntry): NonNullable<Selection> {
    return entry.kind === 'layover' ? { kind: 'item', id: entry.item.id } : { kind: entry.kind, id: entry.id };
  }

  /** A stay, rental or journey in the route: desktop selects it (map); phones open it for editing. */
  protected openRow(selection: NonNullable<Selection>): void {
    if (!this.mobile()) {
      this.state.select(selection);
      return;
    }
    const scenario = this.scenario();
    if (selection.kind === 'item') {
      const item = scenario?.items.find((i) => i.id === selection.id);
      if (item) void this.planner.editItem({ item });
    } else if (selection.kind === 'rental') {
      const rental = scenario?.rentals?.find((r) => r.id === selection.id);
      if (rental) this.planner.editRental({ rental });
    } else {
      const stay = scenario?.stays.find((s) => s.id === selection.id);
      if (stay) this.planner.editStay({ stay });
    }
  }

  /** "4–8 Oct · 4 nights", a single day for a day trip, or why there are no dates yet. */
  protected stopDates(stop: RouteStop): string {
    const nights = stop.nights ? ` · ${plural(stop.nights, 'night')}` : '';
    if (!stop.start || !stop.end) return t(stop.destination.dayTrip ? 'studio.route.dayTrip' : 'studio.route.noDates');
    const dates = stop.start === stop.end ? formatDate(stop.start, { day: 'numeric', month: 'short' }) : compactRange(stop.start, stop.end);
    return `${dates}${nights || (stop.destination.dayTrip ? ` · ${t('studio.route.dayTrip')}` : '')}`;
  }

  /**
   * "Check-in 15:00 · Check-out 11:00", with the usual time where none is set,
   * marked as approximate as in the agenda ("11:00 approx. time"); when both
   * are, once at the end ("Check-in 15:00 · Check-out 11:00 (approx. times)").
   */
  protected stayTimes(stay: Stay): string {
    const both = !stay.checkInTime && !stay.checkOutTime;
    const part = (label: string, time: string | undefined, usual: string) =>
      `${t(label)} ${formatTime(time ?? usual)}${time || both ? '' : ` (${t('studio.agenda.approxTime')})`}`;
    const line = `${part('shared.checkIn', stay.checkInTime, DEFAULT_CHECK_IN)} · ${part('shared.checkOut', stay.checkOutTime, DEFAULT_CHECK_OUT)}`;
    return both ? `${line} (${t('studio.route.approxTimes')})` : line;
  }

  /**
   * "Fri 16 10:00 → Tue 20 18:00 · 5 days" (the usual time, marked as
   * approximate, where none is set).
   */
  protected rentalDates(rental: Rental): string {
    const end = (date: string, time: string | undefined, usual: string) =>
      `${shortDayLabel(date)} · ${formatTime(time ?? usual)}${time ? '' : ` (${t('studio.agenda.approxTime')})`}`;
    return `${end(rental.pickupDate, rental.pickupTime, DEFAULT_PICKUP)} → ${end(rental.dropoffDate, rental.dropoffTime, DEFAULT_DROPOFF)}`;
  }

  /** "3 days · Pick-up: Chișinău airport · dropped off at the same place". */
  protected rentalDetail(rental: Rental): string {
    return [rentalQuantityLabel(rental), this.rentalPlaces(rental)].filter(Boolean).join(' · ');
  }

  /** "Car rented in Chișinău" at a later stop: selects the rental and brings its card into view. */
  protected showRental(id: ID): void {
    this.state.select({ kind: 'rental', id });
    afterNextRender(() => this.host.nativeElement.querySelector(`[data-route-id="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), { injector: this.injector });
  }

  /** "Pick-up: Chișinău airport · drop-off at the same place", when the places are known. */
  private rentalPlaces(rental: Rental): string {
    if (!rental.pickup && !rental.dropoff) return '';
    const pickup = rental.pickup ? t('studio.route.rentalPickupAt', { place: rental.pickup.name }) : '';
    const dropoff = rental.dropoff ? t('studio.route.rentalDropoffAt', { place: dropoffPlace(rental)!.name }) : t('studio.route.rentalSamePlace');
    return [pickup, dropoff].filter(Boolean).join(' · ');
  }

  /** "≈ 45 km from Lisbon" under a leg with no journey yet. */
  protected distanceFromPrevious(stop: RouteStop): number {
    const prev = this.scenario()?.destinations[stop.index - 1];
    return prev ? Math.round(distanceKm(prev, stop.destination)) : 0;
  }

  private place(d: Destination): Place {
    return { name: d.name, lat: d.lat, lng: d.lng };
  }

  private addJourney(data: { date?: string; destinationId?: ID; origin?: Place }): void {
    void this.planner.editItem({ ...data, type: 'transport', types: ['transport'] }).then((id) => {
      if (id) this.state.select({ kind: 'item', id });
    });
  }

  /** The journey that reaches a stop, leaving from the one before it. */
  protected addArrival(stop: RouteStop): void {
    const logistics = this.state.logistics();
    const prev = logistics.stops[stop.index - 1];
    this.addJourney({
      date: stop.start ?? prev?.end ?? this.trip()?.startDate,
      destinationId: stop.destination.id,
      origin: prev ? this.place(prev.destination) : undefined,
    });
  }

  /** A journey during the stay (a day trip, a taxi), leaving from the stop. */
  protected addLocal(stop: RouteStop): void {
    this.addJourney({ date: stop.start ?? this.trip()?.startDate, destinationId: stop.destination.id, origin: this.place(stop.destination) });
  }

  /** The way home, on the trip's last day, from the last stop. */
  protected addReturn(): void {
    const last = this.state.logistics().stops.at(-1);
    this.addJourney({ date: this.trip()?.endDate, origin: last ? this.place(last.destination) : undefined });
  }

  /** A stay in the stop, from the end of its last stay (or its first day). */
  protected addStayTo(stop: RouteStop): void {
    this.planner.editStay({ destinationId: stop.destination.id, checkIn: stop.stays.at(-1)?.stay.checkOut ?? stop.start });
  }

  /** A car rental picked up at the stop, from its first day. */
  protected addRentalTo(stop: RouteStop): void {
    this.planner.editRental({ destinationId: stop.destination.id, pickupDate: stop.start });
  }

  protected isSelected(entry: AgendaEntry): boolean {
    const sel = this.state.selection();
    return !!sel && sel.id === this.target(entry).id;
  }

  /** Desktop: selects it (details and map). Phones: opens a plan for editing, or a journey or stay in the route. */
  protected selectEntry(entry: AgendaEntry): void {
    if (!this.mobile()) this.state.select(this.target(entry));
    else if (this.isContext(entry)) this.showInRoute(entry);
    else if (entry.kind === 'item') void this.planner.editItem({ item: entry.item });
  }

  protected setMode(mode: 'route' | 'agenda'): void {
    this.state.mode.set(mode);
    this.state.mapMode.set(mode === 'route' ? 'full' : 'day');
  }

  /** Route list: desktop selects the stop; phones open its first day in the agenda. */
  protected openStop(id: ID): void {
    this.state.focusDestination(id);
    if (this.mobile()) this.state.mode.set('agenda');
  }

  protected reorder(event: CdkDragDrop<Destination[]>): void {
    this.store.reorderDestinations(event.previousIndex, event.currentIndex);
  }

  protected addToDay(): void {
    const day = this.state.day();
    void this.planner.editItem({ date: day?.date, destinationId: day?.destinationId, types: this.agendaTypes }).then((id) => {
      if (id) this.state.select({ kind: 'item', id });
    });
  }

  protected toggleMenu(id: ID, event: Event): void {
    event.stopPropagation();
    this.menuFor.set(this.menuFor() === id ? null : id);
  }
}
