import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, Signal, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { GeoResult } from '../../core/geocoding.service';
import { addDays, formatDate } from '../../domain/dates';
import { CurrencyCode, ID, ISODate, ITEM_TYPE_LABELS, ItemType, ItineraryItem, Place, TRANSPORT_MODE_LABELS, TransportMode } from '../../domain/models';
import { CURRENCIES, formatMoney } from '../../domain/money';
import { formatMinutes, inferArrivalDate, realMinutes, zoneAt, zoneShortName } from '../../domain/timezones';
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
  /** Render as side drawer (budget "Añadir gasto"). */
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
  imports: [ReactiveFormsModule, ModalComponent, IconComponent, PlaceSearchComponent, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <app-modal
      [wide]="!data.drawer"
      [variant]="data.drawer ? 'drawer' : 'modal'"
      [eyebrow]="data.item ? 'EDITAR PLAN' : data.drawer ? 'NUEVO CONCEPTO' : 'NUEVO PLAN'"
      [heading]="data.item ? data.item.title : data.drawer ? 'Añadir gasto' : 'Añadir al itinerario'"
    >
      <form [formGroup]="form" (ngSubmit)="save()">
        <div class="segmented" role="radiogroup" aria-label="Tipo">
          @for (t of types; track t) {
            <button type="button" role="radio" [attr.aria-checked]="form.controls.type.value === t" [class.active]="form.controls.type.value === t" (click)="form.controls.type.setValue(t)">
              <app-icon [name]="iconFor(t)" /> {{ typeLabels[t] }}
            </button>
          }
        </div>

        <div class="form-row wide-first">
          <label class="field">
            Título
            <input formControlName="title" name="title" autocomplete="off" placeholder="Ej. Visita a Villa Rufolo" />
            @if (form.controls.title.touched && form.controls.title.invalid) {
              <span class="field-error">El título es obligatorio</span>
            }
          </label>
          @if (form.controls.type.value === 'transport') {
            <label class="field">
              Medio
              <select formControlName="transportMode" name="transportMode">
                @for (m of modes; track m) {
                  <option [value]="m">{{ modeLabels[m] }}</option>
                }
              </select>
            </label>
          } @else {
            <label class="field">
              Destino
              <select formControlName="destinationId" name="destinationId">
                <option value="">Sin destino</option>
                @for (d of scenario()?.destinations ?? []; track d.id) {
                  <option [value]="d.id">{{ d.name }}</option>
                }
              </select>
            </label>
          }
        </div>

        <label class="field">
          Detalle <small>Opcional · p. ej. número de vuelo, punto de encuentro</small>
          <input formControlName="subtitle" name="subtitle" autocomplete="off" />
        </label>

        <div class="form-row three">
          <label class="field">
            Día
            <select formControlName="date" name="date">
              <option value="">Sin fecha</option>
              @for (d of store.days(); track d.date) {
                <option [value]="d.date">Día {{ d.index + 1 }} · {{ d.date | day: 'short' }}</option>
              }
            </select>
          </label>
          <label class="field">{{ isTransport() ? 'Salida' : 'Inicio' }}<input type="time" formControlName="startTime" name="startTime" autocomplete="off" /></label>
          <label class="field" [class.invalid]="form.errors?.['timeOrder']">{{ isTransport() ? 'Llegada' : 'Fin' }}<input type="time" formControlName="endTime" name="endTime" autocomplete="off" /></label>
        </div>
        @if (isTransport()) {
          <div class="form-row">
            <div class="field">
              Origen
              <app-place-search label="Origen" [initial]="origin()?.name ?? ''" placeholder="Aeropuerto, estación o ciudad de salida…" (picked)="pickOrigin($event)" />
              @if (origin(); as o) {
                <small class="location-chip">
                  <app-icon name="pin" /> {{ o.name }}
                  <button type="button" (click)="setOrigin(null)" aria-label="Quitar origen"><app-icon name="close" /></button>
                </small>
              } @else {
                <small>Sin origen: la salida se toma en la hora local del destino.</small>
              }
            </div>
            <label class="field">
              Destino de llegada
              <select formControlName="destinationId" name="destinationId">
                <option value="">Sin destino</option>
                @for (d of scenario()?.destinations ?? []; track d.id) {
                  <option [value]="d.id">{{ d.name }}</option>
                }
              </select>
            </label>
          </div>
        }
        @if (showArrivalDay()) {
          <label class="field arrival-day">
            {{ isTransport() ? 'Día de llegada' : 'Termina' }}
            <select formControlName="endDate" name="endDate">
              <option value="">El mismo día</option>
              @for (o of arrivalOptions(); track o.value) {
                <option [value]="o.value">{{ o.label }}</option>
              }
            </select>
            <small>Usa la hora local de cada lugar. El día de llegada se calcula con las zonas horarias; cámbialo si lo necesitas.</small>
          </label>
        }
        @if (duration(); as d) {
          <p class="duration-note"><app-icon name="clock" /> {{ d }}</p>
        }
        @if (form.errors?.['timeOrder']) {
          <p class="field-error inline-error">
            {{ isTransport() ? 'La llegada es anterior a la salida.' : 'La hora de fin debe ser posterior al inicio.' }}
            @if (values().date) {
              <button type="button" class="link-button" (click)="arriveNextDay()">{{ isTransport() ? 'Llega al día siguiente' : 'Termina al día siguiente' }}</button>
            }
          </p>
        }

        <div class="field">
          {{ isTransport() ? 'Lugar de llegada' : 'Ubicación en el mapa' }}
          <app-place-search [label]="isTransport() ? 'Lugar de llegada' : 'Ubicación en el mapa'" [initial]="location()?.name ?? ''" placeholder="Buscar dirección o lugar…" (picked)="pickPlace($event)" />
          @if (location(); as l) {
            <small class="location-chip">
              <app-icon name="pin" /> {{ l.name }} · {{ l.lat.toFixed(4) }}, {{ l.lng.toFixed(4) }}
              <button type="button" (click)="setLocation(null)" aria-label="Quitar ubicación"><app-icon name="close" /></button>
            </small>
          } @else {
            <small>Sin ubicación: se mostrará en el destino del día.</small>
          }
        </div>

        <div class="form-row three">
          <label class="field">Precio unitario<input type="number" min="0" step="0.01" formControlName="amount" name="amount" autocomplete="off" inputmode="decimal" /></label>
          <label class="field">
            Moneda
            <select formControlName="currency" name="currency">
              @for (c of currencies; track c.code) {
                <option [value]="c.code">{{ c.code }}</option>
              }
            </select>
          </label>
          <label class="field">Cantidad / personas<input type="number" min="1" formControlName="quantity" name="quantity" autocomplete="off" inputmode="numeric" /></label>
        </div>

        <label class="field">Notas<textarea formControlName="notes" name="notes" autocomplete="off" rows="2"></textarea></label>

        @if (bookingNote) {
          <p class="notice"><app-icon name="ticket" /> {{ bookingNote }}</p>
        }
        <div class="drawer-total">
          <span>Total</span><strong>{{ total() }}</strong>
        </div>

        <div class="form-actions">
          <button type="button" class="secondary-button" (click)="ref.close()">Cancelar</button>
          <button type="submit" class="primary-button">{{ data.item ? 'Guardar cambios' : 'Añadir' }}</button>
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
      ? `Reservado con ${booking.provider} por ${formatMoney(booking.amount.amount, booking.amount.currency)}. Si cambias el precio, el presupuesto seguirá contando el importe confirmado hasta que modifiques la reserva.`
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

  /** "Duración real 11 h 55 min · GMT-6 → CEST" once the times are complete. */
  protected readonly duration = computed(() => {
    const v = this.values();
    if (!v.date || !v.startTime || !v.endTime) return '';
    const { start, end } = this.zones();
    const mins = realMinutes({ date: v.date, endDate: v.endDate || undefined, startTime: v.startTime, endTime: v.endTime, startZone: start, endZone: end });
    if (!mins || mins <= 0) return '';
    const label = `Duración real ${formatMinutes(mins)}`;
    if (!start || !end || start === end) return label;
    return `${label} · ${zoneShortName(start, v.date, v.startTime)} → ${zoneShortName(end, v.endDate || v.date, v.endTime)}`;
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
