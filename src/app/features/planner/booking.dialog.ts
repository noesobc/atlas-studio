import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { LINE_STATUS_LABELS } from '../../domain/budget';
import { CurrencyCode, ID, ReservationTargetType } from '../../domain/models';
import { CURRENCIES } from '../../domain/money';
import { DialogService } from '../../shared/dialog/dialog.service';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { DayPipe, MoneyPipe } from '../../shared/pipes';
import { CATEGORY_ICONS } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';

export interface BookingData {
  targetType: ReservationTargetType;
  targetId: ID;
}

/** Confirms a booking for a stay/item and manages its payments. */
@Component({
  selector: 'app-booking-dialog',
  imports: [ReactiveFormsModule, ModalComponent, IconComponent, MoneyPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    @if (line(); as l) {
      <app-modal [wide]="true" [eyebrow]="l.reservation ? 'RESERVA CONFIRMADA' : 'CONFIRMAR RESERVA'" [heading]="l.title" [subtitle]="scenarioName() + ' · ' + l.dateLabel">
        <div class="info-card">
          <span class="tile" [class]="l.category"><app-icon [name]="icons[l.category]" /></span>
          <div>
            <strong>{{ l.unit.amount | money: l.unit.currency : true }} × {{ l.quantityLabel }}</strong>
            <small>Estado: {{ statusLabels[l.status] }}</small>
          </div>
          <b>{{ l.total.amount | money: l.total.currency : true }}</b>
        </div>

        @if (l.reservation; as r) {
          <div class="subhead">
            <span>{{ r.provider }} @if (r.confirmationCode) { · {{ r.confirmationCode }} }</span>
            <span>{{ r.amount.amount | money: r.amount.currency : true }}</span>
          </div>
          <div class="payment-list">
            @for (p of payments(); track p.id) {
              <div class="payment-item">
                <span>{{ p.concept }}<small>{{ p.paidAt ? 'Pagado' : p.dueLabel || (p.dueDate ? 'Vence ' + (p.dueDate | day: 'full') : 'Sin fecha') }}</small></span>
                <b>{{ p.amount.amount | money: p.amount.currency : true }}</b>
                <button type="button" [class]="p.paidAt ? 'badge paid' : 'badge reserved'" (click)="store.markPaid(p.id, !p.paidAt)" [title]="p.paidAt ? 'Marcar como pendiente' : 'Marcar como pagado'">
                  {{ p.paidAt ? 'Pagado' : 'Pendiente' }}
                </button>
                <button type="button" class="icon-button plain" (click)="store.removePayment(p.id)" aria-label="Eliminar pago"><app-icon name="trash" /></button>
              </div>
            } @empty {
              <p class="notice"><app-icon name="info" /> Sin pagos registrados.</p>
            }
          </div>

          <form [formGroup]="paymentForm" (ngSubmit)="addPayment(r.id)">
            <div class="subhead">Añadir pago</div>
            <div class="form-row three">
              <label class="field">Concepto<input formControlName="concept" name="concept" autocomplete="off" /></label>
              <label class="field">Importe<input type="number" min="0" step="0.01" formControlName="amount" name="amount" autocomplete="off" inputmode="decimal" /></label>
              <label class="field">Vence<input type="date" formControlName="dueDate" name="dueDate" autocomplete="off" /></label>
            </div>
            <div class="form-actions">
              <button type="button" class="danger-button" (click)="removeRecord(r.id, r.provider)">Eliminar registro</button>
              <button type="submit" class="secondary-button" [disabled]="paymentForm.invalid">Añadir pago</button>
              <button type="button" class="primary-button" (click)="ref.close()">Listo</button>
            </div>
          </form>
        } @else {
          <form [formGroup]="form" (ngSubmit)="reserve()">
            <div class="form-row">
              <label class="field">Proveedor<input formControlName="provider" name="provider" autocomplete="off" placeholder="Ej. Booking, Vueling" /></label>
              <label class="field">Localizador <small>Opcional</small><input formControlName="code" name="code" autocomplete="off" /></label>
            </div>
            <div class="form-row wide-first">
              <label class="field">Importe confirmado<input type="number" min="0" step="0.01" formControlName="amount" name="amount" autocomplete="off" inputmode="decimal" /></label>
              <label class="field">
                Moneda
                <select formControlName="currency" name="currency">
                  @for (c of currencies; track c.code) {
                    <option [value]="c.code">{{ c.code }}</option>
                  }
                </select>
              </label>
            </div>
            <div class="form-row three">
              <label class="field">Pagado ahora<input type="number" min="0" step="0.01" formControlName="paidNow" name="paidNow" autocomplete="off" inputmode="decimal" /></label>
              <label class="field">Resto vence<input type="date" formControlName="dueDate" name="dueDate" autocomplete="off" /></label>
              <label class="field">o condición<input formControlName="dueLabel" name="dueLabel" autocomplete="off" placeholder="En destino" /></label>
            </div>
            <div class="form-actions">
              <button type="button" class="secondary-button" (click)="ref.close()">Cancelar</button>
              <button type="submit" class="primary-button"><app-icon name="check" /> Confirmar reserva</button>
            </div>
          </form>
        }
      </app-modal>
    }
  `,
})
export class BookingDialog implements DirtyAware {
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty || this.paymentForm.dirty;
  }

  protected readonly store = inject(AtlasStore);
  protected readonly ref = inject(DialogRef);
  protected readonly data = inject<BookingData>(DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  private readonly dialogs = inject(DialogService);
  protected readonly icons = CATEGORY_ICONS;
  protected readonly statusLabels = LINE_STATUS_LABELS;
  protected readonly currencies = CURRENCIES;

  protected readonly line = computed(() => this.store.lines().find((l) => l.targetId === this.data.targetId));
  protected readonly scenarioName = computed(() => this.store.activeScenario()?.name ?? '');
  protected readonly payments = computed(() => {
    const r = this.line()?.reservation;
    return r ? this.store.currentTrip()!.payments.filter((p) => p.reservationId === r.id) : [];
  });

  private readonly initial = this.line();

  protected readonly form = this.fb.nonNullable.group({
    provider: ['', Validators.required],
    code: [''],
    amount: [this.initial?.total.amount ?? 0, [Validators.required, Validators.min(0)]],
    currency: [(this.initial?.total.currency ?? 'EUR') as CurrencyCode],
    paidNow: [0, Validators.min(0)],
    dueDate: [''],
    dueLabel: [''],
  });

  protected readonly paymentForm = this.fb.nonNullable.group({
    concept: ['Pago', Validators.required],
    amount: [0, [Validators.required, Validators.min(0.01)]],
    dueDate: [''],
  });

  protected reserve(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const amount = Number(v.amount) || 0;
    const paid = Math.min(amount, Number(v.paidNow) || 0);
    const payments = [];
    if (paid > 0) payments.push({ concept: 'Pago inicial', amount: { amount: paid, currency: v.currency }, paid: true });
    if (amount - paid > 0)
      payments.push({ concept: paid > 0 ? 'Resto' : 'Pago', amount: { amount: amount - paid, currency: v.currency }, dueDate: v.dueDate || undefined, dueLabel: v.dueLabel || undefined, paid: false });
    this.store.reserve({
      targetType: this.data.targetType,
      targetId: this.data.targetId,
      provider: v.provider.trim(),
      confirmationCode: v.code.trim() || undefined,
      amount: { amount, currency: v.currency },
      alternativeId: this.store.activeScenario()?.alternativeGroups.find((g) => g.targetId === this.data.targetId)?.selectedAlternativeId,
      payments,
    });
    this.form.markAsPristine();
  }

  protected addPayment(reservationId: ID): void {
    if (this.paymentForm.invalid) return;
    const v = this.paymentForm.getRawValue();
    const currency = this.line()?.reservation?.amount.currency ?? 'EUR';
    this.store.addPayment(reservationId, { concept: v.concept, amount: { amount: Number(v.amount), currency }, dueDate: v.dueDate || undefined });
    this.paymentForm.reset({ concept: 'Pago', amount: 0, dueDate: '' });
  }

  /** Deletes Atlas's record of the booking. It cannot cancel anything with the provider. */
  protected async removeRecord(reservationId: ID, provider: string): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: '¿Eliminar el registro de esta reserva?',
      message: `Atlas solo borra su registro y sus pagos de tu planificación; no la anula con el proveedor. Si quieres cancelarla de verdad, hazlo directamente con ${provider}. El gasto volverá a figurar como estimado.`,
      confirmLabel: 'Eliminar registro',
      danger: true,
    });
    if (ok) this.store.removeReservation(reservationId);
  }
}
