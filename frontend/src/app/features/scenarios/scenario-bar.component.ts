import { TranslocoPipe } from '@jsverse/transloco';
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
  imports: [TranslocoPipe, IconComponent, MoneyPipe, RouterLink, ClickOutsideDirective, MenuDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './scenario-bar.component.scss',
  host: { '[class.attached]': 'attached()' },
  template: `
    @let trip = store.currentTrip()!;
    <div class="scenario-bar">
      <span class="bar-label">{{ 'shared.nav.scenarios' | transloco }}</span>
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
                <i class="primary-star" [title]="'scenarios.primaryScenario' | transloco"><app-icon name="star" /></i>
              }
            </span>
            <b>{{ totals()[s.id] | money: trip.currency }}</b>
          </span>
          @if (multiple() && s.id === trip.activeScenarioId) {
            <small>{{ 'scenarios.activeBadge' | transloco }}</small>
          }
        </button>
      }
      @if (multiple()) {
        <button type="button" class="add-scenario" (click)="planner.newScenario()" [attr.aria-label]="'scenarios.new' | transloco" [title]="'scenarios.new' | transloco">
          <app-icon name="plus" />
        </button>
      } @else {
        <button type="button" class="ghost-button single-add" (click)="planner.newScenario(trip.activeScenarioId)">
          <app-icon name="plus" /> {{ 'scenarios.bar.createAlternative' | transloco }}
        </button>
      }
      <div class="scenario-actions" (appClickOutside)="menu.set(false)">
        <button type="button" class="scenario-more" (click)="menu.set(!menu())" [attr.aria-label]="'scenarios.bar.actions' | transloco" aria-haspopup="menu" [attr.aria-expanded]="menu()">
          <app-icon name="dots" />
        </button>
        @if (menu(); as _) {
          @let active = store.activeScenario()!;
          <div class="menu scenario-menu" appMenu [attr.aria-label]="'scenarios.bar.actions' | transloco" (click)="menu.set(false)">
            <button type="button" (click)="planner.newScenario(active.id)"><app-icon name="copy" /> {{ 'scenarios.bar.duplicate' | transloco }}</button>
            <button type="button" (click)="planner.renameScenario(active)"><app-icon name="edit" /> {{ 'scenarios.menu.rename' | transloco }}</button>
            @if (active.id !== trip.primaryScenarioId) {
              <button type="button" (click)="store.setPrimaryScenario(active.id)"><app-icon name="star" /> {{ 'scenarios.menu.makePrimary' | transloco }}</button>
            }
            <button type="button" class="danger" (click)="planner.deleteScenario(active)" [disabled]="trip.scenarios.length < 2"><app-icon name="trash" /> {{ 'shared.actions.delete' | transloco }}</button>
          </div>
        }
      </div>
      @if (showCompare() && trip.scenarios.length > 1) {
        <button type="button" class="compare" [class.active]="comparing()" (click)="comparing.set(!comparing())"><app-icon name="compare" /> {{ 'scenarios.bar.compare' | transloco }}</button>
      }
    </div>

    @if (comparing() && comparison(); as c) {
      <div class="studio-compare">
        <div>
          <span>{{ c.a.name }}</span><strong>{{ c.aTotal | money: trip.currency }}</strong>
          <small>{{ 'scenarios.bar.activePerPerson' | transloco: { amount: (c.aTotal / trip.travelers | money: trip.currency) } }}</small>
        </div>
        <span class="versus">{{ 'scenarios.bar.versus' | transloco }}</span>
        <div>
          <span>{{ c.b.name }}</span><strong>{{ c.bTotal | money: trip.currency }}</strong>
          <small [class.up]="c.bTotal > c.aTotal" [class.down]="c.bTotal < c.aTotal">
            {{ 'scenarios.bar.deltaPerPerson' | transloco: { delta: (c.bTotal - c.aTotal | money: trip.currency : false : true), amount: (c.bTotal / trip.travelers | money: trip.currency) } }}
          </small>
        </div>
        <a class="link-button" [routerLink]="['/trips', trip.id, 'scenarios']">{{ 'scenarios.bar.fullComparison' | transloco }} <app-icon name="arrow" /></a>
        <button type="button" class="icon-button plain" (click)="comparing.set(false)" [attr.aria-label]="'scenarios.bar.closeComparison' | transloco"><app-icon name="close" /></button>
      </div>
    }
  `,
})
export class ScenarioBarComponent {
  protected readonly store = inject(AtlasStore);
  protected readonly planner = inject(PlannerActions);
  /** Square bottom corners to sit on top of a workspace panel. */
  readonly attached = input(false);
  /** Pages that already compare something else (e.g. alternatives) hide the scenario comparison. */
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
