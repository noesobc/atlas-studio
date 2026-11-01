import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Scenario } from '../../domain/models';
import { ClickOutsideDirective } from '../../shared/click-outside.directive';
import { MenuDirective } from '../../shared/menu.directive';
import { IconComponent } from '../../shared/icon.component';
import { MoneyPipe } from '../../shared/pipes';
import { AtlasStore } from '../../state/atlas.store';
import { PlannerActions } from '../planner/planner-actions.service';

/** Scenario switcher used at the top of Trip Studio, Calendar and Budget. */
@Component({
  selector: 'app-scenario-bar',
  imports: [IconComponent, MoneyPipe, RouterLink, ClickOutsideDirective, MenuDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './scenario-bar.component.scss',
  host: { '[class.attached]': 'attached()' },
  template: `
    @let trip = store.currentTrip()!;
    <div class="scenario-bar">
      <span class="bar-label">Escenarios</span>
      @for (s of trip.scenarios; track s.id) {
        <button
          type="button"
          class="scenario studio-scenario"
          [class.active]="s.id === trip.activeScenarioId"
          [attr.aria-pressed]="s.id === trip.activeScenarioId"
          (click)="store.setActiveScenario(s.id)"
          [title]="s.description || s.name"
        >
          <span>
            <span class="name-line">
              {{ s.name }}
              @if (multiple() && s.id === trip.primaryScenarioId) {
                <i class="primary-star" title="Escenario principal"><app-icon name="star" /></i>
              }
            </span>
            <b>{{ totals()[s.id] | money: trip.currency }}</b>
          </span>
          @if (multiple() && s.id === trip.activeScenarioId) {
            <small>ACTIVO</small>
          }
        </button>
      }
      @if (multiple()) {
        <button type="button" class="add-scenario" (click)="planner.newScenario()" aria-label="Nuevo escenario" title="Nuevo escenario">
          <app-icon name="plus" />
        </button>
      } @else {
        <button type="button" class="ghost-button single-add" (click)="planner.newScenario(trip.activeScenarioId)">
          <app-icon name="plus" /> Crear una alternativa a este plan
        </button>
      }
      <div class="scenario-actions" (appClickOutside)="menu.set(false)">
        <button type="button" class="scenario-more" (click)="menu.set(!menu())" aria-label="Acciones del escenario" aria-haspopup="menu" [attr.aria-expanded]="menu()">
          <app-icon name="dots" />
        </button>
        @if (menu(); as _) {
          @let active = store.activeScenario()!;
          <div class="menu scenario-menu" appMenu aria-label="Acciones del escenario" (click)="menu.set(false)">
            <button type="button" (click)="planner.newScenario(active.id)"><app-icon name="copy" /> Duplicar escenario</button>
            <button type="button" (click)="planner.renameScenario(active)"><app-icon name="edit" /> Renombrar</button>
            @if (active.id !== trip.primaryScenarioId) {
              <button type="button" (click)="store.setPrimaryScenario(active.id)"><app-icon name="star" /> Marcar como principal</button>
            }
            <button type="button" class="danger" (click)="planner.deleteScenario(active)" [disabled]="trip.scenarios.length < 2"><app-icon name="trash" /> Eliminar</button>
          </div>
        }
      </div>
      @if (showCompare() && trip.scenarios.length > 1) {
        <button type="button" class="compare" [class.active]="comparing()" (click)="comparing.set(!comparing())"><app-icon name="compare" /> Comparar</button>
      }
    </div>

    @if (comparing() && comparison(); as c) {
      <div class="studio-compare">
        <div>
          <span>{{ c.a.name }}</span><strong>{{ c.aTotal | money: trip.currency }}</strong>
          <small>Activo · {{ c.aTotal / trip.travelers | money: trip.currency }}/persona</small>
        </div>
        <span class="versus">frente a</span>
        <div>
          <span>{{ c.b.name }}</span><strong>{{ c.bTotal | money: trip.currency }}</strong>
          <small [class.up]="c.bTotal > c.aTotal" [class.down]="c.bTotal < c.aTotal">
            {{ c.bTotal - c.aTotal | money: trip.currency : false : true }} · {{ c.bTotal / trip.travelers | money: trip.currency }}/persona
          </small>
        </div>
        <a class="link-button" [routerLink]="['/trips', trip.id, 'scenarios']">Ver comparación completa <app-icon name="arrow" /></a>
        <button type="button" class="icon-button plain" (click)="comparing.set(false)" aria-label="Cerrar comparación"><app-icon name="close" /></button>
      </div>
    }
  `,
})
export class ScenarioBarComponent {
  protected readonly store = inject(AtlasStore);
  protected readonly planner = inject(PlannerActions);
  /** Square bottom corners to sit on top of a workspace panel. */
  readonly attached = input(false);
  /** Pages that already compare something else (e.g. Alternativas) hide the scenario comparison. */
  readonly showCompare = input(true);
  /** With a single scenario the bar stays quiet: no badges, just a way to create another. */
  protected readonly multiple = computed(() => (this.store.currentTrip()?.scenarios.length ?? 0) > 1);
  protected readonly menu = signal(false);
  protected readonly comparing = signal(false);

  protected readonly totals = computed(() => {
    const trip = this.store.currentTrip()!;
    return Object.fromEntries(trip.scenarios.map((s) => [s.id, this.store.summaryFor(trip, s).total])) as Record<string, number>;
  });

  protected readonly comparison = computed(() => {
    const trip = this.store.currentTrip()!;
    const a = this.store.activeScenario()!;
    const b: Scenario | undefined =
      a.id !== trip.primaryScenarioId ? trip.scenarios.find((s) => s.id === trip.primaryScenarioId) : trip.scenarios.find((s) => s.id !== a.id);
    if (!b) return null;
    return { a, b, aTotal: this.totals()[a.id], bTotal: this.totals()[b.id] };
  });
}
