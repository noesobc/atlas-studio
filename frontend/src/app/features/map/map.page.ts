import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CurrencyCode, ID, itemTimeLabel, LINE_STATUS_LABELS, LineStatus, rentalQuantityLabel, rentalTotal, stayNights, stayTotal } from '@atlas/domain';
import { t } from '../../core/i18n/locale';
import { plural } from '../../core/i18n/plural';
import { TripMapComponent } from '../../map/trip-map.component';
import { DayStripComponent } from '../../shared/day-strip.component';
import { IconComponent, IconName } from '../../shared/icon.component';
import { MoneyPipe } from '../../shared/pipes';
import { initialQueryParams, syncQueryParams } from '../../shared/query-state';
import { LoadErrorComponent } from '../../shared/states/load-error.component';
import { SkeletonComponent } from '../../shared/states/skeleton.component';
import { itemIcon } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';
import { PlannerActions } from '../planner/planner-actions.service';
import { StudioState } from '../studio/studio-state';

/** What the card over the map shows for the tapped marker. */
interface MapCard {
  title: string;
  /** Time and place. */
  detail: string;
  icon: IconName;
  tile: string;
  price: number | null;
  currency: CurrencyCode;
  status?: LineStatus;
}

/**
 * Map (phones, during the trip): the current trip's days in a strip, and the
 * chosen day's map below with its places and plans framed, as in Trip Studio
 * (same StudioState, same framing). Tapping a marker shows a card with the
 * plan and a button to edit it.
 */
@Component({
  selector: 'app-map-page',
  imports: [TranslocoPipe, RouterLink, IconComponent, MoneyPipe, TripMapComponent, DayStripComponent, SkeletonComponent, LoadErrorComponent],
  providers: [StudioState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './map.page.scss',
  template: `
    @switch (store.status()) {
      @case ('loading') {
        <app-skeleton variant="studio" />
      }
      @case ('error') {
        <app-load-error />
      }
      @default {
        @if (store.currentTrip(); as trip) {
          <section class="map-page page">
            <div class="page-head">
              <div>
                <span class="eyebrow">{{ trip.name }}</span>
                <h1 class="page-title">{{ caption() || ('shared.nav.map' | transloco) }}</h1>
              </div>
            </div>
            @if (state.days().length) {
              <app-day-strip [days]="state.stripDays()" [selected]="state.day()?.date ?? null" (pick)="state.goToDate($event); state.select(null)" />
            }
            @if (state.dayFit().length) {
              <div class="map-frame">
                <app-trip-map
                  class="mobile-map"
                  [markers]="state.markers()"
                  [route]="state.route()"
                  [links]="state.links()"
                  [fit]="state.dayFit()"
                  [ariaLabel]="'studio.map.label' | transloco: { trip: trip.name }"
                  (markerClick)="onMarker($event)"
                />
                @if (selected(); as sel) {
                  <div class="map-card" role="region" [attr.aria-label]="sel.title">
                    <div class="tile" [class]="sel.tile"><app-icon [name]="sel.icon" /></div>
                    <div class="map-card-copy">
                      <strong>{{ sel.title }}</strong>
                      @if (sel.detail) {
                        <span>{{ sel.detail }}</span>
                      }
                      @if (sel.status && sel.status !== 'estimated') {
                        <em class="badge" [class]="sel.status">{{ lineLabels[sel.status] }}</em>
                      }
                    </div>
                    @if (sel.price !== null) {
                      <b class="map-card-price">{{ sel.price | money: sel.currency }}</b>
                    }
                    <div class="map-card-actions">
                      <button type="button" class="secondary-button" (click)="editSelected()"><app-icon name="edit" /> {{ 'shared.actions.edit' | transloco }}</button>
                      <button type="button" class="icon-button plain" (click)="state.select(null)" [attr.aria-label]="'shared.actions.close' | transloco"><app-icon name="close" /></button>
                    </div>
                  </div>
                }
              </div>
            } @else {
              <div class="empty-state map-empty">
                <strong>{{ 'studio.mobile.noPlaces' | transloco }}</strong>
                {{ 'studio.mobile.noPlacesMessage' | transloco }}
                <button type="button" class="primary-button" (click)="planner.editDestination()"><app-icon name="plus" /> {{ 'studio.route.addDestination' | transloco }}</button>
              </div>
            }
          </section>
        } @else {
          <section class="page">
            <h1 class="sr-only">{{ 'shared.nav.map' | transloco }}</h1>
            <div class="empty-state">
              <strong>{{ 'mapPage.noTrip.title' | transloco }}</strong>
              {{ 'mapPage.noTrip.message' | transloco }}
              <a class="primary-button" routerLink="/trips"><app-icon name="compass" /> {{ 'mapPage.noTrip.action' | transloco }}</a>
            </div>
          </section>
        }
      }
    }
  `,
})
export class MapPage {
  protected readonly store = inject(AtlasStore);
  protected readonly state = inject(StudioState);
  protected readonly planner = inject(PlannerActions);
  protected readonly lineLabels = LINE_STATUS_LABELS;

  constructor() {
    // The map always shows one day: the one in the URL, else today on a trip under way, else the first.
    const day = Number(initialQueryParams()('day'));
    if (day >= 1) this.state.dayIndex.set(day - 1);
    syncQueryParams(() => ({ day: this.store.currentTrip() ? this.state.dayIndex() + 1 : null }));
  }

  /** "Day 3 · Positano". */
  protected readonly caption = computed(() => {
    const day = this.state.day();
    return day ? `${t('studio.dayNumber', { n: day.index + 1 })}${day.destinationName ? ' · ' + day.destinationName : ''}` : '';
  });

  protected onMarker(markerId: string): void {
    const [kind, id] = markerId.split(':') as ['item' | 'stay' | 'rental' | 'destination', ID];
    this.state.select({ kind, id });
  }

  /** The tapped marker's plan, stay, rental or stop: time, title and place. */
  protected readonly selected = computed<MapCard | null>(() => {
    const trip = this.store.currentTrip();
    if (!trip) return null;
    const status = (id: ID) => this.store.lines().find((l) => l.targetId === id)?.status;
    const item = this.state.selectedItem();
    if (item) {
      return {
        title: item.title,
        detail: [itemTimeLabel(item), item.location?.name ?? ''].filter(Boolean).join(' · '),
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
        price: stayTotal(stay).amount,
        currency: stay.nightlyRate.currency,
        status: status(stay.id),
      };
    }
    const rental = this.state.selectedRental();
    if (rental) {
      return {
        title: rental.name,
        detail: [rental.provider, rentalQuantityLabel(rental)].filter(Boolean).join(' · '),
        icon: 'car',
        tile: 'transport',
        price: rentalTotal(rental).amount,
        currency: rental.price.currency,
        status: status(rental.id),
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
    const rental = this.state.selectedRental();
    const destination = this.state.selectedDestination();
    if (item) void this.planner.editItem({ item });
    else if (stay) void this.planner.editStay({ stay });
    else if (rental) this.planner.editRental({ rental });
    else if (destination) void this.planner.editDestination(destination);
  }
}
