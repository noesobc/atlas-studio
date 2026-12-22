import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, input, OnInit, signal } from '@angular/core';
import { AbstractControl, FormArray, FormBuilder, ReactiveFormsModule, ValidationErrors } from '@angular/forms';
import { addDays, diffDays, formatDate, formatMinutes, inferArrivalDate, MAX_SEGMENTS, Place, TransportMode, zoneAt, zoneShortName } from '@atlas/domain';
import { GeoResult } from '../../core/geocoding.service';
import { IconComponent } from '../../shared/icon.component';
import { PlaceSearchComponent } from '../../shared/place-search.component';
import { AtlasStore } from '../../state/atlas.store';
import { legGroup, LegGroup, LegValue, legMinutes, legZones, MULTI_LEG_MODES, stopMinutes } from './journey-legs';
import { TimeFieldComponent } from '../../shared/time-field.component';

/** Label keys that depend on the mode: an airline and a flight number, an operator and a train number… */
const LABEL_MODE: Record<TransportMode, 'flight' | 'train' | 'bus' | 'ferry' | 'other'> = {
  flight: 'flight',
  train: 'train',
  bus: 'bus',
  ferry: 'ferry',
  car: 'other',
  other: 'other',
};

/**
 * The legs of a journey in the plan form: from, to, departure and arrival (day
 * and time), and for several legs the carrier and number of each, with the stop
 * between two legs ("Stop in Zurich · 12h", "I leave the airport"). Works on the
 * dialog's FormArray; the dialog validates it and saves the plan from it.
 */
