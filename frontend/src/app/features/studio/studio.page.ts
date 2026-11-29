import { t } from '../../core/i18n/locale';
import { plural } from '../../core/i18n/plural';
import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, viewChild } from '@angular/core';
import { LAYOUT_DEFAULTS, LayoutPrefsService } from '../../core/layout-prefs.service';
import { STATUS_LABELS } from '../../domain/models';
import { TripMapComponent } from '../../map/trip-map.component';
import { IconComponent } from '../../shared/icon.component';
import { RangePipe, PluralPipe } from '../../shared/pipes';
import { initialQueryParams, syncQueryParams } from '../../shared/query-state';
import { ResizeHandleDirective } from '../../shared/resize-handle.directive';
import { AtlasStore } from '../../state/atlas.store';
import { ScenarioBarComponent } from '../scenarios/scenario-bar.component';
import { TripActions } from '../trips/trip-actions.service';
import { DetailsPanelComponent } from './details-panel.component';
import { ItineraryPanelComponent } from './itinerary-panel.component';
import { StudioState } from './studio-state';

@Component({
  selector: 'app-studio-page',
  imports: [TranslocoPipe, PluralPipe, IconComponent, RangePipe, ScenarioBarComponent, ItineraryPanelComponent, DetailsPanelComponent, TripMapComponent, ResizeHandleDirective],
  providers: [StudioState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './studio.page.scss',
  template: `
    @let trip = store.currentTrip()!;
    <section class="studio page">
      <div class="page-head trip-heading">
        <div>
          <div class="eyebrow"><span class="status-dot"></span>{{ statusLabels[store.statusOf(trip)] }}</div>
          <h1 class="page-title">{{ trip.name }}</h1>
          <p class="page-subtitle">{{ trip.startDate | range: trip.endDate }} · {{ state.days().length | plural: 'day' }} · {{ trip.travelers | plural: 'traveler' }}</p>
        </div>
        <div class="heading-actions">
          <div class="view-toggles" role="group" [attr.aria-label]="'studio.panels.label' | transloco">
            <button
              class="view-toggle"
              [class.active]="layout.studioShowLeft()"
              [attr.aria-pressed]="layout.studioShowLeft()"
              (click)="layout.studioShowLeft.set(!layout.studioShowLeft())"
              [title]="'studio.panels.toggleLeft' | transloco"
            >
              <app-icon name="route" /> {{ 'studio.panels.left' | transloco }}
            </button>
            <button
              class="view-toggle"
              [class.active]="layout.studioShowRight()"
              [attr.aria-pressed]="layout.studioShowRight()"
              (click)="layout.studioShowRight.set(!layout.studioShowRight())"
              [title]="'studio.panels.toggleRight' | transloco"
            >
              <app-icon name="wallet" /> {{ 'studio.panels.right' | transloco }}
            </button>
          </div>
          <button class="secondary-button" (click)="trips.edit(trip)"><app-icon name="edit" /> {{ 'studio.editTrip' | transloco }}</button>
          @if (trip.scenarios.length > 1) {
            @if (isPrimary()) {
              <button class="secondary-button primary-flag" disabled><app-icon name="star" /> {{ 'scenarios.primaryScenario' | transloco }}</button>
            } @else {
              <button class="primary-button" (click)="store.setPrimaryScenario(trip.activeScenarioId)"><app-icon name="star" /> {{ 'scenarios.menu.makePrimary' | transloco }}</button>
            }
          }
        </div>
      </div>

      <app-scenario-bar [attached]="true" />

      <div
        class="workspace"
        #workspace
        [class.hide-left]="!layout.studioShowLeft()"
        [class.hide-right]="!layout.studioShowRight()"
        [style.--left-w.px]="layout.studioLeft()"
        [style.--right-w.px]="layout.studioRight()"
      >
        @if (layout.studioShowLeft()) {
          <section class="itinerary-panel" [attr.aria-label]="'studio.panels.itinerary' | transloco">
            <app-itinerary-panel />
          </section>
          <div class="handle-left" appResizeHandle [attr.aria-label]="'studio.panels.resizeLeft' | transloco" [valueNow]="layout.studioLeft()" [valueMin]="320" (resized)="resizeLeft($event)" (reset)="layout.studioLeft.set(defaults.studioLeft)"></div>
        }

        <app-trip-map
          class="map-panel"
          [markers]="state.markers()"
          [route]="state.route()"
          [links]="state.links()"
          [fit]="state.fit()"
          [focus]="state.focus()"
          [ariaLabel]="'studio.map.label' | transloco: { trip: trip.name }"
          (markerClick)="state.selectFromMap($event)"
        >
          <div class="map-overlay-label">
            <span>{{ (state.mapMode() === 'full' ? 'studio.map.fullRouteCaps' : 'studio.map.selectedDayCaps') | transloco }}</span>
            <strong>{{ mapCaption() }}</strong>
          </div>
          <div class="map-overlay-toggle">
            <button [class.active]="state.mapMode() === 'day'" (click)="state.mapMode.set('day')">{{ 'studio.map.selectedDay' | transloco }}</button>
            <button [class.active]="state.mapMode() === 'full'" (click)="state.mapMode.set('full')">{{ 'studio.map.fullRoute' | transloco }}</button>
          </div>
        </app-trip-map>

        @if (layout.studioShowRight()) {
          <div class="handle-right" appResizeHandle [attr.aria-label]="'studio.panels.resizeRight' | transloco" [valueNow]="layout.studioRight()" [valueMin]="300" (resized)="resizeRight($event)" (reset)="layout.studioRight.set(defaults.studioRight)"></div>
          <aside class="details-panel" [attr.aria-label]="'studio.panels.details' | transloco">
            <app-details-panel />
          </aside>
        }
      </div>
    </section>
  `,
})
export class StudioPage {
  protected readonly store = inject(AtlasStore);
  protected readonly state = inject(StudioState);
  protected readonly trips = inject(TripActions);
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly layout = inject(LayoutPrefsService);

  constructor() {
    const query = initialQueryParams();
    if (query('mode') === 'route') this.state.mode.set('route');
    if (query('map') === 'full') this.state.mapMode.set('full');
    const day = Number(query('day'));
    if (day >= 1) this.state.dayIndex.set(day - 1);
    syncQueryParams(() => ({ mode: this.state.mode(), day: this.state.dayIndex() + 1, map: this.state.mapMode() }));
  }
  protected readonly defaults = LAYOUT_DEFAULTS;
  private readonly workspace = viewChild.required<ElementRef<HTMLElement>>('workspace');

  /** Side panels keep a readable minimum and always leave 320 px for the map. */
  private clampPanel(value: number, min: number, otherSide: number): number {
    const total = this.workspace().nativeElement.getBoundingClientRect().width;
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
