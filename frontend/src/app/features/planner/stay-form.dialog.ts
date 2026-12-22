import { t } from '../../core/i18n/locale';
import { plural } from '../../core/i18n/plural';
import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { GeoResult } from '../../core/geocoding.service';
import { CurrencyCode, DEFAULT_CHECK_IN, DEFAULT_CHECK_OUT, addDays, diffDays, enteredPrice, formatMoney, GeoPoint, ID, ISODate, ItineraryItem, savedPrice, Stay, StayPriceMode, stayRooms, stayUnits } from '@atlas/domain';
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

export interface StayFormData {
  stay?: Stay;
  destinationId?: ID;
  /** Check-in day of a new stay (e.g. the day chosen in the agenda). */
  checkIn?: ISODate;
  /** A plan to convert into this stay: it fills the form, and saving replaces it. */
  fromItem?: ItineraryItem;
  /** "Booking and payments": the form opens with its booking section open and in view. */
  booking?: boolean;
}

/** The stay a plan describes: its dates and times, place, and total price (as entered) for the whole stay. */
function stayFromItem(item: ItineraryItem, destination: ID, fallbackDate: ISODate): Omit<Stay, 'id'> {
  const checkIn = item.date ?? fallbackDate;
  const checkOut = item.endDate && item.endDate > checkIn ? item.endDate : addDays(checkIn, 1);
  const entered = enteredPrice(item.cost, item.costOriginal);
  return {
    destinationId: destination,
    name: item.title,
    checkIn,
    checkOut,
    checkInTime: item.startTime,
    checkOutTime: item.endDate ? item.endTime : undefined,
    nightlyRate: { amount: Math.round(entered.amount * (item.quantity || 1) * 100) / 100, currency: entered.currency },
    priceMode: 'total',
    rooms: 1,
    location: item.location ? { lat: item.location.lat, lng: item.location.lng } : undefined,
    notes: item.notes,
  };
}

function stayDates(group: AbstractControl): ValidationErrors | null {
  const a = group.get('checkIn')?.value;
  const b = group.get('checkOut')?.value;
  return a && b && b <= a ? { stayDates: true } : null;
}