@Component({
  selector: 'app-journey-legs',
  imports: [TimeFieldComponent, TranslocoPipe, ReactiveFormsModule, IconComponent, PlaceSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <section class="legs" [attr.aria-label]="'shared.itemForm.legs.title' | transloco">
      @for (leg of legs().controls; track leg; let i = $index; let last = $last) {
        @let v = values()[i];
        <fieldset class="leg-card" [class.single]="legs().length === 1" [formGroup]="leg">
          @if (legs().length > 1) {
            <legend><app-icon name="route" /> {{ 'shared.itemForm.legs.leg' | transloco: { n: i + 1 } }}</legend>
            <button type="button" class="icon-button plain remove-leg" (click)="removeLeg(i)" [attr.aria-label]="'shared.itemForm.legs.remove' | transloco: { n: i + 1 }">
              <app-icon name="trash" />
            </button>
          } @else {
            <legend class="sr-only">{{ 'shared.itemForm.legs.title' | transloco }}</legend>
          }
          <div class="form-row">
            <div class="field">
              {{ 'shared.itemForm.legs.from' | transloco }}
              <app-place-search
                [label]="'shared.itemForm.legs.from' | transloco"
                [value]="v?.from?.name ?? null"
                [clearLabel]="'shared.itemForm.removeOrigin' | transloco"
                [placeholder]="'shared.itemForm.originPlaceholder' | transloco"
                (picked)="setPlace(i, 'from', $event)"
                (cleared)="setPlace(i, 'from', null)"
              />
            </div>
            <div class="field">
              {{ 'shared.itemForm.legs.to' | transloco }}
              <app-place-search
                [label]="'shared.itemForm.legs.to' | transloco"
                [value]="v?.to?.name ?? null"
                [clearLabel]="'shared.itemForm.removeLocation' | transloco"
                [placeholder]="'shared.itemForm.locationPlaceholder' | transloco"
                (picked)="setPlace(i, 'to', $event)"
                (cleared)="setPlace(i, 'to', null)"
              />
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <span [id]="idFor('depart', i)">{{ 'shared.fields.departure' | transloco }}</span>
              <div class="day-time">
                <select formControlName="departDate" [name]="'departDate-' + i" [attr.aria-labelledby]="idFor('depart', i)" (change)="markManual(leg.controls.departDate)">
                  @if (i === 0) {
                    <option value="">{{ 'shared.noDate' | transloco }}</option>
                  }
                  @for (d of departDays(v?.departDate ?? ''); track d.value) {
                    <option [value]="d.value">{{ d.label }}</option>
                  }
                </select>
                <app-time-field formControlName="departTime" [name]="'departTime-' + i" [ariaLabelledby]="idFor('depart', i)" />
              </div>
            </div>
            <div class="field" [class.invalid]="showError('legOrder', i)">
              <span [id]="idFor('arrive', i)">{{ 'shared.fields.arrival' | transloco }}</span>
              <div class="day-time" [class.time-only]="!v?.departDate">
                @if (v?.departDate) {
                  <select formControlName="arriveDate" [name]="'arriveDate-' + i" [attr.aria-labelledby]="idFor('arrive', i)" (change)="markManual(leg.controls.arriveDate)">
                    @for (d of arriveDays(v); track d.value) {
                      <option [value]="d.value">{{ d.label }}</option>
                    }
                  </select>
                }
                <app-time-field formControlName="arriveTime" [name]="'arriveTime-' + i" [ariaLabelledby]="idFor('arrive', i)" [ariaInvalid]="showError('legOrder', i)" />
              </div>
            </div>
          </div>
          @if (legs().length > 1) {
            <div class="form-row">
              <label class="field">{{ 'shared.itemForm.legs.carrier.' + labelMode() | transloco }}<input formControlName="carrier" [name]="'carrier-' + i" autocomplete="off" /></label>
              <label class="field">{{ 'shared.itemForm.legs.number.' + labelMode() | transloco }}<input formControlName="number" [name]="'number-' + i" autocomplete="off" /></label>
            </div>
          }
          @if (durationOf(i); as d) {
            <p class="duration-note"><app-icon name="clock" /> {{ d }}</p>
          }
          @if (showError('legOrder', i)) {
            <p class="field-error inline-error">
              {{ 'shared.itemForm.arrivalBeforeDeparture' | transloco }}
              @if (v?.departDate) {
                <button type="button" class="link-button" (click)="arriveNextDay(i)">{{ 'shared.itemForm.arrivesNextDay' | transloco }}</button>
              }
            </p>
          }
        </fieldset>
        @if (!last) {
          <!-- Between two legs: the stop, how long it lasts, and whether the traveller goes out. -->
          <div class="stop-line" [class.invalid]="showError('legGap', i + 1)">
            <span class="stop-summary"><app-icon name="pin" /> {{ stopLabel(i) }}</span>
            <label class="check-field">
              <input type="checkbox" [formControl]="leg.controls.leaveAirport" [name]="'leaveAirport-' + i" />
              <span>
                <strong>{{ 'shared.itemForm.legs.leave.' + labelMode() | transloco }}</strong>
                <small>{{ 'shared.itemForm.legs.leaveHint' | transloco }}</small>
              </span>
            </label>
            @if (showError('legGap', i + 1)) {
              <p class="field-error inline-error">{{ 'shared.itemForm.legs.gap' | transloco }}</p>
            }
          </div>
        }
      }
      @if (showError('legsIncomplete')) {
        <p class="field-error inline-error legs-error" role="alert" tabindex="-1">{{ 'shared.itemForm.legs.incomplete' | transloco }}</p>
      }
      @if (canAddLeg()) {
        <button type="button" class="link-button add-leg" (click)="addLeg()"><app-icon name="plus" /> {{ 'shared.itemForm.legs.add' | transloco }}</button>
      }
    </section>
  `,
})
export class JourneyLegsComponent implements OnInit {
  readonly legs = input.required<FormArray<LegGroup>>();
  readonly mode = input<TransportMode>('flight');
  /** Zone of the arrival when the last leg has no place (its destination's). */
  readonly fallbackZone = input<string | undefined>(undefined);
  /** The form's errors (see legsCheck), shown once a leg field was left or after trying to save. */
  readonly errors = input<ValidationErrors | null>(null);
  readonly submitted = input(false);

  private readonly store = inject(AtlasStore);
  private readonly fb = inject(FormBuilder);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly uid = Math.random().toString(36).slice(2, 8);

  protected readonly values = signal<LegValue[]>([]);
  protected readonly labelMode = computed(() => LABEL_MODE[this.mode()] ?? 'other');
  protected readonly canAddLeg = computed(() => MULTI_LEG_MODES.includes(this.mode()) && this.values().length < MAX_SEGMENTS);
  /** Days the user picked by hand: no longer inferred from the times. */
  private readonly manualDays = new WeakSet<AbstractControl>();

  ngOnInit(): void {
    const legs = this.legs();
    this.values.set(legs.getRawValue());
    // Saved days that differ from what the times give were chosen: keep them.
    legs.controls.forEach((leg, i) => {
      const v = leg.getRawValue();
      if (v.departDate && v.departTime && v.arriveTime && v.arriveDate !== this.inferredArrival(v, i === legs.length - 1)) this.manualDays.add(leg.controls.arriveDate);
      if (i > 0) this.manualDays.add(leg.controls.departDate);
    });
    let firstDay = legs.at(0)?.controls.departDate.value ?? '';
    const sub = legs.valueChanges.subscribe(() => {
      // Another first day moves every later day with it.
      const day = legs.at(0)?.controls.departDate.value ?? '';
      if (firstDay && day && day !== firstDay) this.shiftDays(diffDays(firstDay, day));
      if (day) firstDay = day;
      this.inferDays();
      this.values.set(legs.getRawValue());
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  protected idFor(part: string, i: number): string {
    return `leg-${this.uid}-${part}-${i}`;
  }

  /** Errors wait until a leg field was left, or until the user tries to save. */
  protected showError(key: string, index?: number): boolean {
    const value = this.errors()?.[key];
    if (value === undefined || (index !== undefined && value !== index)) return false;
    return this.submitted() || this.legs().touched;
  }

  /** The trip's days (and the chosen one, if it is outside the trip). */
  protected departDays(chosen: string): { value: string; label: string }[] {
    const days = this.store.days().map((d) => ({ value: d.date, label: `${t('studio.dayNumber', { n: d.index + 1 })} · ${formatDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}` }));
    if (chosen && !days.some((d) => d.value === chosen)) days.push({ value: chosen, label: formatDate(chosen, { weekday: 'short', day: 'numeric', month: 'short' }) });
    return days.sort((a, b) => a.value.localeCompare(b.value));
  }

  /** The departure day and the three after it ("+1 · Sat 15 May"), and the chosen one. */
  protected arriveDays(v: LegValue | undefined): { value: string; label: string }[] {
    if (!v?.departDate) return [];
    const last = Math.max(3, v.arriveDate ? diffDays(v.departDate, v.arriveDate) : 0);
    return Array.from({ length: last + 1 }, (_, n) => {
      const value = addDays(v.departDate, n);
      return { value, label: n ? `+${n} · ${formatDate(value, { weekday: 'short', day: 'numeric', month: 'short' })}` : t('shared.itemForm.sameDay') };
    });
  }

  /** "Actual duration 2h 05m · GMT+2 → GMT+3" for a leg with its day and times. */
  protected durationOf(i: number): string {
    const v = this.values()[i];
    if (!v) return '';
    const fallback = i === this.values().length - 1 ? this.fallbackZone() : undefined;
    const minutes = legMinutes(v, fallback);
    if (!minutes || minutes <= 0) return '';
    const label = t('shared.itemForm.realDuration', { duration: formatMinutes(minutes) });
    const { start, end } = legZones(v, fallback);
    if (!start || !end) return label;
    const from = zoneShortName(start, v.departDate, v.departTime);
    const to = zoneShortName(end, v.arriveDate || v.departDate, v.arriveTime);
    return from === to ? label : `${label} · ${from} → ${to}`;
  }

  /** "Stop in Zurich Airport · 12h" between leg i and the next. */
  protected stopLabel(i: number): string {
    const [arriving, leaving] = [this.values()[i], this.values()[i + 1]];
    const place = arriving?.to?.name ?? leaving?.from?.name ?? '…';
    const minutes = arriving && leaving ? stopMinutes(arriving, leaving) : null;
    return minutes !== null && minutes >= 0 ? t('shared.itemForm.legs.stop', { place, duration: formatMinutes(minutes) }) : t('shared.itemForm.legs.stopNoTime', { place });
  }

  protected markManual(control: AbstractControl): void {
    this.manualDays.add(control);
  }

  protected setPlace(i: number, end: 'from' | 'to', r: GeoResult | null): void {
    const control = this.legs().at(i).controls[end];
    control.setValue(r ? ({ name: r.name, lat: r.lat, lng: r.lng } satisfies Place) : null);
    control.markAsDirty();
  }

  /** A new leg from where the last one arrives, on its arrival day. */
  protected addLeg(): void {
    const legs = this.legs();
    const prev = legs.at(legs.length - 1).getRawValue();
    const day = prev.arriveDate || prev.departDate;
    legs.push(legGroup(this.fb, { from: prev.to, departDate: day, arriveDate: day }));
    legs.markAsDirty();
    // Straight to the new leg's destination.
    queueMicrotask(() => this.host.nativeElement.querySelectorAll<HTMLElement>('.leg-card').item(legs.length - 1)?.querySelectorAll<HTMLElement>('app-place-search input').item(1)?.focus());
  }

  protected removeLeg(i: number): void {
    const legs = this.legs();
    if (legs.length < 2) return;
    legs.removeAt(i);
    legs.markAsDirty();
  }

  protected arriveNextDay(i: number): void {
    const leg = this.legs().at(i);
    const day = leg.controls.departDate.value;
    if (!day) return;
    this.manualDays.add(leg.controls.arriveDate);
    leg.controls.arriveDate.setValue(addDays(day, 1));
    leg.markAsDirty();
  }

  private inferredArrival(v: LegValue, last: boolean): string {
    const { start, end } = legZones(v, last ? this.fallbackZone() : undefined);
    return inferArrivalDate(v.departDate, v.departTime, v.arriveTime, start, end);
  }

  /**
   * Each arrival day from the times and zones (23:10 → 06:30 lands the next
   * day) and each later departure day from the previous arrival, unless chosen.
   */
  private inferDays(): void {
    const legs = this.legs();
    legs.controls.forEach((leg, i) => {
      const c = leg.controls;
      if (i > 0 && !this.manualDays.has(c.departDate) && c.departTime.value) {
        const prev = legs.at(i - 1).getRawValue();
        const landed = prev.arriveDate || prev.departDate;
        if (landed && prev.arriveTime) {
          const zone = zoneAt(prev.to) ?? zoneAt(c.from.value);
          const day = inferArrivalDate(landed, prev.arriveTime, c.departTime.value, zone, zone);
          if (day !== c.departDate.value) c.departDate.setValue(day, { emitEvent: false });
        }
      }
      const v = leg.getRawValue();
      if (!v.departDate) {
        if (v.arriveDate) c.arriveDate.setValue('', { emitEvent: false });
        return;
      }
      if (this.manualDays.has(c.arriveDate) && v.arriveDate >= v.departDate) return;
      const day = v.departTime && v.arriveTime ? this.inferredArrival(v, i === legs.length - 1) : v.departDate;
      if (day !== v.arriveDate) c.arriveDate.setValue(day, { emitEvent: false });
    });
    // The values changed without events: the form validates them again.
    legs.parent?.updateValueAndValidity();
  }

  private shiftDays(days: number): void {
    this.legs().controls.forEach((leg, i) => {
      for (const c of i === 0 ? [leg.controls.arriveDate] : [leg.controls.departDate, leg.controls.arriveDate]) {
        if (c.value) c.setValue(addDays(c.value, days), { emitEvent: false });
      }
    });
  }
}
