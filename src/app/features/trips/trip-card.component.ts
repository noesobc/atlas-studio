import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { STATUS_LABELS, Trip } from '../../domain/models';
import { IconComponent } from '../../shared/icon.component';
import { MoneyPipe, RangePipe, PluralPipe } from '../../shared/pipes';
import { TripMapComponent } from '../../map/trip-map.component';
import { COVER_GRADIENTS, routePreview } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';

@Component({
  selector: 'app-trip-card',
  imports: [TranslocoPipe, PluralPipe, RouterLink, IconComponent, RangePipe, MoneyPipe, TripMapComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './trip-card.component.scss',
  template: `
    @let t = trip();
    <a class="trip-card" [class.has-actions]="detailed()" [routerLink]="['/trips', t.id, 'studio']" (click)="store.selectTrip(t.id)">
      <div class="card-visual" [style.background]="t.coverImage ? null : cover()">
        @if (t.coverImage) {
          <img [src]="t.coverImage" alt="" width="400" height="200" loading="lazy" decoding="async" />
        } @else if (preview().route.length) {
          <app-trip-map class="card-map" [preview]="true" [markers]="preview().markers" [route]="preview().route" [fit]="preview().fit" [framePadding]="[0.42, 0.1, 0.16, 0.1]" />
        }
        <span class="badge card-status" [class]="status()">{{ statusLabel() }}</span>
        @if (!detailed()) {
          <span class="open-card"><app-icon name="arrow" /></span>
        }
      </div>
      <div class="trip-card-body">
        <h3>{{ t.name }}</h3>
        <p>{{ t.startDate | range: t.endDate : true }} · {{ t.travelers | plural: 'traveler' }}</p>
        @if (detailed()) {
          <div class="card-meta">
            <span><app-icon name="pin" /> {{ destinations() | plural: 'destination' }}</span>
            <span><app-icon name="layers" /> {{ t.scenarios.length | plural: 'scenario' }}</span>
            <span><app-icon name="wallet" /> {{ total() | money: t.currency }}</span>
          </div>
        }
        <div class="progress-label">
          <span>{{ progress().label }}</span><b>{{ progress().value }}%</b>
        </div>
        <div class="progress"><i [style.width.%]="progress().value"></i></div>
      </div>
    </a>
    @if (detailed()) {
      <div class="card-actions">
        <button type="button" class="icon-button plain" (click)="edit.emit(t)" [attr.aria-label]="'studio.editTrip' | transloco" [title]="'shared.actions.edit' | transloco"><app-icon name="edit" /></button>
        <button type="button" class="icon-button plain" (click)="remove.emit(t)" [attr.aria-label]="'trips.delete.confirm' | transloco" [title]="'shared.actions.delete' | transloco"><app-icon name="trash" /></button>
      </div>
    }
  `,
})
export class TripCardComponent {
  protected readonly store = inject(AtlasStore);
  readonly trip = input.required<Trip>();
  readonly detailed = input(false);
  readonly edit = output<Trip>();
  readonly remove = output<Trip>();

  protected readonly status = computed(() => this.store.statusOf(this.trip()));
  protected readonly statusLabel = computed(() => STATUS_LABELS[this.status()]);
  protected readonly progress = computed(() => this.store.progressOf(this.trip()));
  protected readonly cover = computed(() => COVER_GRADIENTS[this.trip().cover]);
  private readonly primary = computed(() => {
    const t = this.trip();
    return t.scenarios.find((s) => s.id === t.activeScenarioId) ?? t.scenarios[0];
  });
  protected readonly destinations = computed(() => this.primary().destinations.length);
  protected readonly preview = computed(() => routePreview(this.trip()));
  protected readonly total = computed(() => this.store.summaryFor(this.trip(), this.primary()).total);
}
