import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { PercentPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LINE_STATUS_LABELS, stayNights } from '../../domain/budget';
import { CATEGORY_LABELS, CATEGORY_ORDER } from '../../domain/models';
import { itemTimeLabel, itemZoneLabel } from '../../domain/scenario';
import { IconComponent } from '../../shared/icon.component';
import { DayPipe, MoneyPipe, PluralPipe } from '../../shared/pipes';
import { itemIcon } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';
import { AlternativeActions } from '../alternatives/alternative-actions.service';
import { describeGroup, GROUP_STATUS_LABELS } from '../alternatives/alternatives.logic';
import { PlannerActions } from '../planner/planner-actions.service';
import { StudioState } from './studio-state';

@Component({
  selector: 'app-details-panel',
  imports: [TranslocoPipe, PercentPipe, PluralPipe, IconComponent, MoneyPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './details-panel.component.scss',
  templateUrl: './details-panel.component.html',
})
export class DetailsPanelComponent {
  protected readonly store = inject(AtlasStore);
  protected readonly state = inject(StudioState);
  protected readonly planner = inject(PlannerActions);
  protected readonly alternatives = inject(AlternativeActions);
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly categories = CATEGORY_ORDER;
  protected readonly statusLabels = LINE_STATUS_LABELS;
  protected readonly statusLabels2 = GROUP_STATUS_LABELS;
  protected readonly icon = itemIcon;
  protected readonly timeLabel = itemTimeLabel;
  protected readonly zoneLabel = itemZoneLabel;
  protected readonly stayTitle = (name: string) => t('studio.details.stayOption', { name });
  protected readonly stayNights = stayNights;

  protected readonly trip = this.store.currentTrip;
  protected readonly summary = this.store.summary;

  /** Stacked bar segments (share of target). */
  protected readonly segments = computed(() => {
    const s = this.summary();
    if (!s) return [];
    const base = Math.max(s.target, s.total) || 1;
    return CATEGORY_ORDER.map((c) => ({ category: c, width: (s.byCategory[c] / base) * 100 }));
  });

  protected readonly selectedLine = computed(() => {
    const sel = this.state.selection();
    return sel ? this.store.lines().find((l) => l.targetId === sel.id) : undefined;
  });

  /** Comparison of the selected element, if it has one (alternatives are optional and contextual). */
  protected readonly groupView = computed(() => {
    const trip = this.trip();
    const scenario = this.store.activeScenario();
    const sel = this.state.selection();
    const group = sel && scenario?.alternativeGroups.find((g) => g.targetId === sel.id);
    return trip && scenario && group ? describeGroup(trip, scenario, group, this.store.rates()) : null;
  });

  /** Kept for the "Comparar opciones" buttons: true when the selection already has a comparison. */
  protected readonly group = computed(() => this.groupView()?.group);

  /** Comparisons still waiting for a choice; shown when nothing is selected so they are not forgotten. */
  protected readonly pendingGroups = computed(() => {
    const trip = this.trip();
    const scenario = this.store.activeScenario();
    if (!trip || !scenario) return [];
    return scenario.alternativeGroups.map((g) => describeGroup(trip, scenario, g, this.store.rates())).filter((v) => v.status === 'pending');
  });


  protected readonly destinationInfo = computed(() => {
    const d = this.state.selectedDestination();
    const scenario = this.store.activeScenario();
    if (!d || !scenario) return null;
    return {
      stays: scenario.stays.filter((s) => s.destinationId === d.id),
      items: scenario.items.filter((i) => i.destinationId === d.id).length,
    };
  });


}