@Component({
  selector: 'app-stay-form-dialog',
  imports: [DateFieldComponent, TimeFieldComponent, TimePipe, TranslocoPipe, ReactiveFormsModule, ModalComponent, IconComponent, PlaceSearchComponent, BookingSectionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <app-modal [eyebrow]="data.fromItem ? ('shared.convertToStay.eyebrow' | transloco) : data.stay ? ('shared.stayForm.eyebrow.edit' | transloco) : context()" [heading]="data.stay ? data.stay.name : data.fromItem ? data.fromItem.title : ('shared.stayForm.heading' | transloco)">
      <form [id]="formId" [formGroup]="form" (ngSubmit)="save()">
        @if (data.fromItem; as item) {
          <p class="notice"><app-icon name="hotel" /> {{ (itemBooked ? 'shared.convertToStay.noteBooked' : 'shared.convertToStay.note') | transloco: { name: item.title } }}</p>
        }
        <label class="field">
          <span>{{ 'shared.itemForm.destination' | transloco }} <span class="req" aria-hidden="true">*</span></span>
          <select formControlName="destinationId" name="destinationId" required>
            @for (d of scenario()?.destinations ?? []; track d.id) {
              <option [value]="d.id">{{ destinationLabels().get(d.id) ?? d.name }}</option>
            }
          </select>
        </label>
        <label class="field">
          <span>{{ 'shared.stayForm.name' | transloco }} <span class="req" aria-hidden="true">*</span></span>
          <input formControlName="name" name="name" required autocomplete="off" [placeholder]="'shared.stayForm.namePlaceholder' | transloco" />
          @if (form.controls.name.touched && form.controls.name.invalid) {
            <span class="field-error">{{ 'shared.stayForm.nameRequired' | transloco }}</span>
          }
        </label>
        <div class="form-row">
          <label class="field"><span>{{ 'shared.stayForm.checkInDate' | transloco }} <span class="req" aria-hidden="true">*</span></span><app-date-field formControlName="checkIn" name="checkIn" [required]="true" [min]="trip.startDate" [max]="trip.endDate" /></label>
          <label class="field" [class.invalid]="showDateError()"><span>{{ 'shared.stayForm.checkOutDate' | transloco }} <span class="req" aria-hidden="true">*</span></span><app-date-field formControlName="checkOut" name="checkOut" [required]="true" [min]="trip.startDate" [max]="checkOutMax" /></label>
        </div>
        <div class="form-row">
          <label class="field">
            {{ 'shared.stayForm.checkInTime' | transloco }} <small>{{ 'shared.stayForm.usualTime' | transloco: { time: (defaultIn | time) } }}</small>
            <app-time-field formControlName="checkInTime" name="checkInTime" [suggested]="defaultIn" />
          </label>
          <label class="field">
            {{ 'shared.stayForm.checkOutTime' | transloco }} <small>{{ 'shared.stayForm.usualTime' | transloco: { time: (defaultOut | time) } }}</small>
            <app-time-field formControlName="checkOutTime" name="checkOutTime" [suggested]="defaultOut" />
          </label>
        </div>
        @if (showDateError()) {
          <p class="field-error inline-error">{{ 'shared.stayForm.dateOrder' | transloco }}</p>
        }
        <div class="form-row">
          <label class="field">
            {{ 'shared.stayForm.priceMode' | transloco }}
            <select formControlName="priceMode" name="priceMode">
              <option value="night">{{ 'shared.stayForm.priceModes.night' | transloco }}</option>
              <option value="total">{{ 'shared.stayForm.priceModes.total' | transloco }}</option>
            </select>
          </label>
          <!-- A total is the price of the whole stay: no rooms to multiply. -->
          @if (values().priceMode === 'night') {
            <label class="field">{{ 'shared.stayForm.rooms' | transloco }}<input type="number" min="1" max="999" step="1" formControlName="rooms" name="rooms" autocomplete="off" inputmode="numeric" /></label>
          }
        </div>
        <div class="form-row wide-first">
          <label class="field">{{ (values().priceMode === 'total' ? 'shared.stayForm.priceTotal' : 'shared.stayForm.pricePerNight') | transloco }}<input type="number" min="0" step="0.01" formControlName="rate" name="rate" autocomplete="off" inputmode="decimal" /></label>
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
          <!-- A price in another currency is saved in the trip's: the equivalent, before saving. -->
          <p class="conversion-note" role="status"><app-icon name="coin" /> {{ 'shared.itemForm.conversion' | transloco: c }}</p>
        }
        <div class="field">
          {{ 'shared.stayForm.location' | transloco }}
          <app-place-search [label]="'shared.stayForm.locationLabel' | transloco" [placeholder]="'shared.stayForm.locationPlaceholder' | transloco" (picked)="pick($event)" />
          @if (location(); as l) {
            <small class="location-chip"><app-icon name="pin" /> {{ l.lat.toFixed(4) }}, {{ l.lng.toFixed(4) }}
              <button type="button" (click)="location.set(null)" [attr.aria-label]="'shared.itemForm.removeLocation' | transloco"><app-icon name="close" /></button>
            </small>
          }
        </div>
        <label class="field">{{ 'shared.fields.notes' | transloco }}<textarea formControlName="notes" name="notes" autocomplete="off" rows="2"></textarea></label>
        <div class="drawer-total">
          <span>{{ quantity() }}</span><strong>{{ total() }}</strong>
        </div>
        <!-- A converted plan's booking moves to the stay (the note above says so). -->
        @if (!data.fromItem) {
          <app-booking-section [editor]="booking" [submitted]="submitted()" [amountHint]="values().priceMode === 'total' ? 'shared.stayForm.bookingAmountHintTotal' : 'shared.stayForm.bookingAmountHint'" />
        }
      </form>
      <div class="form-actions" modal-actions>
        <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
        <button type="submit" [attr.form]="formId" class="primary-button" [disabled]="!(scenario()?.destinations?.length)">{{ (data.stay ? 'shared.actions.saveChanges' : data.fromItem ? 'shared.convertToStay.action' : 'studio.route.addStay') | transloco }}</button>
      </div>
    </app-modal>
  `,
})
export class StayFormDialog implements DirtyAware {
  /** Lets the actions, outside the form in the dialog's footer, submit it. */
  protected readonly formId = dialogFormId('stay');
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    // Compared with where the form started: the stay, or the plan being converted.
    return this.form.dirty || this.booking.dirty() || this.location() !== this.initialLocation;
  }

  protected readonly store = inject(AtlasStore);
  /** Each destination as lists show it: a city visited twice with its dates. */
  protected readonly destinationLabels = computed(() => { const sc = this.store.activeScenario(); return sc ? destinationLabels(sc, this.store.days()) : new Map<string, string>(); });
  protected readonly ref = inject(DialogRef);
  protected readonly data = inject<StayFormData>(DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  private readonly dialogs = inject(DialogService);
  protected readonly scenario = this.store.activeScenario;
  protected readonly trip = this.store.currentTrip()!;
  /** Built-in currencies, the ones the user added and any already in use. */
  protected readonly currencies = this.store.currencyOptions;
  protected readonly defaultIn = DEFAULT_CHECK_IN;
  protected readonly defaultOut = DEFAULT_CHECK_OUT;
  /** Where the form starts: the stay's location, or the place of the plan being converted. */
  private readonly initialLocation: GeoPoint | null = this.data.stay?.location ?? (this.data.fromItem?.location ? { lat: this.data.fromItem.location.lat, lng: this.data.fromItem.location.lng } : null);
  protected readonly location = signal<GeoPoint | null>(this.initialLocation);

  private readonly lastCheckout = this.scenario()?.stays.at(-1)?.checkOut ?? this.trip.startDate;
  /** What the form starts from: the stay being edited, or the plan being converted. */
  private readonly source: Partial<Stay> | undefined =
    this.data.stay ??
    (this.data.fromItem
      ? stayFromItem(this.data.fromItem, destinationForDate(this.scenario()!, this.store.days(), this.data.fromItem.destinationId, this.data.fromItem.date), this.lastCheckout)
      : undefined);
  /** The plan being converted is booked: its booking moves to the stay. */
  protected readonly itemBooked = !!this.data.fromItem && !!this.store.reservationFor(this.data.fromItem.id);

  protected readonly form = this.fb.nonNullable.group(
    {
      destinationId: [this.source?.destinationId ?? this.data.destinationId ?? this.scenario()?.destinations[0]?.id ?? '', Validators.required],
      name: [this.source?.name ?? '', Validators.required],
      checkIn: [this.source?.checkIn ?? this.data.checkIn ?? this.lastCheckout, Validators.required],
      checkOut: [this.source?.checkOut ?? this.defaultCheckOut(), Validators.required],
      checkInTime: [this.source?.checkInTime ?? ''],
      checkOutTime: [this.source?.checkOutTime ?? ''],
      // A converted stay shows the price as it was entered, to correct it.
      rate: [this.source?.nightlyRate ? enteredPrice(this.source.nightlyRate, this.source.nightlyRateOriginal).amount : 0, Validators.min(0)],
      currency: [(this.source?.nightlyRate ? enteredPrice(this.source.nightlyRate, this.source.nightlyRateOriginal).currency : this.trip.currency) as CurrencyCode],
      priceMode: [(this.source?.priceMode ?? 'night') as StayPriceMode],
      rooms: [this.source ? stayRooms(this.source) : 1, [Validators.required, Validators.min(1), Validators.max(999)]],
      notes: [this.source?.notes ?? ''],
    },
    { validators: stayDates },
  );

  /** A stay can end the morning after the last day of the trip. */
  protected readonly checkOutMax = addDays(this.trip.endDate, 1);

  private readonly values = signal(this.form.getRawValue());
  /** Above the heading of a new stay: its destination. */
  protected readonly context = computed(() => formContext(this.trip, this.scenario(), this.values().destinationId));
  protected readonly nights = computed(() => Math.max(0, diffDays(this.values().checkIn, this.values().checkOut)));
  /** The stay as the form describes it, to count its price like the budget does. */
  private readonly draft = computed(() => {
    const v = this.values();
    return { checkIn: v.checkIn, checkOut: v.checkOut, priceMode: v.priceMode, rooms: Number(v.rooms) || 1 };
  });
  private readonly totalAmount = computed(() => Math.round(stayUnits(this.draft()) * (Number(this.values().rate) || 0) * 100) / 100);
  protected readonly total = computed(() => formatMoney(this.totalAmount(), this.values().currency, { decimals: true }));

  /** "Already booked?": the stay's booking and its payments. */
  protected readonly booking = new BookingEditor(this.fb, this.store, {
    targetId: this.data.stay?.id,
    currency: computed(() => this.values().currency),
    amount: this.totalAmount,
    open: this.data.booking,
  });
  /** "3 nights × 2 rooms", "whole stay". */
  protected readonly quantity = computed(() => {
    const d = this.draft();
    if (d.priceMode === 'total') return t('shared.stayForm.priceModes.total');
    const rooms = stayRooms(d);
    const base = plural(this.nights(), 'night');
    return rooms > 1 ? `${base} × ${plural(rooms, 'room')}` : base;
  });

  /** The price per night in the trip's currency, as saving will store it. */
  protected readonly conversion = computed(() => {
    const v = this.values();
    if (v.currency === this.trip.currency) return null;
    const entered = { amount: Number(v.rate) || 0, currency: v.currency };
    const stay = this.data.stay;
    const { price } = savedPrice(entered, undefined, stay && { price: stay.nightlyRate, original: stay.nightlyRateOriginal }, this.trip.currency, this.store.rates());
    return { from: formatMoney(entered.amount, entered.currency, { decimals: true }), to: formatMoney(price.amount, price.currency, { decimals: true }) };
  });

  /** The user tried to save: every error shows, not only those of fields already left. */
  protected readonly submitted = signal(false);

  constructor() {
    this.form.valueChanges.subscribe(() => this.values.set(this.form.getRawValue()));
    this.form.valueChanges.subscribe(() => this.booking.followAmount());
  }

  /**
   * Check-out for a new stay: the day its destination is left (the next day of
   * the route with another destination) or the end of the trip, and always at
   * least one night after check-in, also on the last day of the trip.
   */
  private defaultCheckOut(): ISODate {
    const checkIn = this.data.checkIn ?? this.lastCheckout;
    const destinationId = this.data.destinationId;
    const next = destinationId ? this.store.days().find((d) => d.date > checkIn && d.destinationId !== destinationId)?.date : undefined;
    const end = next ?? this.trip.endDate;
    return end > checkIn ? end : addDays(checkIn, 1);
  }

  /** Dates out of order: shown once a date field was left or after trying to save, never just for opening the form. */
  protected showDateError(): boolean {
    const c = this.form.controls;
    return !!this.form.errors?.['stayDates'] && (c.checkIn.touched || c.checkOut.touched || this.submitted());
  }

  protected pick(r: GeoResult): void {
    this.location.set({ lat: r.lat, lng: r.lng });
    if (!this.form.controls.name.value) this.form.controls.name.setValue(r.name);
  }

  protected async save(): Promise<void> {
    this.submitted.set(true);
    this.form.markAllAsTouched();
    const bookingValid = this.data.fromItem || this.booking.valid();
    if (this.form.invalid || !bookingValid) return;
    const change = this.data.fromItem ? ({ kind: 'none' } as const) : this.booking.change();
    if (change.kind === 'remove' && !(await confirmRemoveBooking(this.dialogs, change.provider))) return;
    const v = this.form.getRawValue();
    const stay = {
      destinationId: v.destinationId,
      name: v.name.trim(),
      checkIn: v.checkIn,
      checkOut: v.checkOut,
      // Left blank, the usual times are shown as a reference (check-in and check-out never cause conflicts).
      checkInTime: v.checkInTime || undefined,
      checkOutTime: v.checkOutTime || undefined,
      // The price as entered; the store converts it to the trip's currency and keeps this as the original.
      nightlyRate: { amount: Number(v.rate) || 0, currency: v.currency },
      nightlyRateOriginal: undefined,
      priceMode: v.priceMode,
      // A total is for the whole stay, whatever the rooms.
      rooms: v.priceMode === 'total' ? 1 : Math.max(1, Math.floor(Number(v.rooms) || 1)),
      location: this.location() ?? undefined,
      notes: v.notes.trim() || undefined,
    };
    // A conversion replaces its plan (and moves its booking); otherwise the stay is saved as usual.
    if (this.data.fromItem) this.store.convertItemToStay(this.data.fromItem.id, stay);
    else {
      // The stay first, then its booking: a new stay is stored before what points at it.
      const id = this.store.saveStay({ id: this.data.stay?.id, ...stay });
      if (change.kind !== 'none') this.store.saveBooking('stay', id, change.kind === 'set' ? change.booking : null);
    }
    this.ref.close(true);
  }
}
