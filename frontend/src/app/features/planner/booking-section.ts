import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, Signal, signal } from '@angular/core';
import { AbstractControl, FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { CurrencyCode, formatMoney, ID, Reservation } from '@atlas/domain';
import { DialogService } from '../../shared/dialog/dialog.service';
import { IconComponent } from '../../shared/icon.component';
import { AtlasStore, BookingEdit } from '../../state/atlas.store';
import { DateFieldComponent } from '../../shared/date-field.component';

type PaymentGroup = FormGroup<{
  /** The saved payment it edits; empty for a new one. */
  id: FormControl<string>;
  concept: FormControl<string>;
  amount: FormControl<number>;
  dueDate: FormControl<string>;
  dueLabel: FormControl<string>;
  paid: FormControl<boolean>;
}>;

const cents = (n: number) => Math.round(n * 100) / 100;

/** What saving the form does with the booking. */
export type BookingChange = { kind: 'none' } | { kind: 'remove'; provider: string } | { kind: 'set'; booking: BookingEdit };

/**
 * The booking of a plan, stay or rental, edited inside its own form: "Already
 * booked?" and, when it is, the provider, the code, the confirmed amount and
 * the payments. The form saves the element first and then the booking
 * (`AtlasStore.saveBooking`), so a new element is stored before its booking.
 */
export class BookingEditor {
  /** The booking the element already has, if any. */
  readonly reservation: Reservation | undefined;
  readonly form;
  readonly payments;
  readonly values;
  /** Opened from "Booking and payments": the section starts open and in view. */
  readonly focus: boolean;

  constructor(
    private readonly fb: FormBuilder,
    store: AtlasStore,
    opts: {
      /** The element being edited (none for a new one). */
      targetId?: ID;
      /** Currency of a new booking: the one the price is entered in. */
      currency: Signal<CurrencyCode>;
      /** What a new booking costs (price × quantity, nights, days…), until the user changes it. */
      amount: Signal<number>;
      open?: boolean;
    },
  ) {
    this.reservation = opts.targetId ? store.reservationFor(opts.targetId) : undefined;
    this.focus = !!opts.open;
    this.newCurrency = opts.currency;
    const r = this.reservation;
    const saved = r ? store.currentTrip()!.payments.filter((p) => p.reservationId === r.id) : [];
    this.form = fb.nonNullable.group({
      booked: [!!r || !!opts.open],
      provider: [r?.provider ?? '', Validators.required],
      code: [r?.confirmationCode ?? ''],
      amount: [r ? r.amount.amount : opts.amount(), [Validators.required, Validators.min(0)]],
      payments: fb.array<PaymentGroup>(saved.map((p) => this.paymentGroup({ id: p.id, concept: p.concept, amount: p.amount.amount, dueDate: p.dueDate ?? '', dueLabel: p.dueLabel ?? '', paid: !!p.paidAt }))),
    });
    this.payments = this.form.controls.payments;
    this.values = signal(this.form.getRawValue());
    this.form.valueChanges.subscribe(() => this.values.set(this.form.getRawValue()));
    // A new booking's amount follows the element's price until the user changes it.
    if (!r) {
      this.suggested = opts.amount;
      this.followAmount();
    }
  }

  private readonly newCurrency: Signal<CurrencyCode>;
  private readonly suggested?: Signal<number>;

  /** Called by the form when its price changes. */
  followAmount(): void {
    if (!this.suggested || this.form.controls.amount.dirty) return;
    this.form.controls.amount.setValue(this.suggested(), { emitEvent: true });
  }

  /** The currency of the booking: the saved one, or the one the price is entered in. */
  currency(): CurrencyCode {
    return this.reservation?.amount.currency ?? this.newCurrency();
  }

  private paymentGroup(p: { id: string; concept: string; amount: number; dueDate: string; dueLabel: string; paid: boolean }): PaymentGroup {
    return this.fb.nonNullable.group({
      id: [p.id],
      concept: [p.concept, Validators.required],
      amount: [p.amount, [Validators.required, Validators.min(0.01)]],
      dueDate: [p.dueDate],
      dueLabel: [p.dueLabel],
      paid: [p.paid],
    });
  }

  /** A new payment for what is not covered yet. */
  addPayment(): void {
    const b = this.form.getRawValue();
    const covered = b.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    this.payments.push(this.paymentGroup({ id: '', concept: t('shared.booking.payment'), amount: cents(Math.max(0, (Number(b.amount) || 0) - covered)), dueDate: '', dueLabel: '', paid: false }));
    this.payments.markAsDirty();
  }

  removePayment(index: number): void {
    this.payments.removeAt(index);
    this.payments.markAsDirty();
  }

  /** Payments that add up to more than what was booked. */
  readonly paymentsExceed = computed(() => {
    const b = this.values();
    if (!b.booked) return null;
    const paid = cents(b.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0));
    const amount = Number(b.amount) || 0;
    if (paid <= amount) return null;
    const currency = this.currency();
    return { paid: formatMoney(paid, currency, { decimals: true }), amount: formatMoney(amount, currency, { decimals: true }) };
  });

  dirty(): boolean {
    return this.form.dirty;
  }

  /** Marks the fields to show their errors; false when the booking cannot be saved. */
  valid(): boolean {
    if (!this.form.controls.booked.value) return true;
    this.form.markAllAsTouched();
    return this.form.valid && !this.paymentsExceed();
  }

  /** Switched off on a booked element: saving deletes the booking record. */
  readonly removing = computed(() => !!this.reservation && !this.values().booked);

  change(): BookingChange {
    const b = this.form.getRawValue();
    if (!b.booked) return this.reservation ? { kind: 'remove', provider: this.reservation.provider } : { kind: 'none' };
    // Opened on an existing booking and left untouched: nothing to write.
    if (this.reservation && !this.form.dirty) return { kind: 'none' };
    const currency = this.currency();
    return {
      kind: 'set',
      booking: {
        provider: b.provider.trim(),
        confirmationCode: b.code.trim() || undefined,
        amount: { amount: cents(Number(b.amount) || 0), currency },
        payments: b.payments.map((p) => ({
          id: p.id || undefined,
          concept: p.concept.trim(),
          amount: { amount: cents(Number(p.amount) || 0), currency },
          dueDate: p.dueDate || undefined,
          dueLabel: p.dueLabel || undefined,
          paid: p.paid,
        })),
      },
    };
  }
}

