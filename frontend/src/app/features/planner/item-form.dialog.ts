import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, Signal, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { GeoResult } from '../../core/geocoding.service';
import {
  addDays,
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  CurrencyCode,
  enteredPrice,
  ExpenseCategory,
  formatDate,
  formatMinutes,
  formatMoney,
  ID,
  ISODate,
  itemCategory,
  ITEM_TYPE_LABELS,
  ItemType,
  ItineraryItem,
  Place,
  realMinutes,
  savedPrice,
  TRANSPORT_MODE_LABELS,
  TransportMode,
  zoneAt,
  zoneShortName,
} from '@atlas/domain';
import { DialogService } from '../../shared/dialog/dialog.service';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { dialogFormId, ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { DayPipe } from '../../shared/pipes';
import { PlaceSearchComponent } from '../../shared/place-search.component';
import { itemIcon } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';
import { BookingEditor, BookingSectionComponent, confirmRemoveBooking } from './booking-section';
import { JourneyLegsComponent } from './journey-legs.component';
import { arrivalDestination, initialLegs, journeyFields, legGroup, LegGroup, legsCheck, mergedLeg, MULTI_LEG_MODES } from './journey-legs';
import { formContext } from './form-context';
import { destinationLabels } from '../../shared/destination-visits';
import { TimeFieldComponent } from '../../shared/time-field.component';

export interface ItemFormData {
  item?: ItineraryItem;
  date?: ISODate;
  startTime?: string;
  type?: ItemType;
  destinationId?: ID;
  /** Where a new journey leaves from (the stop before, on the route). */
  origin?: Place;
  /** Where a new plan happens (a free stop of a journey: its airport or city). */
  location?: Place;
  /**
   * The plan types offered, as the tabs: the daily agenda adds activities, food
   * and other plans; the route, journeys only (no tabs). All four by default.
   */
  types?: ItemType[];
  /**
   * A general expense (Budget's "Add expense", or opening an expense without a
   * date): concept, category, price, quantity, notes and booking only; no type,
   * day, times, place or destination.
   */
  general?: boolean;
  /** "Booking and payments": the form opens with its booking section open and in view. */
  booking?: boolean;
}

/**
 * The end of a plan must follow its start in real time: each time is local to
 * its place, so a dated plan is compared through its zones. Without a date it
 * falls back to plain clock order. Journeys check their legs instead (legsCheck).
 */
type ZonePair = { start?: string; end?: string };

function timeOrder(zones: () => ZonePair) {
  return (group: AbstractControl): ValidationErrors | null => {
    if (group.get('type')?.value === 'transport') return null;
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

const cents = (n: number) => Math.round(n * 100) / 100;

@Component({
  selector: 'app-item-form-dialog',
  imports: [TimeFieldComponent, TranslocoPipe, ReactiveFormsModule, ModalComponent, IconComponent, PlaceSearchComponent, DayPipe, JourneyLegsComponent, BookingSectionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <app-modal
      [wide]="true"
      [eyebrow]="data.item ? ((general ? 'shared.itemForm.eyebrow.editExpense' : 'shared.itemForm.eyebrow.edit') | transloco) : context()"
      [heading]="data.item ? data.item.title : ((general ? 'budget.addExpense' : types.length === 1 && types[0] === 'transport' ? 'studio.route.addTransport' : 'studio.agenda.addToItinerary') | transloco)"
    >
      <!-- The plan type works as the dialog's tabs: in its header, always in view. A general expense has a category instead. -->
      @if (!general && types.length > 1) {
      <div class="segmented" [class.four]="types.length === 4" [class.three]="types.length === 3" modal-tabs role="radiogroup" [attr.aria-label]="'shared.itemForm.type' | transloco">
        @for (t of types; track t) {
          <button type="button" role="radio" [attr.aria-checked]="form.controls.type.value === t" [class.active]="form.controls.type.value === t" (click)="form.controls.type.setValue(t)">
            <app-icon [name]="iconFor(t)" /> {{ typeLabels[t] }}
          </button>
        }
      </div>
      }
      <form [id]="formId" [formGroup]="form" (ngSubmit)="save()" novalidate>
        <div class="form-row title-row">
          <label class="field">
            <span>{{ (general ? 'shared.itemForm.concept' : 'shared.fields.title') | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input formControlName="title" name="title" required autocomplete="off" [placeholder]="example().title | transloco" [attr.aria-invalid]="showError(form.controls.title)" />
            @if (showError(form.controls.title)) {
              <span class="field-error">{{ 'shared.itemForm.titleRequired' | transloco }}</span>
            }
          </label>
          @if (general) {
            <!-- A general expense counts in the budget under this category (a city tax as accommodation). -->
            <label class="field">
              {{ 'shared.itemForm.category' | transloco }}
              <select formControlName="category" name="category">
                @for (c of categories; track c) {
                  <option [value]="c">{{ categoryLabels[c] }}</option>
                }
              </select>
            </label>
          } @else if (isTransport()) {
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
                  <option [value]="d.id">{{ destinationLabels().get(d.id) ?? d.name }}</option>
                }
              </select>
            </label>
          }
        </div>

        @if (!general) {
        <label class="field">
          {{ 'studio.details.detail' | transloco }}
          <input formControlName="subtitle" name="subtitle" autocomplete="off" [placeholder]="example().detail | transloco" />
        </label>

        @if (isTransport()) {
          <!-- A journey is its legs: its day, times and places all come from them. -->
          <app-journey-legs [legs]="legs" [mode]="values().transportMode" [fallbackZone]="arrivalZone()" [errors]="form.errors" [submitted]="submitted()" />
          <!-- The destination it arrives in follows the last place; changing it by hand is possible, but out of the way. -->
          <div class="arrival-destination">
            @if (editingDestination()) {
              <label class="field">
                {{ 'shared.itemForm.arrivalDestination' | transloco }}
                <select name="arrivalDestination" (change)="setDestination($any($event.target).value)">
                  <option value="auto" [selected]="destinationOverride() === null">{{ 'shared.itemForm.legs.destinationAuto' | transloco: { name: destinationName(autoDestinationId()) } }}</option>
                  <option value="" [selected]="destinationOverride() === ''">{{ 'shared.itemForm.noDestination' | transloco }}</option>
                  @for (d of scenario()?.destinations ?? []; track d.id) {
                    <option [value]="d.id" [selected]="destinationOverride() === d.id">{{ destinationLabels().get(d.id) ?? d.name }}</option>
                  }
                </select>
              </label>
            } @else {
              <small>
                {{ 'shared.itemForm.legs.arrivesIn' | transloco: { name: destinationName(destinationId()) } }}
                <button type="button" class="link-button change-destination" (click)="editingDestination.set(true)">{{ 'shared.itemForm.legs.change' | transloco }}</button>
              </small>
            }
          </div>
        } @else {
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
          <label class="field">{{ 'shared.fields.start' | transloco }}<app-time-field formControlName="startTime" name="startTime" /></label>
          <label class="field" [class.invalid]="showTimeError()">{{ 'shared.fields.end' | transloco }}<app-time-field formControlName="endTime" name="endTime" [ariaInvalid]="showTimeError()" /></label>
        </div>
        @if (showEndDay()) {
          <label class="field arrival-day">
            {{ 'shared.itemForm.ends' | transloco }}
            <select formControlName="endDate" name="endDate">
              <option value="">{{ 'shared.itemForm.sameDay' | transloco }}</option>
              @for (o of endOptions(); track o.value) {
                <option [value]="o.value">{{ o.label }}</option>
              }
            </select>
          </label>
        }
        @if (duration(); as d) {
          <p class="duration-note"><app-icon name="clock" /> {{ d }}</p>
        }
        @if (showTimeError()) {
          <p class="field-error inline-error">
            {{ 'shared.itemForm.endBeforeStart' | transloco }}
            @if (values().date) {
              <button type="button" class="link-button" (click)="endNextDay()">{{ 'shared.itemForm.endsNextDay' | transloco }}</button>
            }
          </p>
        }

        <div class="field">
          {{ 'shared.itemForm.mapLocation' | transloco }}
          <app-place-search
            [label]="'shared.itemForm.mapLocation' | transloco"
            [value]="location()?.name ?? null"
            [clearLabel]="'shared.itemForm.removeLocation' | transloco"
            [placeholder]="'shared.itemForm.locationPlaceholder' | transloco"
            (picked)="pickPlace($event)"
            (cleared)="location.set(null)"
          />
          @if (location(); as l) {
            <small class="coords">{{ l.lat.toFixed(4) }}, {{ l.lng.toFixed(4) }}</small>
          } @else {
            <small>{{ 'shared.itemForm.noLocation' | transloco }}</small>
          }
        </div>
        }
        }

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
          <label class="field">{{ (general ? 'shared.itemForm.quantityOnly' : 'shared.itemForm.quantity') | transloco }}<input type="number" min="1" formControlName="quantity" name="quantity" autocomplete="off" inputmode="numeric" /></label>
        </div>
        @if (conversion(); as c) {
          <!-- A price in another currency is saved in the trip's: the equivalent, before saving. -->
          <p class="conversion-note" role="status"><app-icon name="coin" /> {{ 'shared.itemForm.conversion' | transloco: c }}</p>
        }

        <label class="field">{{ 'shared.fields.notes' | transloco }}<textarea formControlName="notes" name="notes" autocomplete="off" rows="2"></textarea></label>

        <div class="drawer-total">
          <span>{{ 'shared.itemForm.total' | transloco }}</span><strong>{{ total() }}</strong>
        </div>

        <app-booking-section [editor]="booking" [submitted]="submitted()" />

      </form>
      <div class="form-actions" modal-actions>
        <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
        <button type="submit" [attr.form]="formId" class="primary-button">{{ (data.item ? 'shared.actions.saveChanges' : 'shared.actions.add') | transloco }}</button>
      </div>
    </app-modal>
  `,
})
export class ItemFormDialog implements DirtyAware {
  /** Lets the actions, outside the form in the dialog's footer, submit it. */
  protected readonly formId = dialogFormId('plan');
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty || this.booking.dirty() || this.location() !== this.initialLocation || this.destinationOverride() !== this.initialOverride;
  }

  protected readonly store = inject(AtlasStore);
  /** Each destination as lists show it: a city visited twice with its dates. */
  protected readonly destinationLabels = computed(() => { const sc = this.store.activeScenario(); return sc ? destinationLabels(sc, this.store.days()) : new Map<string, string>(); });
  protected readonly ref = inject<DialogRef<ID>>(DialogRef);
  protected readonly data = inject<ItemFormData>(DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  private readonly dialogs = inject(DialogService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly general = !!this.data.general;
  protected readonly scenario = this.store.activeScenario;
  /** Editing keeps every type, so a plan can still become a journey (or the other way round). */
  protected readonly types: ItemType[] = (!this.data.item && this.data.types?.length ? this.data.types : null) ?? ['activity', 'transport', 'food', 'other'];
  protected readonly typeLabels = ITEM_TYPE_LABELS;
  protected readonly categories = CATEGORY_ORDER;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly modes = Object.keys(TRANSPORT_MODE_LABELS) as TransportMode[];
  protected readonly modeLabels = TRANSPORT_MODE_LABELS;
  /** Built-in currencies, the ones the user added and any already in use. */
  protected readonly currencies = this.store.currencyOptions;

  private readonly trip = this.store.currentTrip()!;
  /** Where a plan that is not a journey happens (a journey's places are in its legs). */
  private readonly initialLocation = this.data.item?.location ?? this.data.location ?? null;
  protected readonly location = signal<Place | null>(this.initialLocation);
  /** The user tried to save: every error shows, not only those of fields already left. */
  protected readonly submitted = signal(false);

  protected readonly form = this.fb.nonNullable.group(
    {
      type: [this.data.item?.type ?? (this.data.type && this.types.includes(this.data.type) ? this.data.type : this.types[0])],
      transportMode: [this.data.item?.transportMode ?? ('flight' as TransportMode)],
      title: [this.data.item?.title ?? '', Validators.required],
      subtitle: [this.data.item?.subtitle ?? ''],
      // A general expense has no day, so no times either.
      date: [this.general ? '' : this.data.item ? (this.data.item.date ?? '') : (this.data.date ?? '')],
      startTime: [this.general ? '' : (this.data.item?.startTime ?? this.data.startTime ?? '')],
      endTime: [this.general ? '' : (this.data.item?.endTime ?? '')],
      endDate: [this.data.item?.endDate ?? ''],
      // A new plan starts in the destination of its day, as the label above the heading says.
      destinationId: [this.data.item ? (this.data.item.destinationId ?? '') : (this.data.destinationId ?? this.dayDestination(this.data.date) ?? '')],
      // A journey: its legs (one for a plain journey).
      legs: this.fb.array<LegGroup>(
        initialLegs(this.data.item ?? { date: this.data.date, startTime: this.data.startTime, origin: this.data.origin, location: this.data.location }).map((l) => legGroup(this.fb, l)),
      ),
      // A converted plan shows the price as it was entered, to correct it.
      amount: [this.data.item ? enteredPrice(this.data.item.cost, this.data.item.costOriginal).amount : 0, [Validators.min(0)]],
      currency: [(this.data.item ? enteredPrice(this.data.item.cost, this.data.item.costOriginal).currency : this.trip.currency) as CurrencyCode],
      // A plan is for every traveller; a general expense is usually one purchase (insurance for everyone, one eSIM).
      quantity: [this.data.item?.quantity ?? (this.general ? 1 : this.trip.travelers), [Validators.min(1)]],
      // Only a general expense shows it: the budget category (a city tax as accommodation).
      category: [(this.data.item ? itemCategory(this.data.item) : 'other') as ExpenseCategory],
      notes: [this.data.item?.notes ?? ''],
    },
    { validators: [timeOrder((): ZonePair => this.zones?.() ?? {}), legsCheck((): string | undefined => this.arrivalZone?.())] },
  );
  protected readonly legs = this.form.controls.legs;

  protected readonly values = signal(this.form.getRawValue());

  /** Above the heading of a new plan: its destination (a journey's arrival, else the one picked or of its day); a general expense, its trip. */
  protected readonly context = computed(() => {
    if (this.general) return formContext(this.trip, this.scenario());
    const v = this.values();
    const destinationId = v.type === 'transport' ? this.destinationId() : v.destinationId || this.store.days().find((d) => d.date === v.date)?.destinationId;
    return formContext(this.trip, this.scenario(), destinationId);
  });

  /** Examples for the title and the detail, by type (and by mode for transport). */
  protected readonly example = computed(() => {
    const v = this.values();
    const base = v.type === 'transport' ? `shared.itemForm.examples.transport.${v.transportMode}` : `shared.itemForm.examples.${v.type}`;
    return { title: `${base}.title`, detail: `${base}.detail` };
  });

  // ------------------------------------------------------------------ a journey's destination

  /**
   * The destination a journey arrives in, deduced from its last leg: the one
   * within 50 km of where it lands, else the destination of the arrival day.
   */
  protected readonly autoDestinationId: Signal<ID | undefined> = computed(() => {
    const last = this.values().legs.at(-1);
    const fallback = this.data.item?.destinationId ?? this.data.destinationId;
    return arrivalDestination(this.scenario()?.destinations ?? [], this.store.days(), last?.to ?? null, last?.arriveDate || last?.departDate || '', fallback);
  });
  /** Chosen by hand: null follows the deduction, '' is "no destination". */
  protected readonly destinationOverride = signal<string | null>(null);
  /** A saved journey whose destination is not the deduced one keeps it, as chosen. */
  // A journey placed in a leg by hand (pinnedLeg) opens with that destination chosen; so does an older one whose destination is not the deduced one.
  private readonly initialOverride: string | null = ((item) =>
    item?.type === 'transport' && item.destinationId && (item.pinnedLeg || item.destinationId !== this.autoDestinationId()) ? item.destinationId : null)(this.data.item);
  protected readonly editingDestination = signal(this.initialOverride !== null);
  protected readonly destinationId: Signal<string> = computed((): string => this.destinationOverride() ?? this.autoDestinationId() ?? '');

  /** Where the last leg lands when it has no place: in its destination's zone. */
  protected readonly arrivalZone: Signal<string | undefined> = computed((): string | undefined => this.scenario()?.destinations.find((d) => d.id === this.destinationId())?.timeZone);

  /** The destination of a day of the trip (of a city visited twice, that day's visit). */
  private dayDestination(date: string | undefined): string | undefined {
    return date ? this.store.days().find((d) => d.date === date)?.destinationId : undefined;
  }

  protected destinationName(id: string | undefined): string {
    return (id && this.destinationLabels().get(id)) || t('shared.itemForm.noDestination');
  }

  protected setDestination(value: string): void {
    this.destinationOverride.set(value === 'auto' ? null : value);
  }

  // ------------------------------------------------------------------ plans that are not journeys

  /** IANA zone of a plan, from its place or destination, like the store does. */
  protected readonly zones: Signal<ZonePair> = computed((): ZonePair => {
    const v = this.values();
    const destination = this.scenario()?.destinations.find((d) => d.id === v.destinationId);
    const zone = zoneAt(this.location() ?? destination) ?? destination?.timeZone;
    return { start: zone, end: zone };
  });

  /** "Actual duration 2h 30m" once the times are complete. */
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
    return from === to ? label : `${label} · ${from} → ${to}`;
  });

  protected readonly isTransport = computed(() => this.values().type === 'transport');
  /** A plan offers an end day only once it already spans days. */
  protected readonly showEndDay = computed(() => !!this.values().date && !!this.values().endDate);
  protected readonly endOptions = computed(() => {
    const v = this.values();
    if (!v.date) return [];
    const days = Math.max(3, v.endDate ? Math.round((Date.parse(v.endDate) - Date.parse(v.date)) / 86_400_000) : 0);
    return Array.from({ length: days }, (_, i) => i + 1).map((n) => {
      const value = addDays(v.date, n);
      return { value, label: `+${n} · ${formatDate(value, { weekday: 'short', day: 'numeric', month: 'short' })}` };
    });
  });

  protected endNextDay(): void {
    const date = this.form.controls.date.value;
    if (date) this.form.controls.endDate.setValue(addDays(date, 1));
  }

  private readonly totalAmount = computed(() => {
    const v = this.values();
    return cents((Number(v.amount) || 0) * (Number(v.quantity) || 1));
  });
  protected readonly total = computed(() => formatMoney(this.totalAmount(), this.values().currency, { decimals: true }));

  /**
   * "25 € ≈ 27 US$ when saved": the unit price in the trip's currency, as saving
   * will store it (an unchanged price keeps the rate it was converted with).
   */
  protected readonly conversion = computed(() => {
    const v = this.values();
    if (v.currency === this.trip.currency) return null;
    const entered = { amount: Number(v.amount) || 0, currency: v.currency };
    const item = this.data.item;
    const { price } = savedPrice(entered, undefined, item && { price: item.cost, original: item.costOriginal }, this.trip.currency, this.store.rates());
    return { from: formatMoney(entered.amount, entered.currency, { decimals: true }), to: formatMoney(price.amount, price.currency, { decimals: true }) };
  });

  /** "Already booked?": the booking and its payments, saved with the plan. */
  protected readonly booking = new BookingEditor(this.fb, this.store, {
    targetId: this.data.item?.id,
    currency: computed(() => this.values().currency),
    amount: this.totalAmount,
    open: this.data.booking,
  });

  constructor() {
    this.destinationOverride.set(this.initialOverride);
    this.form.valueChanges.subscribe(() => this.values.set(this.form.getRawValue()));
    // The confirmed amount of a new booking follows price × quantity until the user changes it.
    this.form.valueChanges.subscribe(() => this.booking.followAmount());
    // An end day only makes sense after the start day.
    this.form.controls.date.valueChanges.subscribe((date) => {
      const end = this.form.controls.endDate.value;
      if (end && (!date || end <= date)) this.form.controls.endDate.setValue('');
      // A new plan's destination follows its day until the user picks one.
      const destination = this.form.controls.destinationId;
      if (!this.data.item && !destination.dirty) destination.setValue(this.dayDestination(date) ?? '');
    });
    // Becoming a journey, or no longer one, keeps the day, times and places.
    let type = this.form.controls.type.value;
    this.form.controls.type.valueChanges.subscribe((next) => {
      if (next === type) return;
      if (next === 'transport') this.toLegs();
      else if (type === 'transport') this.fromLegs();
      type = next;
    });
    // A taxi or a car is a single leg: several legs join into one.
    this.form.controls.transportMode.valueChanges.subscribe((mode) => {
      if (MULTI_LEG_MODES.includes(mode) || this.legs.length < 2) return;
      const merged = mergedLeg(this.legs.getRawValue());
      this.legs.clear();
      this.legs.push(legGroup(this.fb, merged));
      this.legs.markAsDirty();
    });
  }

  /** The plan's day, times and place as the ends of the journey. */
  private toLegs(): void {
    const v = this.form.getRawValue();
    const first = this.legs.at(0);
    const last = this.legs.at(this.legs.length - 1);
    first.patchValue({ departDate: v.date, departTime: v.startTime });
    last.patchValue({ arriveDate: v.endDate || v.date, arriveTime: v.endTime, to: last.controls.to.value ?? this.location() });
  }

  /** A journey's ends as a plan's day, times, place and destination. */
  private fromLegs(): void {
    const j = journeyFields(this.legs.getRawValue());
    this.form.patchValue({ date: j.date ?? '', startTime: j.startTime ?? '', endTime: j.endTime ?? '', endDate: j.endDate ?? '', destinationId: this.destinationId() });
    if (j.location) this.location.set(j.location);
  }

  /** Errors show once the field was left, or after trying to save; never just for opening the form. */
  protected showError(control: AbstractControl): boolean {
    return control.invalid && (control.touched || this.submitted());
  }

  /** The end time is the one that is wrong: its error waits until that field is left. */
  protected showTimeError(): boolean {
    return !!this.form.errors?.['timeOrder'] && (this.form.controls.endTime.touched || this.submitted());
  }

  protected iconFor(type: ItemType) {
    return itemIcon({ type, transportMode: this.form.controls.transportMode.value });
  }

  protected pickPlace(r: GeoResult): void {
    this.location.set({ name: r.name, lat: r.lat, lng: r.lng });
    if (!this.form.controls.title.value) this.form.controls.title.setValue(r.name);
  }

  protected async save(): Promise<void> {
    this.submitted.set(true);
    this.form.markAllAsTouched();
    const bookingValid = this.booking.valid();
    if (this.form.invalid || !bookingValid) {
      // Leave the user on the first field to fix.
      queueMicrotask(() => this.host.nativeElement.querySelector<HTMLElement>('input.ng-invalid, select.ng-invalid, [aria-invalid="true"], .legs-error')?.focus());
      return;
    }
    const change = this.booking.change();
    if (change.kind === 'remove' && !(await confirmRemoveBooking(this.dialogs, change.provider))) return;
    const v = this.form.getRawValue();
    // A journey's day, times and places are its legs' (and its legs, when there are several).
    const when =
      v.type === 'transport' && !this.general
        ? {
            ...journeyFields(v.legs),
            destinationId: this.destinationId() || undefined,
            // A destination chosen by hand ("Change") puts the journey in that leg of Route & logistics, whatever its date.
            pinnedLeg: this.destinationOverride() ? true : undefined,
          }
        : {
            date: v.date || undefined,
            startTime: v.startTime || undefined,
            endTime: v.endTime || undefined,
            endDate: v.date && v.endDate && v.endDate > v.date ? v.endDate : undefined,
            destinationId: v.destinationId || undefined,
            location: this.location() ?? undefined,
            origin: undefined,
            // Always set, so a journey that becomes a plan loses its legs and its leg.
            segments: undefined,
            pinnedLeg: undefined,
          };
    // A general expense keeps the category picked here; a plan given a day counts in its type.
    const category = this.general ? v.category : when.date ? undefined : this.data.item?.category;
    const id = this.store.saveItem(
      {
        id: this.data.item?.id,
        type: v.type,
        transportMode: v.type === 'transport' ? v.transportMode : undefined,
        title: v.title.trim(),
        subtitle: v.subtitle.trim() || undefined,
        ...when,
        // The price as entered; the store converts it to the trip's currency and keeps this as the original.
        cost: { amount: Number(v.amount) || 0, currency: v.currency },
        costOriginal: undefined,
        quantity: Math.max(1, Number(v.quantity) || 1),
        category,
        notes: v.notes.trim() || undefined,
      },
      // A new plan and its booking are one change; an edited plan saves its booking after it.
      !this.data.item && change.kind === 'set' ? change.booking : undefined,
    );
    if (this.data.item && change.kind !== 'none') this.store.saveBooking('item', id, change.kind === 'set' ? change.booking : null);
    this.ref.close(id);
  }
}
