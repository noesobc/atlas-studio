import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TripStatus } from '@atlas/domain';
import { IconComponent } from '../../shared/icon.component';
import { PluralPipe } from '../../shared/pipes';
import { initialQueryParams, syncQueryParams } from '../../shared/query-state';
import { LoadErrorComponent } from '../../shared/states/load-error.component';
import { SkeletonComponent } from '../../shared/states/skeleton.component';
import { AtlasStore } from '../../state/atlas.store';
import { TripActions } from './trip-actions.service';
import { TripCardComponent } from './trip-card.component';
import { ScrollEdgesDirective } from '../../shared/scroll-edges.directive';

type Filter = 'all' | TripStatus;

@Component({
  selector: 'app-trips-page',
  imports: [TranslocoPipe, PluralPipe, IconComponent, ScrollEdgesDirective, TripCardComponent, SkeletonComponent, LoadErrorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
    .filters-wrap { position: relative; min-width: 0; background: white; border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow-sm); }
    .filters { display: flex; gap: 3px; padding: 4px; border-radius: 9px; overflow-x: auto; }
    /* While tabs are hidden past an edge, that edge fades out: the strip scrolls. */
    .filters-wrap::before, .filters-wrap::after { content: ""; position: absolute; z-index: 1; top: 0; bottom: 0; width: 40px; pointer-events: none; opacity: 0; transition: opacity .2s; }
    .filters-wrap::before { left: 0; border-radius: 9px 0 0 9px; background: linear-gradient(to right, white 20%, #ffffff00); }
    .filters-wrap::after { right: 0; border-radius: 0 9px 9px 0; background: linear-gradient(to left, white 20%, #ffffff00); }
    .filters-wrap:has(> .more-start)::before, .filters-wrap:has(> .more-end)::after { opacity: 1; }
    .filters button { padding: 7px 12px; border-radius: 7px; font-size: 12px; color: var(--muted); white-space: nowrap; }
    .filters button.active { background: var(--navy); color: white; }
    .filters button span { opacity: .6; margin-left: 4px; }
    .search { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; background: white; border: 1px solid var(--line); border-radius: 10px; min-width: 240px; }
    .search:focus-within { border-color: var(--teal); }
    .search .icon { width: 16px; color: var(--muted); }
    .search input { border: 0; outline: 0; flex: 1; font-size: 13px; background: transparent; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 15px; }
    .new-card { display: flex; min-height: 220px; flex-direction: column; align-items: center; justify-content: center; color: var(--muted);
      background: white; border: 1px dashed #c4d0cc; border-radius: var(--radius-lg); }
    .new-card:hover { border-color: var(--teal); background: #f7fbfa; color: var(--navy); }
    .new-card > span { width: 38px; height: 38px; border: 1px dashed #96aaa9; border-radius: 50%; display: grid; place-items: center; color: var(--teal-700); }
    .new-card .icon { width: 16px; }
    .new-card strong { font-size: 13px; margin-top: 10px; }
    .new-card small { font-size: 11px; margin-top: 3px; }
    .trips-empty { padding: 48px 18px; background: white; }
    .empty-icon { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: #eef7f5; color: var(--teal-700); }
    .empty-icon .icon { width: 20px; }
    .no-results { grid-column: 1 / -1; background: white; }
    /* Phones: the tabs scroll sideways without a visible bar, the search takes its own line. */
    @media (max-width: 767.98px) {
      .toolbar { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
      .filters { scrollbar-width: none; padding: 3px; }
      .filters::-webkit-scrollbar { display: none; }
      .filters button { flex: none; min-height: 44px; padding: 0 14px; font-size: 13px; }
      .search { min-width: 0; height: 44px; }
      .grid { grid-template-columns: 1fr; gap: var(--card-gap); }
      .new-card { min-height: 110px; }
    }
  `,
  template: `
    @switch (store.status()) {
    @case ('loading') {
      <app-skeleton variant="trips" />
    }
    @case ('error') {
      <app-load-error />
    }
    @default {
    <section class="page">
      <div class="page-head">
        <div>
          <span class="eyebrow">{{ store.trips().length | plural: 'trip' }}</span>
          <h1 class="page-title">{{ 'trips.title' | transloco }}</h1>
        </div>
        <button class="primary-button collapse-mobile" (click)="actions.create()"><app-icon name="plus" /> {{ 'trips.create' | transloco }}</button>
      </div>

      @if (!store.trips().length) {
        <div class="empty-state trips-empty">
          <span class="empty-icon"><app-icon name="compass" /></span>
          <strong>{{ 'trips.empty.title' | transloco }}</strong>
          {{ 'trips.empty.message' | transloco }}
          <button class="primary-button" (click)="actions.create()"><app-icon name="plus" /> {{ 'trips.create' | transloco }}</button>
        </div>
      } @else {
      <div class="toolbar">
        <div class="filters-wrap">
          <div class="filters" appScrollEdges role="group" [attr.aria-label]="'trips.filterByStatus' | transloco">
            @for (f of filters; track f) {
              <button type="button" [class.active]="filter() === f" [attr.aria-pressed]="filter() === f" (click)="filter.set(f)">
                {{ 'trips.filters.' + f | transloco }}<span>{{ count(f) }}</span>
              </button>
            }
          </div>
        </div>
        <label class="search">
          <app-icon name="search" />
          <input type="search" name="q" autocomplete="off" [attr.aria-label]="'trips.searchLabel' | transloco" [placeholder]="'trips.searchPlaceholder' | transloco" [value]="query()" (input)="query.set($any($event.target).value)" />
        </label>
      </div>

      <h2 class="sr-only">{{ 'trips.listHeading' | transloco }}</h2>
      <div class="grid">
        @for (trip of visible(); track trip.id) {
          <app-trip-card [trip]="trip" [detailed]="true" (edit)="actions.edit($event)" (remove)="actions.remove($event)" />
        } @empty {
          <div class="empty-state no-results">
            <strong>{{ 'trips.noResults.title' | transloco }}</strong>
            {{ 'trips.noResults.message' | transloco }}
            <button type="button" class="secondary-button" (click)="clearFilters()">{{ 'trips.noResults.clear' | transloco }}</button>
          </div>
        }
        <button class="new-card" (click)="actions.create()">
          <span><app-icon name="plus" /></span>
          <strong>{{ 'trips.newCard.title' | transloco }}</strong>
          <small>{{ 'trips.newCard.subtitle' | transloco }}</small>
        </button>
      </div>
      }
    </section>
    }
    }
  `,
})
export class TripsPage {
  protected readonly store = inject(AtlasStore);
  protected readonly actions = inject(TripActions);
  private readonly params = initialQueryParams();
  protected readonly filter = signal<Filter>((['planning', 'confirmed', 'finished'] as Filter[]).find((f) => f === this.params('status')) ?? 'all');
  protected readonly query = signal(this.params('q') ?? '');

  constructor() {
    syncQueryParams(() => ({ status: this.filter() === 'all' ? null : this.filter(), q: this.query().trim() || null }));
  }

  protected readonly filters: Filter[] = ['all', 'planning', 'confirmed', 'finished'];

  protected readonly visible = computed(() => {
    const f = this.filter();
    const q = this.query().trim().toLowerCase();
    return this.store
      .trips()
      .filter((t) => f === 'all' || this.store.statusOf(t) === f)
      .filter((t) => !q || `${t.name} ${t.country}`.toLowerCase().includes(q));
  });

  protected clearFilters(): void {
    this.filter.set('all');
    this.query.set('');
  }

  protected count(f: Filter): number {
    return f === 'all' ? this.store.trips().length : this.store.trips().filter((t) => this.store.statusOf(t) === f).length;
  }
}
