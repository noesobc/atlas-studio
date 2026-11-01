import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, Signal, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { GeoResult } from '../../core/geocoding.service';
import { addDays, formatDate } from '../../domain/dates';
import { CurrencyCode, ID, ISODate, ITEM_TYPE_LABELS, ItemType, ItineraryItem, Place, TRANSPORT_MODE_LABELS, TransportMode } from '../../domain/models';
import { CURRENCIES, formatMoney } from '../../domain/money';
import { arrivalDayMismatch, formatMinutes, inferArrivalDate, realMinutes, zoneAt, zoneShortName } from '../../domain/timezones';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { DayPipe } from '../../shared/pipes';
import { PlaceSearchComponent } from '../../shared/place-search.component';
import { itemIcon } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';

export interface ItemFormData {
  item?: ItineraryItem;
  date?: ISODate;
  startTime?: string;
  type?: ItemType;
  destinationId?: ID;
  /** Render as side drawer (budget "Add expense"). */
  drawer?: boolean;
}

/**
 * Arrival must follow departure in real time: each time is local to its place,
 * so a dated item is compared through its zones (15:45 in San José → 10:30 next
 * day in Zúrich is fine). Without a date it falls back to plain clock order.
 */
type ZonePair = { start?: string; end?: string };

function timeOrder(zones: () => ZonePair) {
  return (group: AbstractControl): ValidationErrors | null => {
    const startTime = group.get('startTime')?.value;
    const endTime = group.get('endTime')?.value;
    if (!startTime || !endTime) return null;
    const date = group.get('date')?.value;
    const endDate = group.get('endDate')?.value;
    if (!date) return endTime <= startTime ? { timeOrder: true } : null;
    const { start, end } = zones();
    const mins = realMinutes({ date, endDate: endDate || undefined, startTime, endTime, startZone: start, endZone: end });
    return mins !== null && mins <= 0 ? { timeOrder: true } : null;
  };
}

