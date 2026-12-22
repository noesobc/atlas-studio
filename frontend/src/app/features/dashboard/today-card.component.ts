import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { addDays, diffDays, endsOnLaterDay, formatDate, formatTime, isBetween, ItineraryItem, rentalEventAsItem, rentalEvents, stayEventAsItem, stayEvents, today, viaLabel } from '@atlas/domain';
import { t } from '../../core/i18n/locale';
import { IconComponent, IconName } from '../../shared/icon.component';
import { TimePipe } from '../../shared/pipes';
import { itemIcon } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';

interface TodayRow {
  id: string;
  /** Departure, arrival or check-in/out time; empty for a day spent travelling. */
  time: string;
  title: string;
  icon: IconName;
  /** Already started. */
  past: boolean;
}

/** Shown rows; the rest are counted. */
const SHOWN = 4;

const timeNow = () => {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
};

/**
 * Home on phones, while the current trip is under way: today's plans and the
 * next one. Tapping it opens the calendar's agenda on today.
 */
@Component({
  selector: 'app-today-card',
  imports: [TranslocoPipe, RouterLink, IconComponent, TimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; }
    .today-card { display: grid; gap: 10px; padding: 16px; background: white; border: 1px solid var(--line); border-radius: 14px;
      box-shadow: 0 6px 18px #17324d0f; color: var(--ink); text-decoration: none; }
    .today-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 2px 8px; }
    .kicker { display: flex; align-items: center; gap: 6px; margin: 0; }
    .kicker .icon { width: 14px; height: 14px; }
    .today-head strong { grid-column: 1; font: 600 18px/1.3 var(--font-display); }
    .go { grid-row: 1 / span 2; grid-column: 2; width: 18px; height: 18px; color: var(--muted); }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
    li { display: grid; grid-template-columns: 52px 18px minmax(0, 1fr); align-items: center; gap: 8px; min-height: 30px; font-size: 14px; }
    li time { font-weight: 600; font-variant-numeric: tabular-nums; }
    li .icon { width: 16px; height: 16px; color: var(--teal-700); }
    li.past { color: var(--muted); }
    li.past .icon { color: var(--muted); }
    .more, .nothing { margin: 0; font-size: 13px; color: var(--muted); }
    .next { margin: 0; padding: 10px 12px; border-radius: 10px; background: #eef7f4; font-size: 14px; }
    .next b { display: block; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--teal-700); }
    /* The next plan, when it is in the list: marked there instead of repeated below. */
    li.next-row { background: #eef7f4; border-radius: 8px; margin: 0 -8px; padding: 0 8px; grid-template-columns: 52px 18px minmax(0, 1fr) auto; }
    li.next-row b { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--teal-700); }
  `,
  template: `
    @if (day(); as d) {
      <a class="today-card" [routerLink]="['/trips', d.tripId, 'calendar']" [queryParams]="{ view: 'agenda', date: d.date }" (click)="store.selectTrip(d.tripId)">
        <div class="today-head">
          <span class="kicker"><app-icon name="calendar" /> {{ 'home.today.title' | transloco }}</span>
          <strong>{{ 'studio.dayNumber' | transloco: { n: d.dayNumber } }}{{ d.place ? ' · ' + d.place : '' }}</strong>
          <app-icon name="chevron" class="go" />
        </div>
        @if (d.rows.length) {
          <ul>
            @for (r of d.rows.slice(0, shown); track r.id) {
              <li [class.past]="r.past" [class.next-row]="r.id === d.nextId">
                <time>{{ r.time ? (r.time | time) : '—' }}</time>
                <app-icon [name]="r.icon" />
                <span>{{ r.title }}</span>
                @if (r.id === d.nextId) {
                  <b>{{ 'home.today.next' | transloco }}</b>
                }
              </li>
            }
          </ul>
          @if (d.rows.length > shown) {
            <p class="more">{{ 'home.today.more' | transloco: { n: d.rows.length - shown } }}</p>
          }
        } @else {
          <p class="nothing">{{ 'home.today.nothing' | transloco }}</p>
        }
        @if (d.next; as next) {
          <p class="next"><b>{{ 'home.today.next' | transloco }}</b>{{ next }}</p>
        }
      </a>
    }
  `,
})
export class TodayCardComponent {
  protected readonly store = inject(AtlasStore);
  protected readonly shown = SHOWN;

  /** Today in the current trip, or null when today falls outside it. */
  protected readonly day = computed(() => {
    const trip = this.store.currentTrip();
    const scenario = this.store.activeScenario();
    const date = today();
    if (!trip || !scenario || !isBetween(date, trip.startDate, trip.endDate)) return null;
    const now = timeNow();

    const rows: TodayRow[] = [];
    for (const item of scenario.items) {
      const spans = endsOnLaterDay(item);
      if (item.date === date) rows.push(this.row(item, item.startTime ?? '', now));
      else if (spans && item.date! < date && item.endDate! > date) rows.push({ ...this.row(item, '', now), past: false });
      else if (spans && item.date! < date && item.endDate === date) rows.push(this.row(item, item.endTime ?? '', now));
    }
    for (const e of stayEvents(scenario, date)) rows.push({ ...this.row(stayEventAsItem(e), e.time, now), icon: 'hotel' });
    for (const e of rentalEvents(scenario, date)) rows.push({ ...this.row(rentalEventAsItem(e), e.time, now), icon: 'car' });
    rows.sort((a, b) => (a.time || '').localeCompare(b.time || ''));

    // The next plan: the first one still to come today, else the first on a later day.
    const later = rows.find((r) => r.time && r.time > now);
    // In the list shown, it is marked there; only a plan out of view is written below.
    const nextId = later && rows.indexOf(later) < SHOWN ? later.id : '';
    let next = later && !nextId ? `${formatTime(later.time)} · ${later.title}` : '';
    if (!later) {
      const upcoming = scenario.items
        .filter((i) => i.date && i.date > date)
        .sort((a, b) => `${a.date}${a.startTime ?? ''}`.localeCompare(`${b.date}${b.startTime ?? ''}`))[0];
      if (upcoming) {
        const when = upcoming.date === addDays(date, 1) ? t('home.today.tomorrow') : formatDate(upcoming.date!, { weekday: 'long', day: 'numeric', month: 'short' });
        next = `${when}${upcoming.startTime ? ' ' + formatTime(upcoming.startTime) : ''} · ${upcoming.title}`;
      }
    }

    return {
      tripId: trip.id,
      date,
      dayNumber: diffDays(trip.startDate, date) + 1,
      place: this.store.days().find((d) => d.date === date)?.destinationName ?? '',
      rows,
      next,
      nextId,
    };
  });

  private row(item: ItineraryItem, time: string, now: string): TodayRow {
    // A journey with stops says where it stops: "Madrid → Tokyo · via Zurich Airport".
    const via = viaLabel(item);
    return { id: item.id, time, title: via ? `${item.title} · ${via}` : item.title, icon: itemIcon(item), past: !!time && time <= now };
  }
}
