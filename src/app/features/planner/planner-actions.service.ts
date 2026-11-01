import { plural } from '../../core/i18n/plural';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CATEGORY_LABELS, Destination, ID, ItineraryItem, Reservation, Scenario, Stay } from '../../domain/models';
import { convert, formatMoney } from '../../domain/money';
import { DialogService } from '../../shared/dialog/dialog.service';
import { AtlasStore } from '../../state/atlas.store';
import { BookingData, BookingDialog } from './booking.dialog';
import { DestinationFormData, DestinationFormDialog } from './destination-form.dialog';
import { ItemFormData, ItemFormDialog } from './item-form.dialog';
import { ScenarioFormData, ScenarioFormDialog } from './scenario-form.dialog';
import { StayFormData, StayFormDialog } from './stay-form.dialog';

/**
 * Opens planning dialogs and confirmations; shared by Studio, Calendar, Budget and Scenarios.
 * Anything that would drop a booking record asks with an explicitly labelled
 * "…y registro de reserva" button; the store refuses to do it otherwise. Atlas
 * never talks to providers, so the wording never promises a real cancellation.
 */
@Injectable({ providedIn: 'root' })
export class PlannerActions {
  private readonly dialogs = inject(DialogService);
  private readonly store = inject(AtlasStore);

  async editItem(data: ItemFormData = {}): Promise<ID | undefined> {
    return firstValueFrom(this.dialogs.open<ID, ItemFormData>(ItemFormDialog, data).closed);
  }

  /** Expense drawer from the budget page uses the same form. */
  async addExpense(): Promise<ID | undefined> {
    return firstValueFrom(this.dialogs.drawer<ID, ItemFormData>(ItemFormDialog, { type: 'other', drawer: true }).closed);
  }

  editStay(data: StayFormData = {}): void {
    this.dialogs.open<boolean, StayFormData>(StayFormDialog, data);
  }

  editDestination(destination?: Destination): void {
    this.dialogs.open<boolean, DestinationFormData>(DestinationFormDialog, { destination });
  }

  booking(targetType: BookingData['targetType'], targetId: ID): void {
    this.dialogs.open<void, BookingData>(BookingDialog, { targetType, targetId });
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
            title: `«${scenario.name}» tiene reservas registradas`,
            message: `Incluye ${plural(bookings.length, 'booking')} ${this.bookingSummary(bookings)}. Al eliminar el escenario se borrarán también sus registros y dejarán de contar en el presupuesto, también lo ya pagado. Atlas solo borra su registro y sus pagos de tu planificación; no la anula con el proveedor.`,
            confirmLabel: `Eliminar escenario y ${plural(bookings.length, 'bookingRecord')}`,
            danger: true,
          }
        : {
            title: `¿Eliminar «${scenario.name}»?`,
            message: 'Se borrarán su ruta, su itinerario y sus alternativas.',
            confirmLabel: 'Eliminar escenario',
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
        : { title: `¿Eliminar «${item.title}»?`, message: `Se quitará del itinerario y del presupuesto (${CATEGORY_LABELS[item.type]}).`, confirmLabel: 'Eliminar', danger: true },
    );
    if (ok) this.store.removeItem(item.id, { removeReservation: !!booking });
  }

  async deleteStay(stay: Stay): Promise<void> {
    const booking = this.store.reservationFor(stay.id);
    const ok = await this.dialogs.confirm(
      booking
        ? this.bookedTargetConfirm(stay.name, booking, 'estancia')
        : { title: `¿Eliminar «${stay.name}»?`, message: 'Se quitará la estancia y su coste del presupuesto.', confirmLabel: 'Eliminar', danger: true },
    );
    if (ok) this.store.removeStay(stay.id, { removeReservation: !!booking });
  }

  async deleteDestination(destination: Destination): Promise<void> {
    const stays = this.store.activeScenario()?.stays.filter((s) => s.destinationId === destination.id) ?? [];
    const bookings = stays.map((s) => this.store.reservationFor(s.id)).filter((r): r is Reservation => !!r);
    const ok = await this.dialogs.confirm(
      bookings.length
        ? {
            title: `${destination.name} tiene estancias reservadas`,
            message: `Quitar el destino elimina sus estancias, y ${plural(bookings.length, 'bookedStays')} ${this.bookingSummary(bookings)}; esos registros también se borrarán. Atlas solo borra su registro y sus pagos de tu planificación; no la anula con el proveedor. Los planes asociados se conservarán sin destino.`,
            confirmLabel: `Quitar destino y ${plural(bookings.length, 'bookingRecord')}`,
            danger: true,
          }
        : {
            title: `¿Quitar ${destination.name} de la ruta?`,
            message: 'También se eliminarán sus estancias. Los planes asociados se conservarán sin destino.',
            confirmLabel: 'Quitar destino',
            danger: true,
          },
    );
    if (ok) this.store.removeDestination(destination.id, { removeReservations: bookings.length > 0 });
  }

  private bookedTargetConfirm(title: string, booking: Reservation, what: 'plan' | 'estancia') {
    return {
      title: `«${title}» tiene una reserva registrada`,
      message: `Reservado con ${booking.provider} ${this.bookingSummary([booking])}. Al eliminarlo se borra también su registro de reserva y deja de contar en el presupuesto, incluido lo ya pagado. Atlas no anula reservas: si hace falta, cancélala directamente con ${booking.provider}.`,
      confirmLabel: `Eliminar ${what} y registro de reserva`,
      danger: true,
    };
  }

  /** "por €630 (€200 ya pagados)" */
  private bookingSummary(bookings: Reservation[]): string {
    const trip = this.store.currentTrip()!;
    const rates = this.store.rates();
    const ids = new Set(bookings.map((b) => b.id));
    const total = bookings.reduce((sum, b) => sum + convert(b.amount, trip.currency, rates), 0);
    const paid = trip.payments.filter((p) => ids.has(p.reservationId) && p.paidAt).reduce((sum, p) => sum + convert(p.amount, trip.currency, rates), 0);
    return `por ${formatMoney(total, trip.currency)}${paid > 0 ? ` (${formatMoney(paid, trip.currency)} ya pagados)` : ''}`;
  }
}
