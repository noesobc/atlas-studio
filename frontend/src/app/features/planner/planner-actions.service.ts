import { t } from '../../core/i18n/locale';
import { plural } from '../../core/i18n/plural';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CATEGORY_LABELS, convert, Destination, formatMoney, ID, ItineraryItem, Rental, Reservation, ReservationTargetType, Scenario, Stay } from '@atlas/domain';
import { DialogService } from '../../shared/dialog/dialog.service';
import { AtlasStore } from '../../state/atlas.store';
import { DestinationFormData, DestinationFormDialog } from './destination-form.dialog';
import { ItemFormData, ItemFormDialog } from './item-form.dialog';
import { RentalFormData, RentalFormDialog } from './rental-form.dialog';
import { ScenarioFormData, ScenarioFormDialog } from './scenario-form.dialog';
import { StayFormData, StayFormDialog } from './stay-form.dialog';

/**
 * Opens planning dialogs and confirmations; shared by Studio, Calendar, Budget and Scenarios.
 * Anything that would drop a booking record asks with an explicitly labelled
 * "… and booking record" button; the store refuses to do it otherwise. Atlas
 * never talks to providers, so the wording never promises a real cancellation.
 */
@Injectable({ providedIn: 'root' })
export class PlannerActions {
  private readonly dialogs = inject(DialogService);
  private readonly store = inject(AtlasStore);

  async editItem(data: ItemFormData = {}): Promise<ID | undefined> {
    return firstValueFrom(this.dialogs.open<ID, ItemFormData>(ItemFormDialog, data).closed);
  }

  /**
   * Budget's "Add expense": a general expense (no day) in the short form,
   * centered like the other forms. Opening an expense without a date uses it too.
   */
  async addExpense(item?: ItineraryItem, booking = false): Promise<ID | undefined> {
    return firstValueFrom(this.dialogs.open<ID, ItemFormData>(ItemFormDialog, { item, type: 'other', general: true, booking }).closed);
  }

  editStay(data: StayFormData = {}): void {
    this.dialogs.open<boolean, StayFormData>(StayFormDialog, data);
  }

  /**
   * "Convert into a stay": the stay form, filled in from the plan. A plan with a
   * comparison asks first, because its options cannot become a stay's options.
   */
  async convertToStay(item: ItineraryItem): Promise<void> {
    const compared = this.store.activeScenario()?.alternativeGroups.some((g) => g.targetId === item.id);
    if (compared) {
      const ok = await this.dialogs.confirm({
        title: t('shared.convertToStay.confirmTitle', { name: item.title }),
        message: t('shared.convertToStay.confirmMessage'),
        confirmLabel: t('shared.convertToStay.confirm'),
      });
      if (!ok) return;
    }
    this.dialogs.open<boolean, StayFormData>(StayFormDialog, { fromItem: item });
  }

  editRental(data: RentalFormData = {}): void {
    this.dialogs.open<boolean, RentalFormData>(RentalFormDialog, data);
  }

  /**
   * "Convert into a car rental" (car journeys): the rental form, filled in from
   * the journey. A journey with a comparison asks first, as for stays.
   */
  async convertToRental(item: ItineraryItem): Promise<void> {
    const compared = this.store.activeScenario()?.alternativeGroups.some((g) => g.targetId === item.id);
    if (compared) {
      const ok = await this.dialogs.confirm({
        title: t('shared.convertToRental.confirmTitle', { name: item.title }),
        message: t('shared.convertToRental.confirmMessage'),
        confirmLabel: t('shared.convertToRental.confirm'),
      });
      if (!ok) return;
    }
    this.dialogs.open<boolean, RentalFormData>(RentalFormDialog, { fromItem: item });
  }

  editDestination(destination?: Destination): void {
    this.dialogs.open<boolean, DestinationFormData>(DestinationFormDialog, { destination });
  }

  /**
   * "Booking and payments" (or "Confirm booking"): the element's own form, with
   * its booking section open and in view. There is no separate booking dialog.
   */
  booking(targetType: ReservationTargetType, targetId: ID): void {
    const scenario = this.store.activeScenario();
    if (targetType === 'stay') {
      const stay = scenario?.stays.find((s) => s.id === targetId);
      if (stay) this.editStay({ stay, booking: true });
    } else if (targetType === 'rental') {
      const rental = scenario?.rentals?.find((r) => r.id === targetId);
      if (rental) this.editRental({ rental, booking: true });
    } else {
      const item = scenario?.items.find((i) => i.id === targetId);
      // A general expense (no day) opens in its short form, like everywhere else.
      if (item) void (item.date ? this.editItem({ item, booking: true }) : this.addExpense(item, true));
    }
  }

  newScenario(duplicateOf?: ID): void {
    this.dialogs.open<boolean, ScenarioFormData>(ScenarioFormDialog, { duplicateOf });
  }

  renameScenario(scenario: Scenario): void {
    this.dialogs.open<boolean, ScenarioFormData>(ScenarioFormDialog, { scenario });
  }