/**
 * Switching "Already booked?" off deletes Atlas's record of the booking: the
 * form asks first, with the same words as everywhere else. It cannot cancel
 * anything with the provider.
 */
export function confirmRemoveBooking(dialogs: DialogService, provider: string): Promise<boolean> {
  return dialogs.confirm({
    title: t('shared.booking.deleteRecordTitle'),
    message: t('shared.booking.deleteRecordMessage', { provider }),
    confirmLabel: t('shared.booking.deleteRecord'),
    danger: true,
  });
}

/** The booking part of a plan, stay or rental form (see BookingEditor). */
@Component({
  selector: 'app-booking-section',
  imports: [DateFieldComponent, TranslocoPipe, ReactiveFormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    @let e = editor();
    <div class="booking-section" [formGroup]="e.form">
      <label class="switch-field">
        <input type="checkbox" role="switch" formControlName="booked" name="booked" />
        <span>
          <strong>{{ 'shared.itemForm.booking.toggle' | transloco }}</strong>
          @if (!e.values().booked) {
            <small>{{ 'shared.itemForm.booking.toggleHint' | transloco }}</small>
          }
        </span>
      </label>

      @if (e.removing()) {
        <p class="notice warning" role="status"><app-icon name="warning" /> {{ 'shared.itemForm.booking.willRemove' | transloco: { provider: e.reservation!.provider } }}</p>
      }

      @if (e.values().booked) {
        <div class="form-row">
          <label class="field">
            <span>{{ 'studio.alternatives.form.provider' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input formControlName="provider" name="provider" required [attr.cdk-focus-initial]="e.focus ? '' : null" autocomplete="off" [placeholder]="'shared.booking.providerPlaceholder' | transloco" [attr.aria-invalid]="showError(e.form.controls.provider)" />
            @if (showError(e.form.controls.provider)) {
              <span class="field-error">{{ 'shared.itemForm.booking.providerRequired' | transloco }}</span>
            }
          </label>
          <label class="field">{{ 'shared.booking.code' | transloco }}<input formControlName="code" name="code" autocomplete="off" /></label>
        </div>
        <label class="field">
          <span>{{ 'shared.booking.confirmedAmount' | transloco }} ({{ e.currency() }}) <span class="req" aria-hidden="true">*</span></span>
          <input type="number" min="0" step="0.01" formControlName="amount" name="bookingAmount" required autocomplete="off" inputmode="decimal" />
          @if (!e.reservation) {
            <small>{{ amountHint() | transloco }}</small>
          }
        </label>
        @if (e.reservation) {
          <p class="notice"><app-icon name="info" /> {{ 'shared.itemForm.booking.priceNote' | transloco }}</p>
        }

        <div class="subhead">
          <span>{{ 'shared.itemForm.booking.payments' | transloco }}</span>
          <button type="button" class="link-button" (click)="e.addPayment()"><app-icon name="plus" /> {{ 'shared.booking.addPayment' | transloco }}</button>
        </div>
        <div class="payment-edit-list" formArrayName="payments">
          @for (p of e.payments.controls; track p; let i = $index) {
            <fieldset class="payment-edit" [formGroupName]="i">
              <legend class="sr-only">{{ 'shared.itemForm.booking.payments' | transloco }} {{ i + 1 }}</legend>
              <label class="field concept">
                <span>{{ 'shared.booking.concept' | transloco }} <span class="req" aria-hidden="true">*</span></span>
                <input formControlName="concept" [name]="'concept-' + i" required autocomplete="off" />
              </label>
              <label class="field">
                <span>{{ 'shared.booking.amount' | transloco }} <span class="req" aria-hidden="true">*</span></span>
                <input type="number" min="0.01" step="0.01" formControlName="amount" [name]="'paymentAmount-' + i" required autocomplete="off" inputmode="decimal" />
              </label>
              <label class="field">{{ 'shared.booking.dueDate' | transloco }}<app-date-field formControlName="dueDate" [name]="'dueDate-' + i" /></label>
              <label class="paid-check"><input type="checkbox" formControlName="paid" [name]="'paid-' + i" /> {{ 'shared.itemForm.booking.paid' | transloco }}</label>
              <button type="button" class="icon-button plain" (click)="e.removePayment(i)" [attr.aria-label]="'shared.booking.deletePayment' | transloco"><app-icon name="trash" /></button>
            </fieldset>
          } @empty {
            <p class="notice"><app-icon name="info" /> {{ 'shared.itemForm.booking.noPayments' | transloco }}</p>
          }
        </div>
        @if (showPaymentError()) {
          <p class="field-error inline-error" role="alert">{{ 'shared.itemForm.booking.paymentInvalid' | transloco }}</p>
        }
        @if (e.paymentsExceed(); as x) {
          <p class="field-error inline-error" role="alert">{{ 'shared.itemForm.booking.paymentsExceed' | transloco: x }}</p>
        }
      }
    </div>
  `,
})
export class BookingSectionComponent {
  readonly editor = input.required<BookingEditor>();
  /** The form tried to save: every error shows. */
  readonly submitted = input(false);
  /** Explains where the suggested amount comes from (price × quantity, the nights, the days). */
  readonly amountHint = input('shared.itemForm.booking.amountHint');

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // Opened from "Booking and payments": bring the section into view. The dialog
    // itself puts the focus on the provider (cdk-focus-initial), so nothing takes it away.
    afterNextRender(() => {
      if (this.editor().focus) host.scrollIntoView({ block: 'start' });
    });
  }

  /** An error shows once the field was edited and left, or on saving; never for a field only focused. */
  protected showError(control: AbstractControl): boolean {
    return control.invalid && ((control.touched && control.dirty) || this.submitted());
  }

  protected showPaymentError(): boolean {
    return this.editor().payments.controls.some((p) => p.invalid && (this.submitted() || p.touched));
  }
}
