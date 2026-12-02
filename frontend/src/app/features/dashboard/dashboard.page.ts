import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { diffDays, formatDate, ID, STATUS_LABELS, Task, today, Trip, tripCountries } from '@atlas/domain';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../shared/icon.component';
import { MoneyPipe, RangePipe, PluralPipe } from '../../shared/pipes';
import { TripMapComponent } from '../../map/trip-map.component';
import { EMPTY_COVER, routePreview } from '../../shared/ui-helpers';
import { LoadErrorComponent } from '../../shared/states/load-error.component';
import { SkeletonComponent } from '../../shared/states/skeleton.component';
import { AtlasStore } from '../../state/atlas.store';
import { TripActions } from '../trips/trip-actions.service';
import { TripCardComponent } from '../trips/trip-card.component';
import { Viewport } from '../../core/viewport';
import { TodayCardComponent } from './today-card.component';

@Component({
  selector: 'app-dashboard-page',
  imports: [TranslocoPipe, PluralPipe, RouterLink, IconComponent, MoneyPipe, RangePipe, TripCardComponent, TripMapComponent, SkeletonComponent, LoadErrorComponent, TodayCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
})
export class DashboardPage {
  protected readonly store = inject(AtlasStore);
  private readonly toast = inject(ToastService);
  protected readonly actions = inject(TripActions);
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly newTask = signal('');
  /** Phones: Home is where a trip is used from (today's card, links to its sections). */
  protected readonly mobile = inject(Viewport).mobile;

  /** Hero trip: the one being planned right now, or else the next upcoming one. */
  protected readonly next = computed(() => {
    const current = this.store.currentTrip();
    return current && this.store.statusOf(current) !== 'finished' ? current : this.store.nextTrip();
  });

  protected readonly nextScenario = computed(() => {
    const t = this.next();
    return t ? (t.scenarios.find((s) => s.id === t.activeScenarioId) ?? t.scenarios[0]) : null;
  });

  protected readonly nextSummary = computed(() => {
    const t = this.next();
    const s = this.nextScenario();
    return t && s ? this.store.summaryFor(t, s) : null;
  });

  protected readonly heroRoute = computed(() => {
    const t = this.next();
    return t ? routePreview(t) : { markers: [], route: [], fit: [] };
  });

  protected readonly countries = computed(() => {
    const t = this.next();
    return t ? tripCountries(t) : '';
  });

  protected readonly heroBackground = computed(() => {
    const t = this.next();
    return t && !t.coverImage ? EMPTY_COVER : null;
  });

  protected readonly countdown = computed(() => {
    const t = this.next();
    if (!t) return null;
    const days = diffDays(today(), t.startDate);
    const s = this.nextScenario();
    const firstTransport = s?.items
      .filter((i) => i.type === 'transport' && i.date)
      .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))[0];
    const weekday = formatDate(t.startDate, { weekday: 'long' });
    return {
      days,
      ongoing: days <= 0,
      date: formatDate(t.startDate, { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase(),
      detail: `${weekday.charAt(0).toUpperCase() + weekday.slice(1)}${firstTransport ? ' · ' + firstTransport.title : ''}`,
    };
  });

  /** Open tasks from all trips that have not finished, plus completed ones of the next trip. */
  protected readonly tasks = computed(() => {
    const active = this.store.trips().filter((t) => this.store.statusOf(t) !== 'finished');
    const rows = active.flatMap((trip) => trip.tasks.map((task) => ({ task, trip })));
    return rows.sort((a, b) => Number(a.task.done) - Number(b.task.done)).slice(0, 5);
  });

  protected readonly taskStats = computed(() => {
    const all = this.store
      .trips()
      .filter((t) => this.store.statusOf(t) !== 'finished')
      .flatMap((t) => t.tasks);
    return { done: all.filter((t) => t.done).length, total: all.length };
  });

  protected taskDue(due?: string): string {
    if (!due) return t('home.tasks.pending');
    const d = diffDays(today(), due);
    if (d < 0) return t('home.tasks.overdue');
    if (d <= 7) return t('home.tasks.thisWeek');
    return formatDate(due, { day: 'numeric', month: 'short' });
  }

  protected removeTask(trip: Trip, task: Task): void {
    this.store.removeTask(trip.id, task.id);
    this.toast.showWithAction(t('home.tasks.deleted', { title: task.title }), { label: t('shared.actions.undo'), run: () => this.store.restoreTrip(trip) });
  }

  protected addTask(tripId: ID): void {
    this.store.addTask(tripId, this.newTask());
    this.newTask.set('');
  }
}
