import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { StayOverlapNoticeComponent } from '../../shared/stay-overlap-notice.component';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CATEGORY_LABELS, ITEM_TYPE_LABELS, arrivalDayIssue, formatMinutes, budgetLines, compactRange, Destination, durationLabel, ID, itemTimeLabel, itemZoneLabel, LINE_STATUS_LABELS, LineStatus, stayNights, stayTotal, totalNights } from '@atlas/domain';
import { ClickOutsideDirective } from '../../shared/click-outside.directive';
import { MenuDirective } from '../../shared/menu.directive';
import { IconComponent } from '../../shared/icon.component';
import { DayPipe, MoneyPipe, PluralPipe, TimePipe } from '../../shared/pipes';
import { itemIcon } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';
import { AlternativeActions } from '../alternatives/alternative-actions.service';
import { describeGroup } from '../alternatives/alternatives.logic';
import { PlannerActions } from '../planner/planner-actions.service';
import { AgendaEntry, StudioState } from './studio-state';
import { Viewport } from '../../core/viewport';
import { DayStripComponent } from '../../shared/day-strip.component';
import { IconName } from '../../shared/icon.component';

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
  imports: [TimePipe, TranslocoPipe, PluralPipe, IconComponent, MoneyPipe, DayPipe, CdkDropList, CdkDrag, CdkDragHandle, ClickOutsideDirective, MenuDirective, DayStripComponent, StayOverlapNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './itinerary-panel.component.scss',
  templateUrl: './itinerary-panel.component.html',
})
export class ItineraryPanelComponent {
  /** A stay's price: per night × nights × rooms, or the total × rooms. */
  protected readonly stayTotal = stayTotal;
  protected readonly store = inject(AtlasStore);
  protected readonly state = inject(StudioState);
  protected readonly planner = inject(PlannerActions);
  protected readonly alternatives = inject(AlternativeActions);
  protected readonly statusLabels = LINE_STATUS_LABELS;
  protected readonly typeLabels = ITEM_TYPE_LABELS;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly menuFor = signal<ID | null>(null);
  /** Phones: day strip, tap to edit, a floating add button, no dragging. */
  protected readonly mobile = inject(Viewport).mobile;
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

  /** Upcoming two days after the selected one, with plan counts. */
  protected readonly previews = computed(() => {
    const scenario = this.scenario();
    const idx = this.state.dayIndex();
    return this.state
      .days()
      .slice(idx + 1, idx + 3)
      .map((d) => ({ day: d, count: scenario?.items.filter((i) => i.date === d.date).length ?? 0 }));
  });

  protected readonly routeStops = computed(() => {
    const scenario = this.scenario();
    if (!scenario) return [];
    return scenario.destinations.map((d, i) => {
      const stays = scenario.stays.filter((s) => s.destinationId === d.id);
      const first = stays[0];
      const last = stays.at(-1);
      const prev = scenario.destinations[i - 1];
      const km = prev ? distanceKm(prev, d) : 0;
      const transfer = scenario.items.find((it) => it.type === 'transport' && it.destinationId === d.id);
      return {
        destination: d,
        stays: stays.map((s) => ({ stay: s, nights: stayNights(s) })),
        range: first && last ? compactRange(first.checkIn, last.checkOut) : '',
        km,
        transfer: transfer
          ? `${transfer.title}${transfer.startTime && transfer.endTime ? ' · ' + durationLabel(transfer.startTime, transfer.endTime) : ''}`
          : prev
            ? t('studio.route.distanceFrom', { km: Math.round(km), place: prev.name })
            : '',
      };
    });
  });

  protected icon = itemIcon;
  protected timeLabel = itemTimeLabel;
  /** Only an arrival before the departure, or a journey over 72 hours: a later day with a layover is fine. */
  protected arrivalIssue = arrivalDayIssue;
  protected duration = formatMinutes;
  protected stayTitle = (place: string) => t('studio.agenda.stayIn', { place });
  protected zoneLabel = itemZoneLabel;

  protected isSelected(entry: AgendaEntry): boolean {
    const sel = this.state.selection();
    return !!sel && sel.id === entry.id;
  }

  /** Desktop: selects it (details and map). Phones: opens it for editing. */
  protected selectEntry(entry: AgendaEntry): void {
    if (!this.mobile()) this.state.select({ kind: entry.kind, id: entry.id });
    else if (entry.kind === 'item') void this.planner.editItem({ item: entry.item });
    else void this.planner.editStay({ stay: entry.stay });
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
    void this.planner.editItem({ date: day?.date, destinationId: day?.destinationId }).then((id) => {
      if (id) this.state.select({ kind: 'item', id });
    });
  }

  /** A stay that starts on the chosen day, in its destination. */
  protected addStay(): void {
    const day = this.state.day();
    this.planner.editStay({ destinationId: day?.destinationId, checkIn: day?.date });
  }

  protected toggleMenu(id: ID, event: Event): void {
    event.stopPropagation();
    this.menuFor.set(this.menuFor() === id ? null : id);
  }
}
