import { t } from '../../core/i18n/locale';
import { plural } from '../../core/i18n/plural';
import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { GeoResult } from '../../core/geocoding.service';
import {
  addDays,
  CurrencyCode,
  DEFAULT_DROPOFF,
  DEFAULT_PICKUP,
  enteredPrice,
  formatMoney,
  ID,
  ISODate,
  ItineraryItem,
  Place,
  Rental,
  rentalDays,
  RentalPriceMode,
  savedPrice,
} from '@atlas/domain';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { dialogFormId, ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { PlaceSearchComponent } from '../../shared/place-search.component';
import { AtlasStore } from '../../state/atlas.store';
import { TimePipe } from '../../shared/pipes';
import { DialogService } from '../../shared/dialog/dialog.service';
import { BookingEditor, BookingSectionComponent, confirmRemoveBooking } from './booking-section';
import { formContext } from './form-context';
import { destinationForDate, destinationLabels } from '../../shared/destination-visits';
import { DateFieldComponent } from '../../shared/date-field.component';
import { TimeFieldComponent } from '../../shared/time-field.component';

export interface RentalFormData {
  rental?: Rental;
  /** The stop a new rental starts at (the card it was added from). */
  destinationId?: ID;
  /** Pick-up day of a new rental. */
  pickupDate?: ISODate;
  /** A car journey to convert into this rental: it fills the form, and saving replaces it. */
  fromItem?: ItineraryItem;
  /** "Booking and payments": the form opens with its booking section open and in view. */
  booking?: boolean;
}

const plainPlace = (p: Place | undefined): Place | undefined => (p ? { name: p.name, lat: p.lat, lng: p.lng } : undefined);

/** The rental a car journey describes: its days and times, where it starts, and its price (as entered) for the whole rental. */
export function rentalFromItem(item: ItineraryItem, destination: ID, fallbackDate: ISODate): Omit<Rental, 'id'> {
  const pickupDate = item.date ?? fallbackDate;
  const dropoffDate = item.endDate && item.endDate > pickupDate ? item.endDate : pickupDate;
  const entered = enteredPrice(item.cost, item.costOriginal);
  return {
    destinationId: destination,
    name: item.title,
    pickup: plainPlace(item.origin ?? item.location),
    pickupDate,
    pickupTime: item.startTime,
    dropoffDate,
    dropoffTime: item.endTime,
    priceMode: 'total',
    price: { amount: Math.round(entered.amount * (item.quantity || 1) * 100) / 100, currency: entered.currency },
    notes: item.notes,
  };
}

/** Drop-off before pick-up (same day: by time, when both are set). */
function rentalOrder(group: AbstractControl): ValidationErrors | null {
  const a = group.get('pickupDate')?.value;
  const b = group.get('dropoffDate')?.value;
  if (!a || !b) return null;
  if (b < a) return { rentalOrder: true };
  const ta = group.get('pickupTime')?.value;
  const tb = group.get('dropoffTime')?.value;
  return b === a && ta && tb && tb <= ta ? { rentalOrder: true } : null;
}

/**
 * Adds or edits a car rental: what car, from which company, where and when it
 * is picked up and dropped off (the same place unless the user says otherwise),
 * and its price per day or for the whole rental. A centered dialog (a bottom
 * sheet on phones), like the other forms.
 */
@Component({
  selector: 'app-rental-form-dialog',
  imports: [DateFieldComponent, TimeFieldComponent, TimePipe, TranslocoPipe, ReactiveFormsModule, ModalComponent, IconComponent, PlaceSearchComponent, BookingSectionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <app-modal
      [eyebrow]="data.fromItem ? ('shared.convertToRental.eyebrow' | transloco) : data.rental ? ('shared.rentalForm.eyebrow.edit' | transloco) : context()"
      [heading]="data.rental ? data.rental.name : data.fromItem ? data.fromItem.title : ('shared.rentalForm.heading' | transloco)"
    >
      <form [id]="formId" [formGroup]="form" (ngSubmit)="save()">
        @if (data.fromItem; as item) {
          <p class="notice"><app-icon name="car" /> {{ (itemBooked ? 'shared.convertToRental.noteBooked' : 'shared.convertToRental.note') | transloco: { name: item.title } }}</p>
        }
        @if (!data.destinationId || data.rental || data.fromItem) {
          <label class="field">
            <span>{{ 'shared.rentalForm.destination' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <select formControlName="destinationId" name="destinationId" required>
              @for (d of scenario()?.destinations ?? []; track d.id) {
                <option [value]="d.id">{{ destinationLabels().get(d.id) ?? d.name }}</option>
              }
            </select>
          </label>
        }
        <!-- The car and its company share the row evenly: a company name is as long as a car's. -->
        <div class="form-row">
          <label class="field">
            <span>{{ 'shared.rentalForm.name' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input formControlName="name" name="name" required autocomplete="off" [placeholder]="'shared.rentalForm.namePlaceholder' | transloco" />
            @if (form.controls.name.touched && form.controls.name.invalid) {
              <span class="field-error">{{ 'shared.rentalForm.nameRequired' | transloco }}</span>
            }
          </label>
          <label class="field">{{ 'shared.rentalForm.provider' | transloco }}<input formControlName="provider" name="provider" autocomplete="off" [placeholder]="'shared.rentalForm.providerPlaceholder' | transloco" /></label>
        </div>

        <fieldset class="rental-end">
          <legend><app-icon name="car" /> {{ 'shared.rental.pickup' | transloco }}</legend>
          <div class="field">
            {{ 'shared.rentalForm.place' | transloco }}
            <app-place-search
              [label]="'shared.rentalForm.pickupPlaceLabel' | transloco"
              [placeholder]="'shared.rentalForm.placePlaceholder' | transloco"
              [value]="pickup()?.name ?? null"
              [clearLabel]="'shared.itemForm.removeLocation' | transloco"
              (picked)="pickup.set(toPlace($event))"
              (cleared)="pickup.set(null)"
            />
          </div>
          <div class="form-row">
            <label class="field"><span>{{ 'shared.rentalForm.day' | transloco }} <span class="req" aria-hidden="true">*</span></span><app-date-field formControlName="pickupDate" name="pickupDate" [required]="true" [min]="trip.startDate" [max]="trip.endDate" /></label>
            <label class="field">
              {{ 'shared.rentalForm.time' | transloco }} <small>{{ 'shared.stayForm.usualTime' | transloco: { time: (defaultPickup | time) } }}</small>
              <app-time-field formControlName="pickupTime" name="pickupTime" [suggested]="defaultPickup" />
            </label>
          </div>
        </fieldset>

        <fieldset class="rental-end">
          <legend><app-icon name="car" /> {{ 'shared.rental.dropoff' | transloco }}</legend>
          <label class="check-field">
            <input type="checkbox" [checked]="samePlace()" (change)="setSamePlace($any($event.target).checked)" name="samePlace" />
            {{ 'shared.rentalForm.samePlace' | transloco }}
          </label>
          @if (!samePlace()) {
            <div class="field">
              {{ 'shared.rentalForm.place' | transloco }}
              <app-place-search
                [label]="'shared.rentalForm.dropoffPlaceLabel' | transloco"
                [placeholder]="'shared.rentalForm.placePlaceholder' | transloco"
                [value]="dropoff()?.name ?? null"
                [clearLabel]="'shared.itemForm.removeLocation' | transloco"
                (picked)="dropoff.set(toPlace($event))"
                (cleared)="dropoff.set(null)"
              />
            </div>
          }
          <div class="form-row">
            <label class="field" [class.invalid]="showOrderError()"><span>{{ 'shared.rentalForm.day' | transloco }} <span class="req" aria-hidden="true">*</span></span><app-date-field formControlName="dropoffDate" name="dropoffDate" [required]="true" [min]="values().pickupDate || trip.startDate" [max]="dropoffMax" /></label>
            <label class="field">
              {{ 'shared.rentalForm.time' | transloco }} <small>{{ 'shared.stayForm.usualTime' | transloco: { time: (defaultDropoff | time) } }}</small>
              <app-time-field formControlName="dropoffTime" name="dropoffTime" [suggested]="defaultDropoff" />
            </label>
          </div>
          @if (showOrderError()) {
            <p class="field-error inline-error">{{ 'shared.rentalForm.dateOrder' | transloco }}</p>
          }
        </fieldset>

        <div class="form-row">
          <label class="field">
            {{ 'shared.rentalForm.priceMode' | transloco }}
            <select formControlName="priceMode" name="priceMode">
              <option value="day">{{ 'shared.rentalForm.priceModes.day' | transloco }}</option>
              <option value="total">{{ 'shared.rentalForm.priceModes.total' | transloco }}</option>
            </select>
          </label>
          <label class="field">{{ (values().priceMode === 'total' ? 'shared.rentalForm.priceTotal' : 'shared.rentalForm.pricePerDay') | transloco }}<input type="number" min="0" step="0.01" formControlName="price" name="price" autocomplete="off" inputmode="decimal" /></label>
          <label class="field">
            {{ 'shared.fields.currency' | transloco }}
            <select formControlName="currency" name="currency">
              @for (c of currencies(); track c.code) {
                <option [value]="c.code">{{ c.code }}</option>
              }
            </select>
          </label>
        </div>
        @if (conversion(); as c) {
          <p class="conversion-note" role="status"><app-icon name="coin" /> {{ 'shared.itemForm.conversion' | transloco: c }}</p>
        }
        <label class="field">{{ 'shared.fields.notes' | transloco }}<textarea formControlName="notes" name="notes" autocomplete="off" rows="2" [placeholder]="'shared.rentalForm.notesPlaceholder' | transloco"></textarea></label>
        <div class="drawer-total">
          <span>{{ quantity() }}</span><strong>{{ total() }}</strong>
        </div>
        <!-- A converted journey's booking moves to the rental (the note above says so). -->
        @if (!data.fromItem) {
          <app-booking-section [editor]="booking" [submitted]="submitted()" amountHint="shared.rentalForm.bookingAmountHint" />
        }
      </form>
      <div class="form-actions" modal-actions>
        <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
        <button type="submit" [attr.form]="formId" class="primary-button" [disabled]="!(scenario()?.destinations?.length)">{{ (data.rental ? 'shared.actions.saveChanges' : data.fromItem ? 'shared.convertToRental.action' : 'studio.route.addRental') | transloco }}</button>
      </div>
    </app-modal>
  `,
})
export class RentalFormDialog implements DirtyAware {
  protected readonly formId = dialogFormId('rental');

  protected readonly store = inject(AtlasStore);
  /** Each destination as lists show it: a city visited twice with its dates. */
  protected readonly destinationLabels = computed(() => { const sc = this.store.activeScenario(); return sc ? destinationLabels(sc, this.store.days()) : new Map<string, string>(); });
  protected readonly ref = inject(DialogRef);
  protected readonly data = inject<RentalFormData>(DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  private readonly dialogs = inject(DialogService);
  protected readonly scenario = this.store.activeScenario;
  protected readonly trip = this.store.currentTrip()!;
  protected readonly currencies = this.store.currencyOptions;
  protected readonly defaultPickup = DEFAULT_PICKUP;
  protected readonly defaultDropoff = DEFAULT_DROPOFF;
  /** A car can be returned the morning after the last day of the trip. */
  protected readonly dropoffMax = addDays(this.trip.endDate, 1);

  /** What the form starts from: the rental being edited, or the journey being converted. */
  private readonly source: Partial<Rental> | undefined =
    this.data.rental ??
    (this.data.fromItem
      ? rentalFromItem(this.data.fromItem, destinationForDate(this.scenario()!, this.store.days(), this.data.fromItem.destinationId, this.data.fromItem.date), this.trip.startDate)
      : undefined);
  protected readonly itemBooked = !!this.data.fromItem && !!this.store.reservationFor(this.data.fromItem.id);

  protected readonly pickup = signal<Place | null>(this.source?.pickup ?? null);
  protected readonly dropoff = signal<Place | null>(this.source?.dropoff ?? null);
  /** Returned where it was picked up (no drop-off place of its own). */
  protected readonly samePlace = signal(!this.source?.dropoff);

  private readonly firstPickup = this.data.pickupDate ?? this.dayOfDestination() ?? this.trip.startDate;

  protected readonly form = this.fb.nonNullable.group(
    {
      destinationId: [this.source?.destinationId ?? this.data.destinationId ?? this.scenario()?.destinations[0]?.id ?? '', Validators.required],
      name: [this.source?.name ?? '', Validators.required],
      provider: [this.source?.provider ?? ''],
      pickupDate: [this.source?.pickupDate ?? this.firstPickup, Validators.required],
      pickupTime: [this.source?.pickupTime ?? ''],
      dropoffDate: [this.source?.dropoffDate ?? this.defaultDropoffDate(), Validators.required],
      dropoffTime: [this.source?.dropoffTime ?? ''],
      priceMode: [(this.source?.priceMode ?? 'day') as RentalPriceMode],
      // An edited or converted rental shows the price as it was entered.
      price: [this.source?.price ? enteredPrice(this.source.price, this.source.priceOriginal).amount : 0, Validators.min(0)],
      currency: [(this.source?.price ? enteredPrice(this.source.price, this.source.priceOriginal).currency : this.trip.currency) as CurrencyCode],
      notes: [this.source?.notes ?? ''],
    },
    { validators: rentalOrder },
  );

  protected readonly values = signal(this.form.getRawValue());
  /** Above the heading of a new rental: the stop it is picked up at. */
  protected readonly context = computed(() => formContext(this.trip, this.scenario(), this.values().destinationId));
  /** Days as the budget counts them (24-hour blocks, or calendar days without times). */
  private readonly days = computed(() => {
    const v = this.values();
    if (!v.pickupDate || !v.dropoffDate || v.dropoffDate < v.pickupDate) return 1;
    const zone = this.scenario()?.destinations.find((d) => d.id === v.destinationId)?.timeZone;
    return rentalDays({ pickupDate: v.pickupDate, pickupTime: v.pickupTime || undefined, pickupZone: zone, dropoffDate: v.dropoffDate, dropoffTime: v.dropoffTime || undefined, dropoffZone: zone });
  });
  protected readonly quantity = computed(() => (this.values().priceMode === 'total' ? `${t('shared.rentalForm.priceModes.total')} · ${plural(this.days(), 'day')}` : plural(this.days(), 'day')));
  private readonly totalAmount = computed(() => {
    const v = this.values();
    const units = v.priceMode === 'total' ? 1 : this.days();
    return Math.round(units * (Number(v.price) || 0) * 100) / 100;
  });
  protected readonly total = computed(() => formatMoney(this.totalAmount(), this.values().currency, { decimals: true }));

  /** "Already booked?": the rental's booking and its payments. */
  protected readonly booking = new BookingEditor(this.fb, this.store, {
    targetId: this.data.rental?.id,
    currency: computed(() => this.values().currency),
    amount: this.totalAmount,
    open: this.data.booking,
  });
  protected readonly conversion = computed(() => {
    const v = this.values();
    if (v.currency === this.trip.currency) return null;
    const entered = { amount: Number(v.price) || 0, currency: v.currency };
    const rental = this.data.rental;
    const { price } = savedPrice(entered, undefined, rental && { price: rental.price, original: rental.priceOriginal }, this.trip.currency, this.store.rates());
    return { from: formatMoney(entered.amount, entered.currency, { decimals: true }), to: formatMoney(price.amount, price.currency, { decimals: true }) };
  });

  protected readonly submitted = signal(false);

  constructor() {
    this.form.valueChanges.subscribe(() => this.values.set(this.form.getRawValue()));
    this.form.valueChanges.subscribe(() => this.booking.followAmount());
  }

  isDirty(): boolean {
    return this.form.dirty || this.booking.dirty() || this.pickup() !== (this.source?.pickup ?? null) || this.dropoff() !== (this.source?.dropoff ?? null) || this.samePlace() !== !this.source?.dropoff;
  }

  /** First day at the destination the rental was added from. */
  private dayOfDestination(): ISODate | undefined {
    const id = this.data.destinationId;
    return id ? this.store.days().find((d) => d.destinationId === id)?.date : undefined;
  }

  /** Drop-off of a new rental: the last day at its destination (or the trip's), never before pick-up. */
  private defaultDropoffDate(): ISODate {
    const id = this.data.destinationId;
    const days = this.store.days();
    const last = id ? days.filter((d) => d.destinationId === id).at(-1)?.date : undefined;
    const end = last ?? this.trip.endDate;
    return end >= this.firstPickup ? end : this.firstPickup;
  }

  protected toPlace(r: GeoResult): Place {
    return { name: r.name, lat: r.lat, lng: r.lng };
  }

  protected setSamePlace(same: boolean): void {
    this.samePlace.set(same);
    if (same) this.dropoff.set(null);
  }

  protected showOrderError(): boolean {
    const c = this.form.controls;
    return !!this.form.errors?.['rentalOrder'] && (c.dropoffDate.touched || c.dropoffTime.touched || this.submitted());
  }

  protected async save(): Promise<void> {
    this.submitted.set(true);
    this.form.markAllAsTouched();
    const bookingValid = this.data.fromItem || this.booking.valid();
    if (this.form.invalid || !bookingValid) return;
    const change = this.data.fromItem ? ({ kind: 'none' } as const) : this.booking.change();
    if (change.kind === 'remove' && !(await confirmRemoveBooking(this.dialogs, change.provider))) return;
    const v = this.form.getRawValue();
    const rental: Omit<Rental, 'id'> = {
      destinationId: v.destinationId || undefined,
      name: v.name.trim(),
      provider: v.provider.trim() || undefined,
      pickup: this.pickup() ?? undefined,
      pickupDate: v.pickupDate,
      pickupTime: v.pickupTime || undefined,
      dropoff: this.samePlace() ? undefined : (this.dropoff() ?? undefined),
      dropoffDate: v.dropoffDate,
      dropoffTime: v.dropoffTime || undefined,
      priceMode: v.priceMode,
      // The price as entered; the store converts it and keeps this as the original.
      price: { amount: Number(v.price) || 0, currency: v.currency },
      priceOriginal: undefined,
      notes: v.notes.trim() || undefined,
    };
    if (this.data.fromItem) this.store.convertItemToRental(this.data.fromItem.id, rental);
    else {
      // The rental first, then its booking: a new rental is stored before what points at it.
      const id = this.store.saveRental({ id: this.data.rental?.id, ...rental });
      if (change.kind !== 'none') this.store.saveBooking('rental', id, change.kind === 'set' ? change.booking : null);
    }
    this.ref.close(true);
  }
}
