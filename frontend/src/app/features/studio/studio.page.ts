import { t } from '../../core/i18n/locale';
import { plural } from '../../core/i18n/plural';
import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, viewChild } from '@angular/core';
import { LAYOUT_DEFAULTS, LayoutPrefsService } from '../../core/layout-prefs.service';
import { STATUS_LABELS } from '@atlas/domain';
import { RouterLink } from '@angular/router';
import { Viewport } from '../../core/viewport';
import { PlannerActions } from '../planner/planner-actions.service';
import { TripMapComponent } from '../../map/trip-map.component';
import { IconComponent } from '../../shared/icon.component';
import { RangePipe, PluralPipe } from '../../shared/pipes';
import { initialQueryParams, syncQueryParams } from '../../shared/query-state';
import { ResizeHandleDirective } from '../../shared/resize-handle.directive';
import { AtlasStore } from '../../state/atlas.store';
import { ScenarioBarComponent } from '../scenarios/scenario-bar.component';
import { TripActions } from '../trips/trip-actions.service';
import { ItineraryPanelComponent } from './itinerary-panel.component';
import { StudioState } from './studio-state';

@Component({
  selector: 'app-studio-page',
  imports: [TranslocoPipe, PluralPipe, IconComponent, RangePipe, ScenarioBarComponent, ItineraryPanelComponent, TripMapComponent, ResizeHandleDirective, RouterLink],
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
  /** Phones get their own layout: planning only (the itinerary panel), no map or budget. */
  protected readonly mobile = inject(Viewport).mobile;

  constructor() {
    const query = initialQueryParams();
    if (query('mode') === 'route') this.state.mode.set('route');
    if (query('map') === 'full') this.state.mapMode.set('full');
    const day = Number(query('day'));
    if (day >= 1) this.state.dayIndex.set(day - 1);
    syncQueryParams(() => ({ mode: this.state.mode(), day: this.state.dayIndex() + 1, map: this.state.mapMode() }));
  }

  protected readonly defaults = LAYOUT_DEFAULTS;
  private readonly workspace = viewChild<ElementRef<HTMLElement>>('workspace');

  /** The itinerary panel keeps a readable minimum and always leaves 320 px for the map. */
  protected resizeLeft(dx: number): void {
    const total = this.workspace()?.nativeElement.getBoundingClientRect().width ?? 0;
    this.layout.studioLeft.set(Math.round(Math.max(320, Math.min(this.layout.studioLeft() + dx, total - 320))));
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