@Component({
  selector: 'app-item-form-dialog',
  imports: [TranslocoPipe, ReactiveFormsModule, ModalComponent, IconComponent, PlaceSearchComponent, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <app-modal
      [wide]="!data.drawer"
      [variant]="data.drawer ? 'drawer' : 'modal'"
      [eyebrow]="(data.item ? 'shared.itemForm.eyebrow.edit' : data.drawer ? 'shared.itemForm.eyebrow.newExpense' : 'shared.itemForm.eyebrow.newPlan') | transloco"
      [heading]="data.item ? data.item.title : ((data.drawer ? 'budget.addExpense' : 'studio.agenda.addToItinerary') | transloco)"
    >
      <form [formGroup]="form" (ngSubmit)="save()">
        <div class="segmented" role="radiogroup" [attr.aria-label]="'shared.itemForm.type' | transloco">
          @for (t of types; track t) {
            <button type="button" role="radio" [attr.aria-checked]="form.controls.type.value === t" [class.active]="form.controls.type.value === t" (click)="form.controls.type.setValue(t)">
              <app-icon [name]="iconFor(t)" /> {{ typeLabels[t] }}
            </button>
          }
        </div>

        <div class="form-row wide-first">
          <label class="field">
            <span>{{ 'shared.fields.title' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input formControlName="title" name="title" required autocomplete="off" [placeholder]="'shared.itemForm.titlePlaceholder' | transloco" />
            @if (form.controls.title.touched && form.controls.title.invalid) {
              <span class="field-error">{{ 'shared.itemForm.titleRequired' | transloco }}</span>
            }
          </label>
          @if (form.controls.type.value === 'transport') {
            <label class="field">
              {{ 'shared.itemForm.mode' | transloco }}
              <select formControlName="transportMode" name="transportMode">
                @for (m of modes; track m) {
                  <option [value]="m">{{ modeLabels[m] }}</option>
                }
              </select>
            </label>
          } @else {
            <label class="field">
              {{ 'shared.itemForm.destination' | transloco }}
              <select formControlName="destinationId" name="destinationId">
                <option value="">{{ 'shared.itemForm.noDestination' | transloco }}</option>
                @for (d of scenario()?.destinations ?? []; track d.id) {
                  <option [value]="d.id">{{ d.name }}</option>
                }
              </select>
            </label>
          }
        </div>

        <label class="field">
          {{ 'studio.details.detail' | transloco }} <small>{{ 'shared.itemForm.detailHint' | transloco }}</small>
          <input formControlName="subtitle" name="subtitle" autocomplete="off" />
        </label>

        <div class="form-row three">
          <label class="field">
            {{ 'shared.fields.day' | transloco }}
            <select formControlName="date" name="date">
              <option value="">{{ 'shared.noDate' | transloco }}</option>
              @for (d of store.days(); track d.date) {
                <option [value]="d.date">{{ 'studio.dayNumber' | transloco: { n: d.index + 1 } }} · {{ d.date | day: 'short' }}</option>
              }
            </select>
          </label>
          <label class="field">{{ (isTransport() ? 'shared.fields.departure' : 'shared.fields.start') | transloco }}<input type="time" formControlName="startTime" name="startTime" autocomplete="off" /></label>
          <label class="field" [class.invalid]="form.errors?.['timeOrder']">{{ (isTransport() ? 'shared.fields.arrival' : 'shared.fields.end') | transloco }}<input type="time" formControlName="endTime" name="endTime" autocomplete="off" /></label>
        </div>
        @if (isTransport()) {
          <div class="form-row">
            <div class="field">
              {{ 'shared.itemForm.origin' | transloco }}
              <app-place-search [label]="'shared.itemForm.origin' | transloco" [initial]="origin()?.name ?? ''" [placeholder]="'shared.itemForm.originPlaceholder' | transloco" (picked)="pickOrigin($event)" />
              @if (origin(); as o) {
                <small class="location-chip">
                  <app-icon name="pin" /> {{ o.name }}
                  <button type="button" (click)="setOrigin(null)" [attr.aria-label]="'shared.itemForm.removeOrigin' | transloco"><app-icon name="close" /></button>
                </small>
              } @else {
                <small>{{ 'shared.itemForm.noOrigin' | transloco }}</small>
              }
            </div>
            <label class="field">
              {{ 'shared.itemForm.arrivalDestination' | transloco }}
              <select formControlName="destinationId" name="destinationId">
                <option value="">{{ 'shared.itemForm.noDestination' | transloco }}</option>
                @for (d of scenario()?.destinations ?? []; track d.id) {
                  <option [value]="d.id">{{ d.name }}</option>
                }
              </select>
            </label>
          </div>
        }
        @if (showArrivalDay()) {
          <label class="field arrival-day">
            {{ (isTransport() ? 'shared.itemForm.arrivalDay' : 'shared.itemForm.ends') | transloco }}
            <select formControlName="endDate" name="endDate">
              <option value="">{{ 'shared.itemForm.sameDay' | transloco }}</option>
              @for (o of arrivalOptions(); track o.value) {
                <option [value]="o.value">{{ o.label }}</option>
              }
            </select>
            <small>{{ 'shared.itemForm.localTimeHint' | transloco }}</small>
          </label>
        }
        @if (duration(); as d) {
          <p class="duration-note"><app-icon name="clock" /> {{ d }}</p>
        }
        @if (!form.errors?.['timeOrder'] && arrivalMismatch(); as m) {
          <p class="notice arrival-mismatch" role="status">
            <app-icon name="warning" />
            <span>{{ 'shared.arrivalCheck.mismatch' | transloco: { chosen: (m.chosen | day: 'medium'), expected: (m.expected | day: 'medium') } }}</span>
            <button type="button" class="link-button" (click)="useInferredArrival()">{{ 'shared.arrivalCheck.use' | transloco: { date: (m.expected | day: 'medium') } }}</button>
          </p>
        }
        @if (form.errors?.['timeOrder']) {
          <p class="field-error inline-error">
            {{ (isTransport() ? 'shared.itemForm.arrivalBeforeDeparture' : 'shared.itemForm.endBeforeStart') | transloco }}
            @if (values().date) {
              <button type="button" class="link-button" (click)="arriveNextDay()">{{ (isTransport() ? 'shared.itemForm.arrivesNextDay' : 'shared.itemForm.endsNextDay') | transloco }}</button>
            }
          </p>
        }

        <div class="field">
          {{ (isTransport() ? 'shared.itemForm.arrivalPlace' : 'shared.itemForm.mapLocation') | transloco }}
          <app-place-search [label]="(isTransport() ? 'shared.itemForm.arrivalPlace' : 'shared.itemForm.mapLocation') | transloco" [initial]="location()?.name ?? ''" [placeholder]="'shared.itemForm.locationPlaceholder' | transloco" (picked)="pickPlace($event)" />
          @if (location(); as l) {
            <small class="location-chip">
              <app-icon name="pin" /> {{ l.name }} · {{ l.lat.toFixed(4) }}, {{ l.lng.toFixed(4) }}
              <button type="button" (click)="setLocation(null)" [attr.aria-label]="'shared.itemForm.removeLocation' | transloco"><app-icon name="close" /></button>
            </small>
          } @else {
            <small>{{ 'shared.itemForm.noLocation' | transloco }}</small>
          }
        </div>

        <div class="form-row three">
          <label class="field">{{ 'shared.itemForm.unitPrice' | transloco }}<input type="number" min="0" step="0.01" formControlName="amount" name="amount" autocomplete="off" inputmode="decimal" /></label>
          <label class="field">
            {{ 'shared.fields.currency' | transloco }}
            <select formControlName="currency" name="currency">
              @for (c of currencies; track c.code) {
                <option [value]="c.code">{{ c.code }}</option>
              }
            </select>
          </label>
          <label class="field">{{ 'shared.itemForm.quantity' | transloco }}<input type="number" min="1" formControlName="quantity" name="quantity" autocomplete="off" inputmode="numeric" /></label>
        </div>

        <label class="field">{{ 'shared.fields.notes' | transloco }}<textarea formControlName="notes" name="notes" autocomplete="off" rows="2"></textarea></label>

        @if (bookingNote) {
          <p class="notice"><app-icon name="ticket" /> {{ bookingNote }}</p>
        }
        <div class="drawer-total">
          <span>{{ 'shared.itemForm.total' | transloco }}</span><strong>{{ total() }}</strong>
        </div>

        <div class="form-actions">
          <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
          <button type="submit" class="primary-button">{{ (data.item ? 'shared.actions.saveChanges' : 'shared.actions.add') | transloco }}</button>
        </div>
      </form>
    </app-modal>
  `,
})
export class ItemFormDialog implements DirtyAware {
  /** Booked elements: price edits only change the estimate, never the confirmed amount. */
  protected get bookingNote(): string {
    const id = this.data.item?.id;
    const booking = id ? this.store.reservationFor(id) : undefined;
    return booking
      ? t('shared.itemForm.bookingNote', { provider: booking.provider, amount: formatMoney(booking.amount.amount, booking.amount.currency) })
      : '';
  }

  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty || this.location() !== (this.data.item?.location ?? null) || this.origin() !== (this.data.item?.origin ?? null);
  }

  protected readonly store = inject(AtlasStore);
  protected readonly ref = inject<DialogRef<ID>>(DialogRef);
  protected readonly data = inject<ItemFormData>(DIALOG_DATA);
  private readonly fb = inject(FormBuilder);

  protected readonly scenario = this.store.activeScenario;
  protected readonly types: ItemType[] = ['activity', 'transport', 'food', 'other'];
  protected readonly typeLabels = ITEM_TYPE_LABELS;
  protected readonly modes = Object.keys(TRANSPORT_MODE_LABELS) as TransportMode[];
  protected readonly modeLabels = TRANSPORT_MODE_LABELS;
  protected readonly currencies = CURRENCIES;

  private readonly trip = this.store.currentTrip()!;
  protected readonly location = signal<Place | null>(this.data.item?.location ?? null);
  protected readonly origin = signal<Place | null>(this.data.item?.origin ?? null);
  /** The user picked the arrival day by hand: stop inferring it. */
  private endDateManual = ((i) => !!i?.endDate && !!i.date && !!i.startTime && !!i.endTime && inferArrivalDate(i.date, i.startTime, i.endTime, i.startZone, i.endZone) !== i.endDate)(this.data.item);
  private inferring = false;

  protected readonly form = this.fb.nonNullable.group(
    {
      type: [this.data.item?.type ?? this.data.type ?? ('activity' as ItemType)],
      transportMode: [this.data.item?.transportMode ?? ('flight' as TransportMode)],
      title: [this.data.item?.title ?? '', Validators.required],
      subtitle: [this.data.item?.subtitle ?? ''],
      date: [this.data.item ? (this.data.item.date ?? '') : (this.data.date ?? '')],
      startTime: [this.data.item?.startTime ?? this.data.startTime ?? ''],
      endTime: [this.data.item?.endTime ?? ''],
      endDate: [this.data.item?.endDate ?? ''],
      destinationId: [this.data.item?.destinationId ?? this.data.destinationId ?? ''],
      amount: [this.data.item?.cost.amount ?? 0, [Validators.min(0)]],
      currency: [(this.data.item?.cost.currency ?? this.trip.currency) as CurrencyCode],
      quantity: [this.data.item?.quantity ?? this.trip.travelers, [Validators.min(1)]],
      notes: [this.data.item?.notes ?? ''],
    },
    { validators: timeOrder((): ZonePair => this.zones?.() ?? {}) },
  );

  private readonly values = signal(this.form.getRawValue());

  /** IANA zones of departure and arrival, derived from the places like the store does. */
  protected readonly zones: Signal<ZonePair> = computed((): ZonePair => {
    const v = this.values();
    const destination = this.scenario()?.destinations.find((d) => d.id === v.destinationId);
    const end = zoneAt(this.location() ?? destination) ?? destination?.timeZone;
    const start = v.type === 'transport' && this.origin() ? zoneAt(this.origin()) : end;
    return { start, end };
  });

  /** "Actual duration 11h 55m · GMT-6 → CEST" once the times are complete. */
  protected readonly duration = computed(() => {
    const v = this.values();
    if (!v.date || !v.startTime || !v.endTime) return '';
    const { start, end } = this.zones();
    const mins = realMinutes({ date: v.date, endDate: v.endDate || undefined, startTime: v.startTime, endTime: v.endTime, startZone: start, endZone: end });
    if (!mins || mins <= 0) return '';
    const label = t('shared.itemForm.realDuration', { duration: formatMinutes(mins) });
    if (!start || !end) return label;
    const from = zoneShortName(start, v.date, v.startTime);
    const to = zoneShortName(end, v.endDate || v.date, v.endTime);
    // Different zones with the same offset (Madrid → Rome) add nothing.
    return from === to ? label : `${label} · ${from} → ${to}`;
  });
  protected readonly total = computed(() => {
    const v = this.values();
    return formatMoney((Number(v.amount) || 0) * (Number(v.quantity) || 1), v.currency, { decimals: true });
  });

  constructor() {
    this.form.valueChanges.subscribe(() => this.values.set(this.form.getRawValue()));
    // An arrival day only makes sense after the departure day.
    this.form.controls.date.valueChanges.subscribe((date) => {
      const end = this.form.controls.endDate.value;
      if (end && (!date || end <= date)) this.form.controls.endDate.setValue('');
    });
    this.form.controls.endDate.valueChanges.subscribe(() => {
      if (!this.inferring) this.endDateManual = true;
    });
    for (const c of ['date', 'startTime', 'endTime', 'destinationId', 'type'] as const) {
      this.form.controls[c].valueChanges.subscribe(() => queueMicrotask(() => this.inferArrival()));
    }
  }

  /** Sets the arrival day from the zones (15:45 GMT-6 → 10:30 CEST lands the next day) unless the user chose one. */
  private inferArrival(): void {
    const v = this.form.getRawValue();
    if (!this.endDateManual && v.type === 'transport' && v.date && v.startTime && v.endTime) {
      const { start, end } = this.zones();
      const arrival = inferArrivalDate(v.date, v.startTime, v.endTime, start, end);
      this.inferring = true;
      this.form.controls.endDate.setValue(arrival > v.date ? arrival : '');
      this.inferring = false;
    }
    // Zones may have changed without a form event.
    this.form.updateValueAndValidity();
  }

  /** A hand-picked arrival day that the time zones don't agree with. */
  protected readonly arrivalMismatch = computed(() => {
    const v = this.values();
    if (v.type !== 'transport' || !v.date || !v.startTime || !v.endTime) return null;
    const { start, end } = this.zones();
    const expected = arrivalDayMismatch({ type: 'transport', date: v.date, endDate: v.endDate || undefined, startTime: v.startTime, endTime: v.endTime, startZone: start, endZone: end });
    return expected ? { expected, chosen: v.endDate || v.date } : null;
  });

  protected useInferredArrival(): void {
    const m = this.arrivalMismatch();
    const date = this.form.controls.date.value;
    if (!m || !date) return;
    this.endDateManual = false;
    this.inferring = true;
    this.form.controls.endDate.setValue(m.expected > date ? m.expected : '');
    this.inferring = false;
    this.form.controls.endDate.markAsDirty();
  }

  protected setOrigin(place: Place | null): void {
    this.origin.set(place);
    this.inferArrival();
  }

  protected setLocation(place: Place | null): void {
    this.location.set(place);
    this.inferArrival();
  }

  protected pickOrigin(r: GeoResult): void {
    this.setOrigin({ name: r.name, lat: r.lat, lng: r.lng });
  }

  protected readonly isTransport = computed(() => this.values().type === 'transport');
  /** Transport always offers an arrival day; other plans only once they already span days. */
  protected readonly showArrivalDay = computed(() => !!this.values().date && (this.isTransport() || !!this.values().endDate));
  protected readonly arrivalOptions = computed(() => {
    const date = this.values().date;
    if (!date) return [];
    return [1, 2, 3].map((n) => {
      const value = addDays(date, n);
      return { value, label: `+${n} · ${formatDate(value, { weekday: 'short', day: 'numeric', month: 'short' })}` };
    });
  });

  protected arriveNextDay(): void {
    const date = this.form.controls.date.value;
    if (date) this.form.controls.endDate.setValue(addDays(date, 1));
  }

  protected iconFor(type: ItemType) {
    return itemIcon({ type, transportMode: this.form.controls.transportMode.value });
  }

  protected pickPlace(r: GeoResult): void {
    this.setLocation({ name: r.name, lat: r.lat, lng: r.lng });
    if (!this.form.controls.title.value) this.form.controls.title.setValue(r.name);
  }

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const id = this.store.saveItem({
      id: this.data.item?.id,
      type: v.type,
      transportMode: v.type === 'transport' ? v.transportMode : undefined,
      title: v.title.trim(),
      subtitle: v.subtitle.trim() || undefined,
      date: v.date || undefined,
      startTime: v.startTime || undefined,
      endTime: v.endTime || undefined,
      endDate: v.date && v.endDate && v.endDate > v.date ? v.endDate : undefined,
      destinationId: v.destinationId || undefined,
      location: this.location() ?? undefined,
      origin: v.type === 'transport' ? (this.origin() ?? undefined) : undefined,
      cost: { amount: Number(v.amount) || 0, currency: v.currency },
      quantity: Math.max(1, Number(v.quantity) || 1),
      notes: v.notes.trim() || undefined,
    });
    this.ref.close(id);
  }
}
