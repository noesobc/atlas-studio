import { TranslocoPipe } from '@jsverse/transloco';
import { StayOverlapNoticeComponent } from '../../shared/stay-overlap-notice.component';
import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { BudgetLine, currencyName, CATEGORY_LABELS, CATEGORY_ORDER, diffDays, ExpenseCategory, ItineraryItem, LINE_STATUS_LABELS, LineStatus } from '@atlas/domain';
import { IconName } from '../../shared/icon.component';
import { DialogService } from '../../shared/dialog/dialog.service';
import { CurrencyDialog } from './currency.dialog';
import { ClickOutsideDirective } from '../../shared/click-outside.directive';
import { MenuDirective } from '../../shared/menu.directive';
import { IconComponent } from '../../shared/icon.component';
import { DayPipe, MoneyPipe, RangePipe, PluralPipe, PctPipe } from '../../shared/pipes';
import { CATEGORY_ICONS, itemIcon } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';
import { Viewport } from '../../core/viewport';
import { PlannerActions } from '../planner/planner-actions.service';

const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  stay: '#d9be8d',
  transport: '#17324d',
  activity: '#18a999',
  food: '#87bccc',
  other: '#d9d9d0',
};

@Component({
  selector: 'app-budget-page',
  imports: [PctPipe, TranslocoPipe, PluralPipe, IconComponent, MoneyPipe, RangePipe, DayPipe, ClickOutsideDirective, MenuDirective, StayOverlapNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './budget.page.scss',
  templateUrl: './budget.page.html',
})
export class BudgetPage {
  protected readonly store = inject(AtlasStore);
  protected readonly planner = inject(PlannerActions);
  protected readonly mobile = inject(Viewport).mobile;
  /** "Euro", in the app's language and starting with a capital, for the currency card. */
  protected readonly currencyName = computed(() => {
    const code = this.store.currentTrip()?.currency;
    const name = code ? currencyName(code) : '';
    return name.charAt(0).toLocaleUpperCase() + name.slice(1);
  });
  private readonly dialogs = inject(DialogService);
  protected readonly categories = CATEGORY_ORDER;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly categoryIcons = CATEGORY_ICONS;
  protected readonly statusLabels = LINE_STATUS_LABELS;

  /** A category, or "undated" for the plans without a date (general expenses). */
  protected readonly categoryFilter = signal<ExpenseCategory | 'all' | 'undated'>('all');
  protected readonly statusFilter = signal<LineStatus | 'all'>('all');
  protected readonly query = signal('');
  protected readonly editingTarget = signal(false);
  private readonly targetInput = viewChild<ElementRef<HTMLInputElement>>('target');

  constructor() {
    // Editing the target puts the cursor in the field, ready to type.
    effect(() => {
      const input = this.targetInput()?.nativeElement;
      if (input) {
        input.focus();
        input.select();
      }
    });
  }
  protected readonly editingLimits = signal(false);
  protected readonly menuFor = signal<string | null>(null);

  protected readonly trip = this.store.currentTrip;
  protected readonly summary = this.store.summary;

  /** Some booking of this scenario has payments (all of them paid, when none is pending). */
  protected readonly hasPayments = computed(() => {
    const trip = this.trip();
    if (!trip) return false;
    const bookings = new Set(trip.reservations.filter((r) => r.scenarioId === trip.activeScenarioId).map((r) => r.id));
    return trip.payments.some((p) => bookings.has(p.reservationId));
  });

  protected readonly days = computed(() => {
    const t = this.trip()!;
    return diffDays(t.startDate, t.endDate) + 1;
  });

  protected readonly donut = computed(() => {
    const s = this.summary();
    if (!s || !s.total) return 'conic-gradient(#eeeae1 0 100%)';
    let acc = 0;
    const stops = CATEGORY_ORDER.map((c) => {
      const from = acc;
      acc += (s.byCategory[c] / s.total) * 100;
      return `${CATEGORY_COLORS[c]} ${from}% ${acc}%`;
    });
    return `conic-gradient(${stops.join(',')})`;
  });

  protected readonly categoryRows = computed(() => {
    const s = this.summary();
    const t = this.trip()!;
    if (!s) return [];
    return CATEGORY_ORDER.map((c) => {
      const value = s.byCategory[c];
      const limit = t.budget.categoryLimits[c];
      return {
        category: c,
        value,
        share: s.total ? Math.round((value / s.total) * 100) : 0,
        limit,
        over: limit !== undefined && value > limit,
      };
    });
  });

  protected readonly filteredLines = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.store
      .lines()
      .filter((l) => {
        const filter = this.categoryFilter();
        return filter === 'all' || (filter === 'undated' ? !l.date : l.category === filter);
      })
      .filter((l) => this.statusFilter() === 'all' || l.status === this.statusFilter())
      .filter((l) => !q || l.title.toLowerCase().includes(q));
  });



  protected openCurrency(): void {
    this.dialogs.open<boolean>(CurrencyDialog);
  }

  protected saveTarget(value: number): void {
    if (value >= 0) this.store.updateTripInfo(this.trip()!.id, { target: value });
    this.editingTarget.set(false);
  }

  protected setLimit(c: ExpenseCategory, raw: string): void {
    this.store.setCategoryLimit(c, raw === '' ? null : Number(raw));
  }

  /** A journey shows its means of transport (a car for a taxi, a plane for a flight), like the agenda; the rest their category. */
  protected lineIcon(line: BudgetLine): IconName {
    if (line.targetType === 'rental') return 'car';
    const item = line.targetType === 'item' ? this.store.activeScenario()?.items.find((i) => i.id === line.targetId) : undefined;
    return item?.type === 'transport' && line.category === 'transport' ? itemIcon(item) : this.categoryIcons[line.category];
  }

  /** A pending payment shows the icon of what it pays for, like its line (a bus, a plane, the stay). */
  protected paymentIcon(p: { reservation: { targetType: BudgetLine['targetType']; targetId: string }; category: BudgetLine['category'] }): IconName {
    return this.lineIcon({ targetType: p.reservation.targetType, targetId: p.reservation.targetId, category: p.category } as BudgetLine);
  }

  /** Booked line whose plan estimate drifted from the confirmed amount. */
  protected differs(line: BudgetLine): boolean {
    return Math.abs(line.estimateBase - line.totalBase) >= 1;
  }

  /** The plan of a line when it is of type "Other" (it can be converted into a stay). */
  /** The journey of a line when it is by car (it can be converted into a rental). */
  protected carItem(line: BudgetLine): ItineraryItem | undefined {
    if (line.targetType !== 'item') return undefined;
    const item = this.store.activeScenario()?.items.find((i) => i.id === line.targetId);
    return item?.type === 'transport' && item.transportMode === 'car' && item.date ? item : undefined;
  }

  protected otherItem(line: BudgetLine): ItineraryItem | undefined {
    if (line.targetType !== 'item') return undefined;
    const item = this.store.activeScenario()?.items.find((i) => i.id === line.targetId);
    // Only a plan with a day: a general expense (no date) is not a stay.
    return item?.type === 'other' && item.date ? item : undefined;
  }

  protected openLine(line: BudgetLine): void {
    const scenario = this.store.activeScenario()!;
    if (line.targetType === 'stay') {
      const stay = scenario.stays.find((s) => s.id === line.targetId);
      if (stay) this.planner.editStay({ stay });
    } else if (line.targetType === 'rental') {
      const rental = scenario.rentals?.find((r) => r.id === line.targetId);
      if (rental) this.planner.editRental({ rental });
    } else {
      const item = scenario.items.find((i) => i.id === line.targetId);
      // A plan without a date opens in the expense panel, like "Add expense".
      if (item) void (item.date ? this.planner.editItem({ item }) : this.planner.addExpense(item));
    }
  }

  protected removeLine(line: BudgetLine): void {
    const scenario = this.store.activeScenario()!;
    if (line.targetType === 'stay') {
      const stay = scenario.stays.find((s) => s.id === line.targetId);
      if (stay) void this.planner.deleteStay(stay);
    } else if (line.targetType === 'rental') {
      const rental = scenario.rentals?.find((r) => r.id === line.targetId);
      if (rental) void this.planner.deleteRental(rental);
    } else {
      const item = scenario.items.find((i) => i.id === line.targetId);
      if (item) void this.planner.deleteItem(item);
    }
  }
}