  async deleteScenario(scenario: Scenario): Promise<void> {
    const trip = this.store.currentTrip()!;
    const bookings = trip.reservations.filter((r) => r.scenarioId === scenario.id);
    const ok = await this.dialogs.confirm(
      bookings.length
        ? {
            title: t('shared.confirmDelete.scenarioWithBookings.title', { name: scenario.name }),
            message: t('shared.confirmDelete.scenarioWithBookings.message', { bookings: plural(bookings.length, 'booking'), summary: this.bookingSummary(bookings) }),
            confirmLabel: t('shared.confirmDelete.scenarioWithBookings.confirm', { records: plural(bookings.length, 'bookingRecord') }),
            danger: true,
          }
        : {
            title: t('shared.confirmDelete.named', { name: scenario.name }),
            message: t('shared.confirmDelete.scenario.message'),
            confirmLabel: t('shared.confirmDelete.scenario.confirm'),
            danger: true,
          },
    );
    if (ok) this.store.deleteScenario(scenario.id, { removeReservations: bookings.length > 0 });
  }

  async deleteItem(item: ItineraryItem): Promise<void> {
    const booking = this.store.reservationFor(item.id);
    const ok = await this.dialogs.confirm(
      booking
        ? this.bookedTargetConfirm(item.title, booking, 'plan')
        : { title: t('shared.confirmDelete.named', { name: item.title }), message: t('shared.confirmDelete.item.message', { category: CATEGORY_LABELS[item.type] }), confirmLabel: t('shared.actions.delete'), danger: true },
    );
    if (ok) this.store.removeItem(item.id, { removeReservation: !!booking });
  }

  async deleteStay(stay: Stay): Promise<void> {
    const booking = this.store.reservationFor(stay.id);
    const ok = await this.dialogs.confirm(
      booking
        ? this.bookedTargetConfirm(stay.name, booking, 'stay')
        : { title: t('shared.confirmDelete.named', { name: stay.name }), message: t('shared.confirmDelete.stay.message'), confirmLabel: t('shared.actions.delete'), danger: true },
    );
    if (ok) this.store.removeStay(stay.id, { removeReservation: !!booking });
  }

  async deleteRental(rental: Rental): Promise<void> {
    const booking = this.store.reservationFor(rental.id);
    const ok = await this.dialogs.confirm(
      booking
        ? this.bookedTargetConfirm(rental.name, booking, 'rental')
        : { title: t('shared.confirmDelete.named', { name: rental.name }), message: t('shared.confirmDelete.rental.message'), confirmLabel: t('shared.actions.delete'), danger: true },
    );
    if (ok) this.store.removeRental(rental.id, { removeReservation: !!booking });
  }

  async deleteDestination(destination: Destination): Promise<void> {
    const stays = this.store.activeScenario()?.stays.filter((s) => s.destinationId === destination.id) ?? [];
    const bookings = stays.map((s) => this.store.reservationFor(s.id)).filter((r): r is Reservation => !!r);
    const ok = await this.dialogs.confirm(
      bookings.length
        ? {
            title: t('shared.confirmDelete.destinationWithBookings.title', { name: destination.name }),
            message: t('shared.confirmDelete.destinationWithBookings.message', { booked: plural(bookings.length, 'bookedStays'), summary: this.bookingSummary(bookings) }),
            confirmLabel: t('shared.confirmDelete.destinationWithBookings.confirm', { records: plural(bookings.length, 'bookingRecord') }),
            danger: true,
          }
        : {
            title: t('shared.confirmDelete.destination.title', { name: destination.name }),
            message: t('shared.confirmDelete.destination.message'),
            confirmLabel: t('shared.confirmDelete.destination.confirm'),
            danger: true,
          },
    );
    if (ok) this.store.removeDestination(destination.id, { removeReservations: bookings.length > 0 });
  }

  private bookedTargetConfirm(title: string, booking: Reservation, what: 'plan' | 'stay' | 'rental') {
    return {
      title: t('shared.confirmDelete.booked.title', { name: title }),
      message: t('shared.confirmDelete.booked.message', { provider: booking.provider, summary: this.bookingSummary([booking]) }),
      confirmLabel: t(`shared.confirmDelete.booked.confirm.${what}`),
      danger: true,
    };
  }

  /** "for €630 (€200 already paid)" */
  private bookingSummary(bookings: Reservation[]): string {
    const trip = this.store.currentTrip()!;
    const rates = this.store.rates();
    const ids = new Set(bookings.map((b) => b.id));
    const total = bookings.reduce((sum, b) => sum + convert(b.amount, trip.currency, rates), 0);
    const paid = trip.payments.filter((p) => ids.has(p.reservationId) && p.paidAt).reduce((sum, p) => sum + convert(p.amount, trip.currency, rates), 0);
    const amount = formatMoney(total, trip.currency);
    return paid > 0 ? t('shared.confirmDelete.summaryPaid', { amount, paid: formatMoney(paid, trip.currency) }) : t('shared.confirmDelete.summary', { amount });
  }
}
