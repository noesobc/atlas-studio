import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, Signal, signal } from '@angular/core';
import { AbstractControl, FormArray, FormBuilder, FormGroup, FormControl, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { GeoResult } from '../../core/geocoding.service';
import {
  addDays,
  arrivalDayIssue,
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  CurrencyCode,
  diffDays,
  enteredPrice,
  ExpenseCategory,
  formatDate,
  formatMinutes,
  formatMoney,
  ID,
  inferArrivalDate,
  ISODate,
  itemCategory,
  ITEM_TYPE_LABELS,
  ItemType,
  ItineraryItem,
  MAX_SEGMENTS,
  Place,
  realMinutes,
  savedPrice,
  toInstant,
  TRANSPORT_MODE_LABELS,
  TransportMode,
  TransportSegment,
  zoneAt,
  zoneShortName,
} from '@atlas/domain';
import { DialogService } from '../../shared/dialog/dialog.service';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { dialogFormId, ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { DayPipe, MoneyPipe, PluralPipe } from '../../shared/pipes';
import { PlaceSearchComponent } from '../../shared/place-search.component';
import { itemIcon } from '../../shared/ui-helpers';
import { AtlasStore, BookingInput } from '../../state/atlas.store';
import { BookingData, BookingDialog } from './booking.dialog';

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
}

/**
 * Arrival must follow departure in real time: each time is local to its place,
 * so a dated item is compared through its zones (15:45 in San José → 10:30 next
 * day in Zurich is fine). Without a date it falls back to plain clock order.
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

/** A stop of a journey: where it is, when the traveller lands and leaves, and the leg that leaves it. */
type StopGroup = FormGroup<{
  place: FormControl<Place | null>;
  arriveDate: FormControl<string>;
  arriveTime: FormControl<string>;
  departDate: FormControl<string>;
  departTime: FormControl<string>;
  leaveAirport: FormControl<boolean>;
  carrier: FormControl<string>;
  number: FormControl<string>;
}>;
type StopValue = ReturnType<StopGroup['getRawValue']>;
type StopContext = { zones: ZonePair; origin: Place | null; location: Place | null };

/**
 * A journey with stops needs both ends, and each stop its place and times; then
 * every time follows the one before in real time (each local to its place).
 */
function stopsCheck(context: () => StopContext | null) {
  return (group: AbstractControl): ValidationErrors | null => {
    const v = group.value as { type: ItemType; date: string; startTime: string; endTime: string; endDate: string; stops?: StopValue[] };
    if (v.type !== 'transport' || !v.stops?.length) return null;
    const c = context();
    if (!c) return null;
    if (!v.date || !v.startTime || !v.endTime || !c.origin || !c.location) return { stopsNeedEnds: true };
    if (v.stops.some((s) => !s.place || !s.arriveDate || !s.arriveTime || !s.departDate || !s.departTime)) return { stopsIncomplete: true };
    const times = [
      toInstant(v.date, v.startTime, c.zones.start),
      ...v.stops.flatMap((s) => [toInstant(s.arriveDate, s.arriveTime, zoneAt(s.place)), toInstant(s.departDate, s.departTime, zoneAt(s.place))]),
      toInstant(v.endDate || v.date, v.endTime, c.zones.end),
    ];
    return times.some((time, i) => i > 0 && time <= times[i - 1]) ? { stopOrder: true } : null;
  };
}

type PaymentGroup = FormGroup<{ concept: FormControl<string>; amount: FormControl<number>; dueDate: FormControl<string>; paid: FormControl<boolean> }>;

const cents = (n: number) => Math.round(n * 100) / 100;

@Component({
  selector: 'app-item-form-dialog',
  imports: [TranslocoPipe, ReactiveFormsModule, ModalComponent, IconComponent, PlaceSearchComponent, DayPipe, MoneyPipe, PluralPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <app-modal
      [wide]="true"
      [eyebrow]="(data.item ? (general ? 'shared.itemForm.eyebrow.editExpense' : 'shared.itemForm.eyebrow.edit') : general ? 'shared.itemForm.eyebrow.newExpense' : 'shared.itemForm.eyebrow.newPlan') | transloco"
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
                  <option [value]="d.id">{{ d.name }}</option>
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
          <label class="field" [class.invalid]="showTimeError()">{{ (isTransport() ? 'shared.fields.arrival' : 'shared.fields.end') | transloco }}<input type="time" formControlName="endTime" name="endTime" autocomplete="off" [attr.aria-invalid]="showTimeError()" /></label>
        </div>
        }
        @if (isTransport() && !general) {
          <div class="form-row">
            <div class="field">
              {{ 'shared.itemForm.origin' | transloco }}
              <app-place-search
                [label]="'shared.itemForm.origin' | transloco"
                [value]="origin()?.name ?? null"
                [clearLabel]="'shared.itemForm.removeOrigin' | transloco"
                [placeholder]="'shared.itemForm.originPlaceholder' | transloco"
                (picked)="pickOrigin($event)"
                (cleared)="setOrigin(null)"
              />
              @if (!origin()) {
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

          <!-- Stops: each one splits the journey into legs; the times above are the first departure and the final arrival. -->
          <section class="stops" [attr.aria-label]="'shared.itemForm.stops.title' | transloco">
            @if (stops.length) {
              <div class="leg-edit">
                <span class="leg-label">{{ legLabel(0) }}</span>
                <div class="form-row">
                  <label class="field">{{ 'shared.itemForm.stops.carrier' | transloco }}<input formControlName="carrier" name="carrier-0" autocomplete="off" /></label>
                  <label class="field">{{ 'shared.itemForm.stops.number' | transloco }}<input formControlName="number" name="number-0" autocomplete="off" /></label>
                </div>
              </div>
            }
            <div formArrayName="stops">
              @for (stop of stops.controls; track stop; let i = $index) {
                <fieldset class="stop-edit" [formGroupName]="i">
                  <legend>
                    <app-icon name="pin" />
                    {{ 'shared.itemForm.stops.stop' | transloco: { n: i + 1 } }}
                    @if (layoverLength(i); as length) {
                      <span class="stop-length">· {{ length }}</span>
                    }
                  </legend>
                  <button type="button" class="icon-button plain remove-stop" (click)="removeStop(i)" [attr.aria-label]="'shared.itemForm.stops.remove' | transloco: { n: i + 1 }">
                    <app-icon name="trash" />
                  </button>
                  <div class="field">
                    {{ 'shared.itemForm.stops.place' | transloco }}
                    <app-place-search
                      [label]="'shared.itemForm.stops.place' | transloco"
                      [value]="stop.controls.place.value?.name ?? null"
                      [clearLabel]="'shared.itemForm.stops.clearPlace' | transloco"
                      [placeholder]="'shared.itemForm.stops.placePlaceholder' | transloco"
                      (picked)="setStopPlace(i, { name: $event.name, lat: $event.lat, lng: $event.lng })"
                      (cleared)="setStopPlace(i, null)"
                    />
                  </div>
                  <div class="form-row stop-times">
                    <div class="field">
                      <span [id]="formId + '-arrive-' + i">{{ 'shared.itemForm.stops.arrives' | transloco }}</span>
                      <div class="day-time">
                        <select formControlName="arriveDate" [name]="'arriveDate-' + i" [attr.aria-labelledby]="formId + '-arrive-' + i" (change)="markDayManual(stop.controls.arriveDate)">
                          @for (o of stopDays(); track o.value) {
                            <option [value]="o.value">{{ o.label }}</option>
                          }
                        </select>
                        <input type="time" formControlName="arriveTime" [name]="'arriveTime-' + i" autocomplete="off" [attr.aria-labelledby]="formId + '-arrive-' + i" />
                      </div>
                    </div>
                    <div class="field">
                      <span [id]="formId + '-depart-' + i">{{ 'shared.itemForm.stops.departs' | transloco }}</span>
                      <div class="day-time">
                        <select formControlName="departDate" [name]="'departDate-' + i" [attr.aria-labelledby]="formId + '-depart-' + i" (change)="markDayManual(stop.controls.departDate)">
                          @for (o of stopDays(); track o.value) {
                            <option [value]="o.value">{{ o.label }}</option>
                          }
                        </select>
                        <input type="time" formControlName="departTime" [name]="'departTime-' + i" autocomplete="off" [attr.aria-labelledby]="formId + '-depart-' + i" />
                      </div>
                    </div>
                  </div>
                  <label class="check-field stop-check">
                    <input type="checkbox" formControlName="leaveAirport" [name]="'leaveAirport-' + i" />
                    <span>
                      <strong>{{ 'shared.itemForm.stops.leaveAirport' | transloco }}</strong>
                      <small>{{ 'shared.itemForm.stops.leaveAirportHint' | transloco }}</small>
                    </span>
                  </label>
                  <div class="leg-edit">
                    <span class="leg-label">{{ legLabel(i + 1) }}</span>
                    <div class="form-row">
                      <label class="field">{{ 'shared.itemForm.stops.carrier' | transloco }}<input formControlName="carrier" [name]="'carrier-' + (i + 1)" autocomplete="off" /></label>
                      <label class="field">{{ 'shared.itemForm.stops.number' | transloco }}<input formControlName="number" [name]="'number-' + (i + 1)" autocomplete="off" /></label>
                    </div>
                  </div>
                </fieldset>
              }
            </div>
            @if (stopsError(); as key) {
              <p class="field-error inline-error stops-error" role="alert" tabindex="-1">{{ key | transloco }}</p>
            }
            @if (stops.length < maxStops) {
              <button type="button" class="link-button add-stop" [disabled]="!values().date" (click)="addStop()"><app-icon name="plus" /> {{ 'shared.itemForm.stops.add' | transloco }}</button>
              @if (!values().date) {
                <small class="stops-hint">{{ 'shared.itemForm.stops.needsDate' | transloco }}</small>
              }
            }
          </section>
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
        <!-- Arriving before leaving is the time error below; a journey over 72 hours is the only other issue. -->
        @if (!form.errors?.['timeOrder'] && arrivalIssue(); as m) {
          <p class="notice arrival-mismatch" role="status">
            <app-icon name="warning" />
            <span>{{ 'shared.arrivalCheck.tooLong' | transloco: { chosen: (m.chosen | day: 'medium'), duration: m.duration } }}</span>
            <button type="button" class="link-button" (click)="useSuggestedArrival()">{{ 'shared.arrivalCheck.use' | transloco: { date: (m.suggested | day: 'medium') } }}</button>
          </p>
        }
        @if (showTimeError()) {
          <p class="field-error inline-error">
            {{ (isTransport() ? 'shared.itemForm.arrivalBeforeDeparture' : 'shared.itemForm.endBeforeStart') | transloco }}
            @if (values().date) {
              <button type="button" class="link-button" (click)="arriveNextDay()">{{ (isTransport() ? 'shared.itemForm.arrivesNextDay' : 'shared.itemForm.endsNextDay') | transloco }}</button>
            }
          </p>
        }

        @if (!general) {
        <div class="field">
          {{ (isTransport() ? 'shared.itemForm.arrivalPlace' : 'shared.itemForm.mapLocation') | transloco }}
          <app-place-search
            [label]="(isTransport() ? 'shared.itemForm.arrivalPlace' : 'shared.itemForm.mapLocation') | transloco"
            [value]="location()?.name ?? null"
            [clearLabel]="'shared.itemForm.removeLocation' | transloco"
            [placeholder]="'shared.itemForm.locationPlaceholder' | transloco"
            (picked)="pickPlace($event)"
            (cleared)="setLocation(null)"
          />
          @if (location(); as l) {
            <small class="coords">{{ l.lat.toFixed(4) }}, {{ l.lng.toFixed(4) }}</small>
          } @else {
            <small>{{ 'shared.itemForm.noLocation' | transloco }}</small>
          }
        </div>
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

        @if (data.item) {
          <div class="booking-summary">
            <span class="tile"><app-icon name="ticket" /></span>
            <div>
              @if (booking(); as b) {
                <strong>{{ 'shared.itemForm.booking.bookedWith' | transloco: { provider: b.reservation.provider, amount: (b.reservation.amount.amount | money: b.reservation.amount.currency : true) } }}</strong>
                <small>
                  @if (b.pending) {
                    {{ b.pending | plural: 'pendingPayment' }}
                  } @else if (b.payments) {
                    {{ 'shared.itemForm.booking.allPaid' | transloco }}
                  } @else {
                    {{ 'shared.itemForm.booking.noPaymentsRecorded' | transloco }}
                  }
                </small>
              } @else {
                <strong>{{ 'shared.itemForm.booking.notBooked' | transloco }}</strong>
              }
            </div>
            <button type="button" class="secondary-button" (click)="openBooking()">
              {{ (booking() ? 'studio.agenda.bookingAndPayments' : 'budget.expenses.confirmBooking') | transloco }}
            </button>
          </div>
          @if (booking()) {
            <p class="notice"><app-icon name="info" /> {{ 'shared.itemForm.booking.priceNote' | transloco }}</p>
          }
        } @else {
          <div class="booking-section" [formGroup]="bookingForm">
            <label class="switch-field">
              <input type="checkbox" role="switch" formControlName="booked" name="booked" />
              <span>
                <strong>{{ 'shared.itemForm.booking.toggle' | transloco }}</strong>
                <small>{{ 'shared.itemForm.booking.toggleHint' | transloco }}</small>
              </span>
            </label>

            @if (bookingValues().booked) {
              <div class="form-row">
                <label class="field">
                  <span>{{ 'studio.alternatives.form.provider' | transloco }} <span class="req" aria-hidden="true">*</span></span>
                  <input formControlName="provider" name="provider" required autocomplete="off" [placeholder]="'shared.booking.providerPlaceholder' | transloco" [attr.aria-invalid]="showError(bookingForm.controls.provider)" />
                  @if (showError(bookingForm.controls.provider)) {
                    <span class="field-error">{{ 'shared.itemForm.booking.providerRequired' | transloco }}</span>
                  }
                </label>
                <label class="field">{{ 'shared.booking.code' | transloco }}<input formControlName="code" name="code" autocomplete="off" /></label>
              </div>
              <label class="field">
                <span>{{ 'shared.booking.confirmedAmount' | transloco }} ({{ values().currency }}) <span class="req" aria-hidden="true">*</span></span>
                <input type="number" min="0" step="0.01" formControlName="amount" name="bookingAmount" required autocomplete="off" inputmode="decimal" />
                <small>{{ 'shared.itemForm.booking.amountHint' | transloco }}</small>
              </label>

              <div class="subhead">
                <span>{{ 'shared.itemForm.booking.payments' | transloco }}</span>
                <button type="button" class="link-button" (click)="addPayment()"><app-icon name="plus" /> {{ 'shared.booking.addPayment' | transloco }}</button>
              </div>
              <div class="payment-edit-list" formArrayName="payments">
                @for (p of payments.controls; track p; let i = $index) {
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
                    <label class="field">{{ 'shared.booking.dueDate' | transloco }}<input type="date" formControlName="dueDate" [name]="'dueDate-' + i" autocomplete="off" /></label>
                    <label class="paid-check"><input type="checkbox" formControlName="paid" [name]="'paid-' + i" /> {{ 'shared.itemForm.booking.paid' | transloco }}</label>
                    <button type="button" class="icon-button plain" (click)="removePayment(i)" [attr.aria-label]="'shared.booking.deletePayment' | transloco"><app-icon name="trash" /></button>
                  </fieldset>
                } @empty {
                  <p class="notice"><app-icon name="info" /> {{ 'shared.itemForm.booking.noPayments' | transloco }}</p>
                }
              </div>
              @if (showPaymentError()) {
                <p class="field-error inline-error" role="alert">{{ 'shared.itemForm.booking.paymentInvalid' | transloco }}</p>
              }
              @if (paymentsExceed(); as e) {
                <p class="field-error inline-error" role="alert">{{ 'shared.itemForm.booking.paymentsExceed' | transloco: e }}</p>
              }
            }
          </div>
        }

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
    return this.form.dirty || this.bookingForm.dirty || this.location() !== (this.data.item?.location ?? this.data.location ?? null) || this.origin() !== (this.data.item?.origin ?? this.data.origin ?? null);
  }

  protected readonly store = inject(AtlasStore);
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
  protected readonly location = signal<Place | null>(this.data.item?.location ?? this.data.location ?? null);
  protected readonly origin = signal<Place | null>(this.data.item?.origin ?? this.data.origin ?? null);
  /** The user tried to save: every error shows, not only those of fields already left. */
  protected readonly submitted = signal(false);
  /** The user picked the arrival day by hand: stop inferring it. */
  private endDateManual = ((i) => !!i?.endDate && !!i.date && !!i.startTime && !!i.endTime && inferArrivalDate(i.date, i.startTime, i.endTime, i.startZone, i.endZone) !== i.endDate)(this.data.item);
  private inferring = false;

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
      destinationId: [this.data.item?.destinationId ?? this.data.destinationId ?? ''],
      // A converted plan shows the price as it was entered, to correct it.
      amount: [this.data.item ? enteredPrice(this.data.item.cost, this.data.item.costOriginal).amount : 0, [Validators.min(0)]],
      currency: [(this.data.item ? enteredPrice(this.data.item.cost, this.data.item.costOriginal).currency : this.trip.currency) as CurrencyCode],
      // A plan is for every traveller; a general expense is usually one purchase (insurance for everyone, one eSIM).
      quantity: [this.data.item?.quantity ?? (this.general ? 1 : this.trip.travelers), [Validators.min(1)]],
      // Only a general expense shows it: the budget category (a city tax as accommodation).
      category: [(this.data.item ? itemCategory(this.data.item) : 'other') as ExpenseCategory],
      notes: [this.data.item?.notes ?? ''],
      // The first leg's carrier and number; each stop holds those of the leg that leaves it.
      carrier: [this.data.item?.segments?.[0]?.carrier ?? ''],
      number: [this.data.item?.segments?.[0]?.number ?? ''],
      stops: this.fb.array<StopGroup>(this.initialStops()),
    },
    {
      validators: [
        timeOrder((): ZonePair => this.zones?.() ?? {}),
        stopsCheck(() => (this.zones ? { zones: this.zones(), origin: this.origin(), location: this.location() } : null)),
      ],
    },
  );
  protected readonly stops = this.form.controls.stops;
  protected readonly maxStops = MAX_SEGMENTS - 1;
  /** Stop days the user picked by hand: no longer inferred from the times. */
  private readonly manualDays = new WeakSet<AbstractControl>();

  /** "Already booked?" on a new plan: the booking and its payments, saved with it. */
  protected readonly bookingForm = this.fb.nonNullable.group({
    booked: [false],
    provider: ['', Validators.required],
    code: [''],
    amount: [0, [Validators.required, Validators.min(0)]],
    payments: this.fb.array<PaymentGroup>([]),
  });
  protected readonly payments = this.bookingForm.controls.payments;

  protected readonly values = signal(this.form.getRawValue());
  protected readonly bookingValues = signal(this.bookingForm.getRawValue());

  /** Examples for the title and the detail, by type (and by mode for transport). */
  protected readonly example = computed(() => {
    const v = this.values();
    const base = v.type === 'transport' ? `shared.itemForm.examples.transport.${v.transportMode}` : `shared.itemForm.examples.${v.type}`;
    return { title: `${base}.title`, detail: `${base}.detail` };
  });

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

  /** The booking of the plan being edited, with how many payments are still due. */
  protected readonly booking = computed(() => {
    const id = this.data.item?.id;
    const reservation = id ? this.store.reservationFor(id) : undefined;
    if (!reservation) return null;
    const payments = this.store.currentTrip()!.payments.filter((p) => p.reservationId === reservation.id);
    return { reservation, payments: payments.length, pending: payments.filter((p) => !p.paidAt).length };
  });

  /** Payments that add up to more than what was booked. */
  protected readonly paymentsExceed = computed(() => {
    const b = this.bookingValues();
    if (!b.booked) return null;
    const paid = cents(b.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0));
    const amount = Number(b.amount) || 0;
    if (paid <= amount) return null;
    const currency = this.values().currency;
    return { paid: formatMoney(paid, currency, { decimals: true }), amount: formatMoney(amount, currency, { decimals: true }) };
  });

  /** Methods, not computed signals: "touched" changes on blur, which no signal tracks. */
  protected showPaymentError(): boolean {
    return this.payments.controls.some((p) => p.invalid && (this.submitted() || p.touched));
  }

  constructor() {
    this.form.valueChanges.subscribe(() => this.values.set(this.form.getRawValue()));
    this.bookingForm.valueChanges.subscribe(() => this.bookingValues.set(this.bookingForm.getRawValue()));
    // The confirmed amount follows price × quantity until the user changes it.
    this.form.valueChanges.subscribe(() => {
      if (!this.bookingForm.controls.amount.dirty) this.bookingForm.controls.amount.setValue(this.totalAmount());
    });
    this.bookingForm.controls.amount.setValue(this.totalAmount());
    // An arrival day only makes sense after the departure day.
    let previousDate = this.form.controls.date.value;
    this.form.controls.date.valueChanges.subscribe((date) => {
      // Another departure day moves the stops' days with it.
      if (previousDate && date && date !== previousDate) {
        const days = diffDays(previousDate, date);
        for (const group of this.stops.controls) {
          for (const control of [group.controls.arriveDate, group.controls.departDate]) {
            if (control.value) control.setValue(addDays(control.value, days), { emitEvent: false });
          }
        }
        const end = this.form.controls.endDate.value;
        if (end && this.stops.length) {
          this.inferring = true;
          this.form.controls.endDate.setValue(addDays(end, days), { emitEvent: false });
          this.inferring = false;
        }
      }
      if (date) previousDate = date;
      const end = this.form.controls.endDate.value;
      if (end && (!date || end <= date)) this.form.controls.endDate.setValue('');
    });
    this.form.controls.endDate.valueChanges.subscribe(() => {
      if (!this.inferring) this.endDateManual = true;
    });
    for (const c of ['date', 'startTime', 'endTime', 'destinationId', 'type', 'stops'] as const) {
      (this.form.controls[c].valueChanges as Observable<unknown>).subscribe(() => queueMicrotask(() => this.inferArrival()));
    }
  }

  private stopGroup(s: Partial<StopValue> = {}): StopGroup {
    return this.fb.nonNullable.group({
      place: this.fb.control<Place | null>(s.place ?? null),
      arriveDate: [s.arriveDate ?? ''],
      arriveTime: [s.arriveTime ?? ''],
      departDate: [s.departDate ?? ''],
      departTime: [s.departTime ?? ''],
      leaveAirport: [s.leaveAirport ?? false],
      carrier: [s.carrier ?? ''],
      number: [s.number ?? ''],
    });
  }

  /** The saved legs as stops: each leg but the last lands at one. Their days count as chosen. */
  private initialStops(): StopGroup[] {
    const legs = this.data.item?.segments ?? [];
    return legs.slice(0, -1).map((leg, i) => {
      const next = legs[i + 1];
      const group = this.stopGroup({
        place: leg.to,
        arriveDate: leg.arriveDate,
        arriveTime: leg.arriveTime,
        departDate: next.departDate,
        departTime: next.departTime,
        leaveAirport: !!leg.leaveAirport,
        carrier: next.carrier ?? '',
        number: next.number ?? '',
      });
      // manualDays is not created yet while the form is built: mark them after.
      queueMicrotask(() => {
        this.manualDays.add(group.controls.arriveDate);
        this.manualDays.add(group.controls.departDate);
      });
      return group;
    });
  }

  /** A new stop before the final arrival, on the day the journey is at by then. */
  protected addStop(): void {
    const v = this.form.getRawValue();
    if (!v.date || this.stops.length >= this.maxStops) return;
    const day = v.stops.at(-1)?.departDate || v.date;
    this.stops.push(this.stopGroup({ arriveDate: day, departDate: day }));
    this.stops.markAsDirty();
    this.form.updateValueAndValidity();
    // Straight to the new stop's place.
    queueMicrotask(() => this.host.nativeElement.querySelectorAll<HTMLElement>('.stop-edit .place-search input').item(this.stops.length - 1)?.focus());
  }

  /** The legs around the stop join again: the leg that left it goes with it. */
  protected removeStop(index: number): void {
    this.stops.removeAt(index);
    this.stops.markAsDirty();
    this.inferArrival();
  }

  protected setStopPlace(index: number, place: Place | null): void {
    const control = this.stops.at(index).controls.place;
    control.setValue(place);
    control.markAsDirty();
    this.inferArrival();
  }

  protected markDayManual(control: AbstractControl): void {
    this.manualDays.add(control);
  }

  /** "Leg 2 · Zurich → Tokyo": where a leg starts and ends, as far as it is known. */
  protected legLabel(index: number): string {
    const stops = this.values().stops;
    const from = index === 0 ? this.origin()?.name : stops[index - 1]?.place?.name;
    const to = index === stops.length ? this.location()?.name : stops[index]?.place?.name;
    return t('shared.itemForm.stops.leg', { n: index + 1, from: from ?? '…', to: to ?? '…' });
  }

  /** "12h" at a stop, once its times are complete and in order. */
  protected layoverLength(index: number): string {
    const s = this.values().stops[index];
    if (!s?.arriveDate || !s.arriveTime || !s.departDate || !s.departTime) return '';
    const zone = zoneAt(s.place);
    const minutes = Math.round(toInstant(s.departDate, s.departTime, zone).diff(toInstant(s.arriveDate, s.arriveTime, zone), 'minutes').minutes);
    return minutes > 0 ? formatMinutes(minutes) : '';
  }

  /** The departure day and the next ones, for the stop days; always including the chosen ones. */
  protected readonly stopDays = computed(() => {
    const v = this.values();
    if (!v.date) return [];
    const chosen = v.stops.flatMap((s) => [s.arriveDate, s.departDate]).filter(Boolean);
    const last = Math.max(3, ...chosen.map((d) => diffDays(v.date, d)));
    return Array.from({ length: last + 1 }, (_, n) => {
      const value = addDays(v.date, n);
      return { value, label: `${n ? `+${n} · ` : ''}${formatDate(value, { weekday: 'short', day: 'numeric', month: 'short' })}` };
    });
  });

  /** The stops' error key, once a stop field was left or after trying to save. */
  protected stopsError(): string | null {
    const errors = this.form.errors;
    const key = errors?.['stopsNeedEnds'] ? 'needsEnds' : errors?.['stopsIncomplete'] ? 'incomplete' : errors?.['stopOrder'] ? 'order' : null;
    if (!key) return null;
    return this.submitted() || this.stops.touched ? `shared.itemForm.stops.${key}` : null;
  }

  /**
   * Infers each stop's days from the times before it (a 23:10 departure that
   * lands at 06:30 lands the next day), unless the user picked the day.
   */
  private inferStopDays(): void {
    const v = this.form.getRawValue();
    if (v.type !== 'transport' || !v.date || !v.startTime || !this.stops.length) return;
    let prev = { date: v.date, time: v.startTime, zone: this.zones().start };
    for (const group of this.stops.controls) {
      const s = group.getRawValue();
      const zone = zoneAt(s.place);
      for (const [dateControl, time] of [
        [group.controls.arriveDate, s.arriveTime],
        [group.controls.departDate, s.departTime],
      ] as const) {
        if (!time) continue;
        if (!this.manualDays.has(dateControl)) dateControl.setValue(inferArrivalDate(prev.date, prev.time, time, prev.zone, zone), { emitEvent: false });
        prev = { date: dateControl.value || prev.date, time, zone };
      }
    }
    this.values.set(this.form.getRawValue());
  }

  /** The legs to save, from the ends and the stops; none without stops. */
  private segments(v: ReturnType<typeof this.form.getRawValue>): TransportSegment[] | undefined {
    const origin = this.origin();
    const location = this.location();
    if (v.type !== 'transport' || !v.stops.length || !v.date || !origin || !location) return undefined;
    const { start, end } = this.zones();
    const points = [
      { place: origin, date: v.date, time: v.startTime, zone: start },
      ...v.stops.map((s) => ({ place: s.place!, date: s.arriveDate, time: s.arriveTime, zone: undefined as string | undefined })),
    ];
    const departures = [{ date: v.date, time: v.startTime, zone: start, carrier: v.carrier, number: v.number }, ...v.stops.map((s) => ({ date: s.departDate, time: s.departTime, zone: undefined, carrier: s.carrier, number: s.number }))];
    const arrivals = [...v.stops.map((s) => ({ place: s.place!, date: s.arriveDate, time: s.arriveTime, zone: undefined as string | undefined, leaveAirport: s.leaveAirport })), { place: location, date: v.endDate && v.endDate > v.date ? v.endDate : v.date, time: v.endTime, zone: end, leaveAirport: false }];
    return arrivals.map((arrive, i) => {
      const depart = departures[i];
      const leg: TransportSegment = { from: points[i].place, to: arrive.place, departDate: depart.date, departTime: depart.time, arriveDate: arrive.date, arriveTime: arrive.time };
      if (depart.zone) leg.departZone = depart.zone;
      if (arrive.zone) leg.arriveZone = arrive.zone;
      if (depart.carrier.trim()) leg.carrier = depart.carrier.trim();
      if (depart.number.trim()) leg.number = depart.number.trim();
      if (arrive.leaveAirport) leg.leaveAirport = true;
      return leg;
    });
  }

  /** Errors show once the field was left, or after trying to save; never just for opening the form. */
  protected showError(control: AbstractControl): boolean {
    return control.invalid && (control.touched || this.submitted());
  }

  /** The end (or arrival) time is the one that is wrong: its error waits until that field is left. */
  protected showTimeError(): boolean {
    return !!this.form.errors?.['timeOrder'] && (this.form.controls.endTime.touched || this.submitted());
  }

  /** Sets the arrival day from the zones (15:45 GMT-6 → 10:30 CEST lands the next day) unless the user chose one. */
  private inferArrival(): void {
    this.inferStopDays();
    const v = this.form.getRawValue();
    if (!this.endDateManual && v.type === 'transport' && v.date && v.startTime && v.endTime) {
      const { start, end } = this.zones();
      // With stops, the last leg leaves the last stop.
      const last = v.stops.at(-1);
      const arrival =
        last?.departDate && last.departTime ? inferArrivalDate(last.departDate, last.departTime, v.endTime, zoneAt(last.place), end) : inferArrivalDate(v.date, v.startTime, v.endTime, start, end);
      this.inferring = true;
      this.form.controls.endDate.setValue(arrival > v.date ? arrival : '');
      this.inferring = false;
    }
    // Zones may have changed without a form event.
    this.form.updateValueAndValidity();
  }

  /**
   * An arrival day that makes the journey longer than 72 hours. Any later day
   * with a plausible duration is fine: a long-haul flight with a layover
   * arrives a day after the first guess (see arrivalDayIssue).
   */
  protected readonly arrivalIssue = computed(() => {
    const v = this.values();
    if (v.type !== 'transport' || !v.date || !v.startTime || !v.endTime) return null;
    const { start, end } = this.zones();
    const issue = arrivalDayIssue({ type: 'transport', date: v.date, endDate: v.endDate || undefined, startTime: v.startTime, endTime: v.endTime, startZone: start, endZone: end });
    return issue?.reason === 'tooLong' ? { ...issue, chosen: v.endDate || v.date, duration: formatMinutes(issue.minutes) } : null;
  });

  protected useSuggestedArrival(): void {
    const m = this.arrivalIssue();
    const date = this.form.controls.date.value;
    if (!m || !date) return;
    this.endDateManual = false;
    this.inferring = true;
    this.form.controls.endDate.setValue(m.suggested > date ? m.suggested : '');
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
    const v = this.values();
    const date = v.date;
    if (!date) return [];
    // A journey with stops may arrive later: up to three days after the last stop, and the day already chosen.
    const lastStop = v.stops.reduce((latest, s) => Math.max(latest, s.departDate ? diffDays(date, s.departDate) : 0), 0);
    const days = Math.max(lastStop + 3, v.endDate ? diffDays(date, v.endDate) : 0);
    return Array.from({ length: days }, (_, i) => i + 1).map((n) => {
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

  /** A new payment for what is not covered yet. */
  protected addPayment(): void {
    const b = this.bookingForm.getRawValue();
    const covered = b.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    this.payments.push(
      this.fb.nonNullable.group({
        concept: [t('shared.booking.payment'), Validators.required],
        amount: [cents(Math.max(0, (Number(b.amount) || 0) - covered)), [Validators.required, Validators.min(0.01)]],
        dueDate: [''],
        paid: [false],
      }),
    );
    this.payments.markAsDirty();
  }

  protected removePayment(index: number): void {
    this.payments.removeAt(index);
    this.payments.markAsDirty();
  }

  /** The existing booking dialog, for the saved plan (with its comparison, the chosen option). */
  protected openBooking(): void {
    const id = this.data.item?.id;
    if (id) this.dialogs.open<void, BookingData>(BookingDialog, { targetType: 'item', targetId: id });
  }

  protected save(): void {
    this.submitted.set(true);
    this.form.markAllAsTouched();
    const booked = !this.data.item && this.bookingForm.controls.booked.value;
    if (booked) this.bookingForm.markAllAsTouched();
    if (this.form.invalid || (booked && (this.bookingForm.invalid || this.paymentsExceed()))) {
      // Leave the user on the first field to fix.
      queueMicrotask(() => this.host.nativeElement.querySelector<HTMLElement>('input.ng-invalid, select.ng-invalid, .stops-error')?.focus());
      return;
    }
    const v = this.form.getRawValue();
    // A general expense keeps the category picked here; a plan given a day counts in its type.
    const category = this.general ? v.category : v.date ? undefined : this.data.item?.category;
    const id = this.store.saveItem(
      {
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
        // Always set, so removing the last stop clears the saved legs.
        segments: this.segments(v),
        // The price as entered; the store converts it to the trip's currency and keeps this as the original.
        cost: { amount: Number(v.amount) || 0, currency: v.currency },
        costOriginal: undefined,
        quantity: Math.max(1, Number(v.quantity) || 1),
        category,
        notes: v.notes.trim() || undefined,
      },
      booked ? this.bookingInput(v.currency) : undefined,
    );
    this.ref.close(id);
  }

  private bookingInput(currency: CurrencyCode): BookingInput {
    const b = this.bookingForm.getRawValue();
    return {
      provider: b.provider.trim(),
      confirmationCode: b.code.trim() || undefined,
      amount: { amount: cents(Number(b.amount) || 0), currency },
      payments: b.payments.map((p) => ({
        concept: p.concept.trim(),
        amount: { amount: cents(Number(p.amount) || 0), currency },
        dueDate: p.dueDate || undefined,
        paid: p.paid,
      })),
    };
  }
}
