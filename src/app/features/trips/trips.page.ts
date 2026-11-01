import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TripStatus } from '../../domain/models';
import { IconComponent } from '../../shared/icon.component';
import { initialQueryParams, syncQueryParams } from '../../shared/query-state';
import { AtlasStore } from '../../state/atlas.store';
import { TripActions } from './trip-actions.service';
import { TripCardComponent } from './trip-card.component';
import { PluralPipe } from '../../shared/pipes';

type Filter = 'all' | TripStatus;

@Component({
  selector: 'app-trips-page',
  imports: [PluralPipe, IconComponent, TripCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
    .filters { display: flex; gap: 3px; background: white; border: 1px solid var(--line); padding: 4px; border-radius: 10px; box-shadow: var(--shadow-sm); overflow-x: auto; }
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
    @media (max-width: 760px) { .grid { grid-template-columns: 1fr; gap: 10px; } .search { min-width: 0; flex: 1; } .new-card { min-height: 110px; } }
  `,
  template: `
    <section class="page">
      <div class="page-head">
        <div>
          <span class="eyebrow">Mis viajes</span>
          <h1 class="page-title">Todos tus viajes</h1>
          <p class="page-subtitle">{{ store.trips().length | plural: 'savedTrip' }} en este dispositivo.</p>
        </div>
        <button class="primary-button collapse-mobile" (click)="actions.create()"><app-icon name="plus" /> Crear viaje</button>
      </div>

      <div class="toolbar">
        <div class="filters" role="group" aria-label="Filtrar por estado">
          @for (f of filters; track f.value) {
            <button type="button" [class.active]="filter() === f.value" [attr.aria-pressed]="filter() === f.value" (click)="filter.set(f.value)">
              {{ f.label }}<span>{{ count(f.value) }}</span>
            </button>
          }
        </div>
        <label class="search">
          <app-icon name="search" />
          <input type="search" name="q" autocomplete="off" aria-label="Buscar viajes por nombre o país" placeholder="Buscar por nombre o país…" [value]="query()" (input)="query.set($any($event.target).value)" />
        </label>
      </div>

      <h2 class="sr-only">Listado de viajes</h2>
      <div class="grid">
        @for (trip of visible(); track trip.id) {
          <app-trip-card [trip]="trip" [detailed]="true" (edit)="actions.edit($event)" (remove)="actions.remove($event)" />
        }
        <button class="new-card" (click)="actions.create()">
          <span><app-icon name="plus" /></span>
          <strong>Planear un nuevo viaje</strong>
          <small>Empieza por una idea</small>
        </button>
      </div>
    </section>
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

  protected readonly filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'Todos' },
    { value: 'planning', label: 'En planificación' },
    { value: 'confirmed', label: 'Confirmados' },
    { value: 'finished', label: 'Finalizados' },
  ];

  protected readonly visible = computed(() => {
    const f = this.filter();
    const q = this.query().trim().toLowerCase();
    return this.store
      .trips()
      .filter((t) => f === 'all' || this.store.statusOf(t) === f)
      .filter((t) => !q || `${t.name} ${t.country}`.toLowerCase().includes(q));
  });

  protected count(f: Filter): number {
    return f === 'all' ? this.store.trips().length : this.store.trips().filter((t) => this.store.statusOf(t) === f).length;
  }
}
