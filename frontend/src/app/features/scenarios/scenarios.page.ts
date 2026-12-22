import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { BudgetSummary, CATEGORY_LABELS, CATEGORY_ORDER, ExpenseCategory, ID, Scenario, totalNights } from '@atlas/domain';
import { ClickOutsideDirective } from '../../shared/click-outside.directive';
import { MenuDirective } from '../../shared/menu.directive';
import { IconComponent } from '../../shared/icon.component';
import { MoneyPipe, PluralPipe } from '../../shared/pipes';
import { AtlasStore } from '../../state/atlas.store';
import { Viewport } from '../../core/viewport';
import { DialogService } from '../../shared/dialog/dialog.service';
import { PlannerActions } from '../planner/planner-actions.service';
import { ExportPdfData, ExportPdfDialog } from './export/export-pdf.dialog';

interface ScenarioStats {
  scenario: Scenario;
  summary: BudgetSummary;
  nights: number;
  activities: number;
  bookings: number;
  delta: number;
  route: string;
  stays: string;
}

/** `label` is a translation key. */
type Row = { label: string; values: (s: ScenarioStats) => number | null; money?: boolean; best?: 'min' | 'max' };

@Component({
  selector: 'app-scenarios-page',
  imports: [TranslocoPipe, PluralPipe, IconComponent, MoneyPipe, RouterLink, ClickOutsideDirective, MenuDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './scenarios.page.scss',
  templateUrl: './scenarios.page.html',
})
export class ScenariosPage {
  protected readonly store = inject(AtlasStore);
  protected readonly planner = inject(PlannerActions);
  private readonly router = inject(Router);
  private readonly dialogs = inject(DialogService);
  protected readonly categories = CATEGORY_ORDER;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly menuFor = signal<ID | null>(null);
  protected readonly mobile = inject(Viewport).mobile;
  /** Scenarios hidden from the comparison table. */
  protected readonly hidden = signal<Set<ID>>(new Set());

  protected readonly stats = computed<ScenarioStats[]>(() => {
    const trip = this.store.currentTrip()!;
    const primary = trip.scenarios.find((s) => s.id === trip.primaryScenarioId) ?? trip.scenarios[0];
    const primaryTotal = this.store.summaryFor(trip, primary).total;
    return trip.scenarios.map((scenario) => {
      const summary = this.store.summaryFor(trip, scenario);
      return {
        scenario,
        summary,
        nights: totalNights(scenario),
        activities: scenario.items.filter((i) => i.type === 'activity').length,
        bookings: trip.reservations.filter((r) => r.scenarioId === scenario.id).length,
        delta: summary.total - primaryTotal,
        route: scenario.destinations.map((d) => d.name).join(' → ') || '—',
        stays: scenario.stays.map((s) => s.name).join(', ') || '—',
      };
    });
  });

  protected readonly compared = computed(() => this.stats().filter((s) => !this.hidden().has(s.scenario.id)));

  protected readonly rows: Row[] = [
    { label: 'scenarios.compare.total', values: (s) => s.summary.total, money: true, best: 'min' },
    { label: 'scenarios.compare.perPerson', values: (s) => s.summary.perPerson, money: true, best: 'min' },
    ...CATEGORY_ORDER.map((c) => ({ label: `shared.categories.${c}`, values: (s: ScenarioStats) => s.summary.byCategory[c], money: true, best: 'min' as const })),
    // Without a target there is no margin to compare.
    { label: 'scenarios.compare.margin', values: (s) => (s.summary.target > 0 ? s.summary.available : null), money: true, best: 'max' },
    { label: 'scenarios.compare.confirmed', values: (s) => s.summary.confirmed, money: true },
    { label: 'scenarios.compare.destinations', values: (s) => s.scenario.destinations.length },
    { label: 'scenarios.compare.nights', values: (s) => s.nights },
    { label: 'scenarios.compare.activities', values: (s) => s.activities, best: 'max' },
  ];

  protected best(row: Row): number | null {
    if (!row.best || this.compared().length < 2) return null;
    const values = this.compared()
      .map(row.values)
      .filter((v): v is number => v !== null);
    if (values.length < 2) return null;
    return row.best === 'min' ? Math.min(...values) : Math.max(...values);
  }

  protected share(s: ScenarioStats, c: ExpenseCategory): number {
    return s.summary.total ? (s.summary.byCategory[c] / s.summary.total) * 100 : 0;
  }

  protected toggleCompared(id: ID): void {
    const next = new Set(this.hidden());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.hidden.set(next);
  }

  protected exportPdf(scenarioId: ID): void {
    this.dialogs.open<void, ExportPdfData>(ExportPdfDialog, { scenarioId });
  }

  protected open(id: ID): void {
    this.store.setActiveScenario(id);
    void this.router.navigate(['/trips', this.store.currentTrip()!.id, 'studio']);
  }
}
