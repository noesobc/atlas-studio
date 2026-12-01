import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { CurrencyCode, ID, LINE_STATUS_LABELS, ReservationTargetType } from '@atlas/domain';
import { DialogService } from '../../shared/dialog/dialog.service';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { dialogFormId, ModalComponent } from '../../shared/dialog/modal.component';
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
  imports: [TranslocoPipe, ReactiveFormsModule, ModalComponent, IconComponent, MoneyPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    @if (line(); as l) {
      <app-modal [wide]="true" [eyebrow]="(l.reservation ? 'shared.booking.eyebrow.confirmed' : 'shared.booking.eyebrow.confirm') | transloco" [heading]="l.title" [subtitle]="scenarioName() + ' · ' + l.dateLabel">
        <div class="info-card">
          <span class="tile" [class]="l.category"><app-icon [name]="icons[l.category]" /></span>
          <div>
            <strong>{{ l.unit.amount | money: l.unit.currency : true }} × {{ l.quantityLabel }}</strong>
            <small>{{ 'shared.booking.status' | transloco: { status: statusLabels[l.status] } }}</small>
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
                <span>{{ p.concept }}<small>{{ p.paidAt ? ('shared.lineStatus.paid' | transloco) : p.dueLabel || (p.dueDate ? ('shared.booking.due' | transloco: { date: (p.dueDate | day: 'full') }) : ('shared.noDate' | transloco)) }}</small></span>
                <b>{{ p.amount.amount | money: p.amount.currency : true }}</b>
                <button type="button" [class]="p.paidAt ? 'badge paid' : 'badge reserved'" (click)="store.markPaid(p.id, !p.paidAt)" [title]="(p.paidAt ? 'shared.booking.markPending' : 'budget.payments.markPaid') | transloco">
                  {{ (p.paidAt ? 'shared.lineStatus.paid' : 'home.tasks.pending') | transloco }}
                </button>
                <button type="button" class="icon-button plain" (click)="store.removePayment(p.id)" [attr.aria-label]="'shared.booking.deletePayment' | transloco"><app-icon name="trash" /></button>
              </div>
            } @empty {
              <p class="notice"><app-icon name="info" /> {{ 'shared.booking.noPayments' | transloco }}</p>
            }
          </div>

          <form [id]="formId" [formGroup]="paymentForm" (ngSubmit)="addPayment(r.id)">
            <div class="subhead">{{ 'shared.booking.addPayment' | transloco }}</div>
            <div class="form-row three">
              <label class="field"><span>{{ 'shared.booking.concept' | transloco }} <span class="req" aria-hidden="true">*</span></span><input formControlName="concept" name="concept" required autocomplete="off" /></label>
              <label class="field"><span>{{ 'shared.booking.amount' | transloco }} <span class="req" aria-hidden="true">*</span></span><input type="number" min="0" step="0.01" formControlName="amount" name="amount" required autocomplete="off" inputmode="decimal" /></label>
              <label class="field">{{ 'shared.booking.dueDate' | transloco }}<input type="date" formControlName="dueDate" name="dueDate" autocomplete="off" /></label>
            </div>
          </form>
        } @else {
          <form [id]="formId" [formGroup]="form" (ngSubmit)="reserve()">
            <div class="form-row">
              <label class="field"><span>{{ 'studio.alternatives.form.provider' | transloco }} <span class="req" aria-hidden="true">*</span></span><input formControlName="provider" name="provider" required autocomplete="off" [placeholder]="'shared.booking.providerPlaceholder' | transloco" /></label>
              <label class="field">{{ 'shared.booking.code' | transloco }}<input formControlName="code" name="code" autocomplete="off" /></label>
            </div>
            <div class="form-row wide-first">
              <label class="field"><span>{{ 'shared.booking.confirmedAmount' | transloco }} <span class="req" aria-hidden="true">*</span></span><input type="number" min="0" step="0.01" formControlName="amount" name="amount" required autocomplete="off" inputmode="decimal" /></label>
              <label class="field">
                {{ 'shared.fields.currency' | transloco }}
                <select formControlName="currency" name="currency">
                  @for (c of currencies(); track c.code) {
                    <option [value]="c.code">{{ c.code }}</option>
                  }
                </select>
              </label>
            </div>
            <div class="form-row three">
              <label class="field">{{ 'shared.booking.paidNow' | transloco }}<input type="number" min="0" step="0.01" formControlName="paidNow" name="paidNow" autocomplete="off" inputmode="decimal" /></label>
              <label class="field">{{ 'shared.booking.restDue' | transloco }}<input type="date" formControlName="dueDate" name="dueDate" autocomplete="off" /></label>
              <label class="field">{{ 'shared.booking.orCondition' | transloco }}<input formControlName="dueLabel" name="dueLabel" autocomplete="off" [placeholder]="'shared.booking.conditionPlaceholder' | transloco" /></label>
            </div>
          </form>
        }

        <!-- In the dialog's footer: a block with one root element is what the slot takes. -->
        @if (l.reservation; as r) {
          <div class="form-actions" modal-actions>
            <button type="button" class="danger-button" (click)="removeRecord(r.id, r.provider)">{{ 'shared.booking.deleteRecord' | transloco }}</button>
            <button type="submit" [attr.form]="formId" class="secondary-button" [disabled]="paymentForm.invalid">{{ 'shared.booking.addPayment' | transloco }}</button>
            <button type="button" class="primary-button" (click)="ref.close()">{{ 'shared.actions.done' | transloco }}</button>
          </div>
        } @else {
          <div class="form-actions" modal-actions>
            <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
            <button type="submit" [attr.form]="formId" class="primary-button"><app-icon name="check" /> {{ 'budget.expenses.confirmBooking' | transloco }}</button>
          </div>
        }
      </app-modal>
    }
  `,
})
export class BookingDialog implements DirtyAware {
  /** Lets the actions, outside the form in the dialog's footer, submit it. */
  protected readonly formId = dialogFormId('booking');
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
  /** Built-in currencies, the ones the user added and any already in use. */
  protected readonly currencies = this.store.currencyOptions;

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
    concept: [t('shared.booking.payment'), Validators.required],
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
    if (paid > 0) payments.push({ concept: t('shared.booking.initialPayment'), amount: { amount: paid, currency: v.currency }, paid: true });
    if (amount - paid > 0)
      payments.push({ concept: t(paid > 0 ? 'shared.booking.balance' : 'shared.booking.payment'), amount: { amount: amount - paid, currency: v.currency }, dueDate: v.dueDate || undefined, dueLabel: v.dueLabel || undefined, paid: false });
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
    this.paymentForm.reset({ concept: t('shared.booking.payment'), amount: 0, dueDate: '' });
  }

  /** Deletes Atlas's record of the booking. It cannot cancel anything with the provider. */
  protected async removeRecord(reservationId: ID, provider: string): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: t('shared.booking.deleteRecordTitle'),
      message: t('shared.booking.deleteRecordMessage', { provider }),
      confirmLabel: t('shared.booking.deleteRecord'),
      danger: true,
    });
    if (ok) this.store.removeReservation(reservationId);
  }
}
