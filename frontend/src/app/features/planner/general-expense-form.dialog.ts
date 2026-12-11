import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { CATEGORY_LABELS, CATEGORY_ORDER, CurrencyCode, enteredPrice, ExpenseCategory, formatMoney, ID, itemCategory, ItineraryItem, savedPrice, typeForCategory } from '@atlas/domain';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { dialogFormId, ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { AtlasStore } from '../../state/atlas.store';

export interface GeneralExpenseFormData {
  /** The general expense being edited; a new one otherwise. */
  item?: ItineraryItem;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * A general expense: a cost of the trip with no day (travel insurance, an
 * eSIM, a city tax…). Concept, category, price and quantity; it is saved as a
 * plan without a date, which counts only in the budget.
 */
@Component({
  selector: 'app-general-expense-form-dialog',
  imports: [TranslocoPipe, ReactiveFormsModule, ModalComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <app-modal
      [eyebrow]="(data.item ? 'shared.generalExpense.eyebrow.edit' : 'shared.generalExpense.eyebrow.new') | transloco"
      [heading]="data.item ? data.item.title : ('shared.generalExpense.heading' | transloco)"
    >
      <form [id]="formId" [formGroup]="form" (ngSubmit)="save()" novalidate>
        <p class="notice"><app-icon name="info" /> {{ 'shared.generalExpense.hint' | transloco }}</p>
        <div class="form-row wide-first">
          <label class="field">
            <span>{{ 'shared.generalExpense.concept' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input formControlName="title" name="title" required autocomplete="off" [placeholder]="'shared.generalExpense.conceptPlaceholder' | transloco" [attr.aria-invalid]="showTitleError()" />
            @if (showTitleError()) {
              <span class="field-error">{{ 'shared.generalExpense.conceptRequired' | transloco }}</span>
            }
          </label>
          <label class="field">
            {{ 'shared.generalExpense.category' | transloco }}
            <select formControlName="category" name="category">
              @for (c of categories; track c) {
                <option [value]="c">{{ categoryLabels[c] }}</option>
              }
            </select>
          </label>
        </div>
        <div class="form-row three">
          <label class="field">{{ 'shared.itemForm.unitPrice' | transloco }}<input type="number" min="0" step="0.01" formControlName="amount" name="amount" autocomplete="off" inputmode="decimal" /></label>
          <label class="field">
            {{ 'shared.fields.currency' | transloco }}
            <select formControlName="currency" name="currency">
              @for (c of currencies(); track c.code) {
                <option [value]="c.code">{{ c.code }}</option>
              }
            </select>
          </label>
          <label class="field">{{ 'shared.generalExpense.quantity' | transloco }}<input type="number" min="1" step="1" formControlName="quantity" name="quantity" autocomplete="off" inputmode="numeric" /></label>
        </div>
        @if (conversion(); as c) {
          <!-- A price in another currency is saved in the trip's: the equivalent, before saving. -->
          <p class="conversion-note" role="status"><app-icon name="coin" /> {{ 'shared.itemForm.conversion' | transloco: c }}</p>
        }
        <label class="field">{{ 'shared.fields.notes' | transloco }}<textarea formControlName="notes" name="notes" autocomplete="off" rows="2"></textarea></label>
        @if (bookingNote) {
          <p class="notice"><app-icon name="ticket" /> {{ bookingNote }}</p>
        }
        <div class="drawer-total">
          <span>{{ 'shared.itemForm.total' | transloco }}</span><strong>{{ total() }}</strong>
        </div>
      </form>
      <div class="form-actions" modal-actions>
        <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
        <button type="submit" [attr.form]="formId" class="primary-button">{{ (data.item ? 'shared.actions.saveChanges' : 'shared.actions.add') | transloco }}</button>
      </div>
    </app-modal>
  `,
})
export class GeneralExpenseFormDialog implements DirtyAware {
  /** Lets the actions, outside the form in the dialog's footer, submit it. */
  protected readonly formId = dialogFormId('general-expense');
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty;
  }

  protected readonly store = inject(AtlasStore);
  protected readonly ref = inject<DialogRef<ID>>(DialogRef);
  protected readonly data = inject<GeneralExpenseFormData>(DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly categories = CATEGORY_ORDER;
  protected readonly categoryLabels = CATEGORY_LABELS;
  /** Built-in currencies, the ones the user added and any already in use. */
  protected readonly currencies = this.store.currencyOptions;
  private readonly trip = this.store.currentTrip()!;
  private readonly submitted = signal(false);

  protected readonly form = this.fb.nonNullable.group({
    title: [this.data.item?.title ?? '', Validators.required],
    category: [(this.data.item ? itemCategory(this.data.item) : 'other') as ExpenseCategory],
    // A converted price shows as it was entered, to correct it.
    amount: [this.data.item ? enteredPrice(this.data.item.cost, this.data.item.costOriginal).amount : 0, [Validators.min(0)]],
    currency: [(this.data.item ? enteredPrice(this.data.item.cost, this.data.item.costOriginal).currency : this.trip.currency) as CurrencyCode],
    // One by default: a general expense is usually a single purchase (insurance for everyone, one eSIM).
    quantity: [this.data.item?.quantity ?? 1, [Validators.min(1)]],
    notes: [this.data.item?.notes ?? ''],
  });

  private readonly values = signal(this.form.getRawValue());
  protected readonly total = computed(() => {
    const v = this.values();
    return formatMoney(cents((Number(v.amount) || 0) * (Number(v.quantity) || 1)), v.currency, { decimals: true });
  });

  /** "25 € ≈ 27 US$ when saved", as saving will store it (an unchanged price keeps its rate). */
  protected readonly conversion = computed(() => {
    const v = this.values();
    if (v.currency === this.trip.currency) return null;
    const entered = { amount: Number(v.amount) || 0, currency: v.currency };
    const item = this.data.item;
    const { price } = savedPrice(entered, undefined, item && { price: item.cost, original: item.costOriginal }, this.trip.currency, this.store.rates());
    return { from: formatMoney(entered.amount, entered.currency, { decimals: true }), to: formatMoney(price.amount, price.currency, { decimals: true }) };
  });

  /** A booked expense: editing the price only changes the estimate, never the confirmed amount. */
  protected get bookingNote(): string {
    const id = this.data.item?.id;
    const booking = id ? this.store.reservationFor(id) : undefined;
    return booking ? t('shared.itemForm.bookingNote', { provider: booking.provider, amount: formatMoney(booking.amount.amount, booking.amount.currency) }) : '';
  }

  constructor() {
    this.form.valueChanges.subscribe(() => this.values.set(this.form.getRawValue()));
  }

  /** Shown once the field was left, or after trying to save; never just for opening the form. */
  protected showTitleError(): boolean {
    const c = this.form.controls.title;
    return c.invalid && (c.touched || this.submitted());
  }

  protected save(): void {
    this.submitted.set(true);
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      queueMicrotask(() => this.host.nativeElement.querySelector<HTMLElement>('input.ng-invalid')?.focus());
      return;
    }
    const v = this.form.getRawValue();
    const type = typeForCategory(v.category);
    const id = this.store.saveItem({
      ...this.data.item,
      id: this.data.item?.id,
      type,
      category: v.category,
      transportMode: type === 'transport' ? this.data.item?.transportMode : undefined,
      title: v.title.trim(),
      // No day, so no times: it counts only in the budget.
      date: undefined,
      startTime: undefined,
      endTime: undefined,
      endDate: undefined,
      // The price as entered; the store converts it to the trip's currency and keeps this as the original.
      cost: { amount: Number(v.amount) || 0, currency: v.currency },
      costOriginal: undefined,
      quantity: Math.max(1, Math.floor(Number(v.quantity) || 1)),
      notes: v.notes.trim() || undefined,
    });
    this.ref.close(id);
  }
}
