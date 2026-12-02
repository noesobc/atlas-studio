import { t } from '../../core/i18n/locale';
import { plural } from '../../core/i18n/plural';
import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, viewChild } from '@angular/core';
import { LAYOUT_DEFAULTS, LayoutPrefsService } from '../../core/layout-prefs.service';
import { CATEGORY_LABELS, CATEGORY_ORDER, CurrencyCode, formatDate, ID, itemTimeLabel, LINE_STATUS_LABELS, LineStatus, STATUS_LABELS, stayNights } from '@atlas/domain';
import { RouterLink } from '@angular/router';
import { Viewport } from '../../core/viewport';
import { DayStripComponent } from '../../shared/day-strip.component';
import { IconName } from '../../shared/icon.component';
import { itemIcon } from '../../shared/ui-helpers';
import { PlannerActions } from '../planner/planner-actions.service';
import { TripMapComponent } from '../../map/trip-map.component';
import { IconComponent } from '../../shared/icon.component';
import { MoneyPipe, PctPipe, RangePipe, PluralPipe } from '../../shared/pipes';
import { initialQueryParams, syncQueryParams } from '../../shared/query-state';
import { ResizeHandleDirective } from '../../shared/resize-handle.directive';
import { AtlasStore } from '../../state/atlas.store';
import { ScenarioBarComponent } from '../scenarios/scenario-bar.component';
import { TripActions } from '../trips/trip-actions.service';
import { DetailsPanelComponent } from './details-panel.component';
import { ItineraryPanelComponent } from './itinerary-panel.component';
import { STUDIO_TABS, StudioState, StudioTab } from './studio-state';

/** What the phone map's card shows for the tapped marker. */
interface MapCard {
  title: string;
  detail: string;
  icon: IconName;
  tile: string;
  price: number | null;
  currency: CurrencyCode;
  status?: LineStatus;
}

@Component({
  selector: 'app-studio-page',
  imports: [TranslocoPipe, PluralPipe, IconComponent, RangePipe, ScenarioBarComponent, ItineraryPanelComponent, DetailsPanelComponent, TripMapComponent, ResizeHandleDirective, RouterLink, DayStripComponent, MoneyPipe, PctPipe],
  providers: [StudioState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './studio.page.scss',
  templateUrl: './studio.page.html',
})
export class StudioPage {
  protected readonly store = inject(AtlasStore);
  protected readonly state = inject(StudioState);
  protected readonly trips = inject(TripActions);
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly layout = inject(LayoutPrefsService);

  protected readonly planner = inject(PlannerActions);
  /** Phones get their own layout: tabs, one section at a time. */
  protected readonly mobile = inject(Viewport).mobile;
  protected readonly tabs: { id: StudioTab; icon: IconName }[] = [
    { id: 'itinerary', icon: 'calendar' },
    { id: 'map', icon: 'map' },
    { id: 'budget', icon: 'wallet' },
  ];
  protected readonly categories = CATEGORY_ORDER;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly lineLabels = LINE_STATUS_LABELS;

  constructor() {
    const query = initialQueryParams();
    if (query('mode') === 'route') this.state.mode.set('route');
    if (query('map') === 'full') this.state.mapMode.set('full');
    const day = Number(query('day'));
    if (day >= 1) this.state.dayIndex.set(day - 1);
    const tab = STUDIO_TABS.find((t) => t === query('tab'));
    if (tab) this.state.tab.set(tab);
    // The tab is only part of the URL on phones; the desktop shows every section.
    syncQueryParams(() => ({ mode: this.state.mode(), day: this.state.dayIndex() + 1, map: this.state.mapMode(), tab: this.mobile() ? this.state.tab() : null }));
  }

  protected openTab(tab: StudioTab): void {
    this.state.tab.set(tab);
    this.state.select(null);
    // The phone map always shows the chosen day.
    if (tab === 'map') this.state.mapMode.set('day');
  }

  /** Arrow keys move between tabs (the tablist pattern). */
  protected moveTab(step: 1 | -1, event: Event): void {
    event.preventDefault();
    const index = STUDIO_TABS.indexOf(this.state.tab());
    const next = STUDIO_TABS[(index + step + STUDIO_TABS.length) % STUDIO_TABS.length];
    this.openTab(next);
    (document.getElementById('studio-tab-' + next) as HTMLElement | null)?.focus();
  }

  protected onMarker(markerId: string): void {
    const [kind, id] = markerId.split(':') as ['item' | 'stay' | 'destination', ID];
    this.state.select({ kind, id });
  }

  /** The tapped marker's plan, stay or stop, for the card over the phone map. */
  protected readonly selected = computed<MapCard | null>(() => {
    const trip = this.store.currentTrip();
    if (!trip) return null;
    const status = (id: ID) => this.store.lines().find((l) => l.targetId === id)?.status;
    const item = this.state.selectedItem();
    if (item) {
      return {
        title: item.title,
        detail: [item.date ? formatDate(item.date, { weekday: 'short', day: 'numeric', month: 'short' }) : '', itemTimeLabel(item), item.location?.name ?? ''].filter(Boolean).join(' · '),
        icon: itemIcon(item),
        tile: item.type,
        price: item.cost.amount * item.quantity,
        currency: item.cost.currency,
        status: status(item.id),
      };
    }
    const stay = this.state.selectedStay();
    if (stay) {
      return {
        title: stay.name,
        detail: plural(stayNights(stay), 'night'),
        icon: 'hotel',
        tile: 'stay',
        price: stay.nightlyRate.amount * stayNights(stay),
        currency: stay.nightlyRate.currency,
        status: status(stay.id),
      };
    }
    const destination = this.state.selectedDestination();
    if (destination) {
      return { title: destination.name, detail: destination.country ?? '', icon: 'pin', tile: 'activity', price: null, currency: trip.currency };
    }
    return null;
  });

  protected editSelected(): void {
    const item = this.state.selectedItem();
    const stay = this.state.selectedStay();
    const destination = this.state.selectedDestination();
    if (item) void this.planner.editItem({ item });
    else if (stay) void this.planner.editStay({ stay });
    else if (destination) void this.planner.editDestination(destination);
  }
  protected readonly defaults = LAYOUT_DEFAULTS;
  private readonly workspace = viewChild<ElementRef<HTMLElement>>('workspace');

  /** Side panels keep a readable minimum and always leave 320 px for the map. */
  private clampPanel(value: number, min: number, otherSide: number): number {
    const total = this.workspace()?.nativeElement.getBoundingClientRect().width ?? 0;
    return Math.round(Math.max(min, Math.min(value, total - otherSide - 320)));
  }

  protected resizeLeft(dx: number): void {
    const right = this.layout.studioShowRight() ? this.layout.studioRight() : 0;
    this.layout.studioLeft.set(this.clampPanel(this.layout.studioLeft() + dx, 320, right));
  }

  protected resizeRight(dx: number): void {
    const left = this.layout.studioShowLeft() ? this.layout.studioLeft() : 0;
    this.layout.studioRight.set(this.clampPanel(this.layout.studioRight() - dx, 300, left));
  }

  protected readonly isPrimary = computed(() => {
    const t = this.store.currentTrip();
    return !!t && t.activeScenarioId === t.primaryScenarioId;
  });

  protected readonly mapCaption = computed(() => {
    const scenario = this.store.activeScenario();
    if (this.state.mapMode() === 'full') return plural(scenario?.destinations.length ?? 0, 'destination');
    const day = this.state.day();
    return day ? `${t('studio.dayNumber', { n: day.index + 1 })}${day.destinationName ? ' · ' + day.destinationName : ''}` : '';
  });
}
