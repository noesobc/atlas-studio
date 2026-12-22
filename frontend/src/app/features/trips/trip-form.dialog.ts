import { TranslocoPipe } from '@jsverse/transloco';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { GeoResult } from '../../core/geocoding.service';
import { compressCoverImage, CoverImageError, ImageError } from '../../core/image';
import { addDays, CurrencyCode, diffDays, today, Trip, TripStatus } from '@atlas/domain';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { dialogFormId, ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { PlaceSearchComponent } from '../../shared/place-search.component';
import { AtlasStore } from '../../state/atlas.store';
import { PluralPipe } from '../../shared/pipes';
import { DateFieldComponent } from '../../shared/date-field.component';

export interface TripFormData {
  trip?: Trip;
}

interface RouteStop extends GeoResult {
  /** Optional: blank means "not decided yet" and creates no dated stay. */
  nights: number | null;
  /** Visited for the day only (no stay). */
  dayTrip: boolean;
}

function dateOrder(group: AbstractControl): ValidationErrors | null {
  const start = group.get('startDate')?.value;
  const end = group.get('endDate')?.value;
  return start && end && end < start ? { dateOrder: true } : null;
}

@Component({
  selector: 'app-trip-form-dialog',
  imports: [DateFieldComponent, TranslocoPipe, PluralPipe, ReactiveFormsModule, ModalComponent, IconComponent, PlaceSearchComponent, CdkDropList, CdkDrag, CdkDragHandle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './trip-form.dialog.scss',
  template: `
    <app-modal
      [wide]="step() === 2"
      [eyebrow]="(editing ? 'trips.form.eyebrow.edit' : 'trips.form.eyebrow.new') | transloco"
      [heading]="editing ? editing.name : ((step() === 1 ? 'trips.form.heading.info' : 'trips.form.heading.route') | transloco)"
      [subtitle]="(editing ? 'trips.form.subtitle.edit' : step() === 1 ? 'trips.form.subtitle.info' : 'trips.form.subtitle.route') | transloco"
    >
      @if (!editing) {
        <div class="wizard-progress" modal-top>
          <span class="active">1</span><i></i><span [class.active]="step() === 2">2</span>
          <small>{{ 'trips.form.step' | transloco: { step: step(), total: 2 } }}</small>
        </div>
      }

      @if (step() === 1) {
        <form [id]="formId" [formGroup]="form" (ngSubmit)="next()">
          <label class="field">
            <span>{{ 'trips.form.name' | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input formControlName="name" name="name" required autocomplete="off" [placeholder]="'trips.form.namePlaceholder' | transloco" />
            @if (form.controls.name.touched && form.controls.name.invalid) {
              <span class="field-error">{{ 'trips.form.nameRequired' | transloco }}</span>
            }
          </label>
          <div class="form-row">
            <label class="field">{{ 'trips.form.country' | transloco }}<input formControlName="country" name="country" autocomplete="off" [placeholder]="'trips.form.countryPlaceholder' | transloco" /></label>
            <label class="field">
              <span>{{ 'trips.form.travelers' | transloco }} <span class="req" aria-hidden="true">*</span></span>
              <input type="number" min="1" formControlName="travelers" name="travelers" required autocomplete="off" inputmode="numeric" />
            </label>
          </div>
          <div class="form-row">
            <label class="field"><span>{{ 'trips.form.startDate' | transloco }} <span class="req" aria-hidden="true">*</span></span><app-date-field formControlName="startDate" name="startDate" [required]="true" /></label>
            <label class="field" [class.invalid]="showDateError()">
              <span>{{ 'trips.form.endDate' | transloco }} <span class="req" aria-hidden="true">*</span></span><app-date-field formControlName="endDate" name="endDate" [required]="true" />
            </label>
          </div>
          @if (showDateError()) {
            <p class="field-error form-error">{{ 'trips.form.dateOrder' | transloco }}</p>
          }
          <div class="form-row wide-first">
            <label class="field">
              {{ 'trips.form.target' | transloco }}
              <input type="number" min="0" formControlName="target" name="target" autocomplete="off" inputmode="decimal" placeholder="2800" />
            </label>
            <label class="field">
              {{ 'shared.fields.currency' | transloco }}
              <select formControlName="currency" name="currency">
                @for (c of currencies(); track c.code) {
                  <option [value]="c.code">{{ c.code }}</option>
                }
              </select>
            </label>
          </div>
          @if (editing) {
            <label class="field">
              {{ 'trips.form.status' | transloco }}
              <select formControlName="status" name="status">
                <option value="planning">{{ 'shared.tripStatus.planning' | transloco }}</option>
                <option value="confirmed">{{ 'shared.tripStatus.confirmed' | transloco }}</option>
                <option value="finished">{{ 'shared.tripStatus.finished' | transloco }}</option>
              </select>
            </label>
          }
          <div class="field photo-field" role="group" aria-labelledby="cover-photo-label" aria-describedby="cover-photo-hint">
            <span id="cover-photo-label">{{ 'trips.form.photo.label' | transloco }}</span>
            @if (coverImage(); as src) {
              <img class="photo-preview" [src]="src" [alt]="'trips.form.photo.previewAlt' | transloco" />
              <div class="photo-actions">
                <label class="secondary-button file-button" [class.busy]="processingPhoto()">
                  <input type="file" class="sr-only" name="coverPhoto" accept="image/*" aria-describedby="cover-photo-hint" [disabled]="processingPhoto()" (change)="pickPhoto($event)" />
                  <app-icon name="refresh" />
                  {{ (processingPhoto() ? 'trips.form.photo.processing' : 'trips.form.photo.change') | transloco }}
                </label>
                <button type="button" class="secondary-button" (click)="removePhoto()"><app-icon name="trash" /> {{ 'trips.form.photo.remove' | transloco }}</button>
              </div>
            } @else {
              <label class="photo-drop" [class.busy]="processingPhoto()">
                <input type="file" class="sr-only" name="coverPhoto" accept="image/*" aria-describedby="cover-photo-hint" [disabled]="processingPhoto()" (change)="pickPhoto($event)" />
                <app-icon name="plus" />
                <span>{{ (processingPhoto() ? 'trips.form.photo.processing' : 'trips.form.photo.upload') | transloco }}</span>
              </label>
            }
            <small id="cover-photo-hint">{{ 'trips.form.photo.hint' | transloco }}</small>
            @if (photoError(); as err) {
              <span class="field-error" role="alert">{{ 'trips.form.photo.error.' + err | transloco }}</span>
            }
          </div>
        </form>
      } @else {
        <div class="city-list" cdkDropList (cdkDropListDropped)="reorder($event)">
          @for (city of route(); track city.label + $index; let i = $index) {
            <div class="city-row" cdkDrag>
              <span class="drag-handle" cdkDragHandle [attr.aria-label]="'trips.form.dragToReorder' | transloco"><app-icon name="drag" /></span>
              <b>{{ i + 1 }}</b>
              <span class="city-name"><strong>{{ city.name }}</strong><small>{{ city.country }}</small></span>
              <div class="stop-kind" role="group" [attr.aria-label]="'trips.form.stopKind' | transloco: { city: city.name }">
                <button type="button" [class.active]="!city.dayTrip" [attr.aria-pressed]="!city.dayTrip" (click)="setDayTrip(i, false)">{{ 'trips.form.overnight' | transloco }}</button>
                <button type="button" [class.active]="city.dayTrip" [attr.aria-pressed]="city.dayTrip" (click)="setDayTrip(i, true)">{{ 'trips.form.dayTrip' | transloco }}</button>
              </div>
              @if (!city.dayTrip) {
                <label class="nights">
                  {{ 'trips.form.nights' | transloco }}
                  <input
                    type="number"
                    inputmode="numeric"
                    autocomplete="off"
                    placeholder="—"
                    [name]="'nights-' + i"
                    min="1"
                    [value]="city.nights ?? ''"
                    (input)="setNights(i, $any($event.target).valueAsNumber)"
                  />
                </label>
              } @else {
                <span class="day-trip-note">{{ 'trips.form.noNight' | transloco }}</span>
              }
              <button type="button" class="icon-button plain" (click)="removeCity(i)" [attr.aria-label]="'trips.form.removeCity' | transloco"><app-icon name="close" /></button>
            </div>
          } @empty {
            <div class="empty-route">{{ 'trips.form.emptyRoute' | transloco }}</div>
          }
        </div>
        <div class="add-city">
          <app-place-search #search [label]="'trips.form.addCityLabel' | transloco" [placeholder]="'trips.form.addCityPlaceholder' | transloco" (picked)="addCity($event); search.clear()" />
        </div>
        <p class="nights-summary" [class.over]="plannedNights() > tripNights()">
          @if (plannedNights() > 0) {
            {{ 'trips.form.nightsSummary' | transloco: { planned: plannedNights(), total: (tripNights() | plural: 'nightAssigned') } }}
            @if (plannedNights() > tripNights()) {
              {{ 'trips.form.tooManyNights' | transloco }}
            } @else if (undatedAfterGap().length) {
              {{ 'trips.form.undatedAfterGap' | transloco: { cities: undatedAfterGap().join(', '), verb: (undatedAfterGap().length | plural: 'remainsUndated') } }}
            } @else {
              {{ 'trips.form.undatedCities' | transloco }}
            }
          } @else {
            {{ 'trips.form.nightsOptional' | transloco }}
          }
        </p>
      }

      <!-- The actions stay in the dialog's footer, in view however long the form is. -->
      @if (step() === 1) {
        <div class="wizard-actions" modal-actions>
          <button class="primary-button full" type="submit" [attr.form]="formId">
            {{ (editing ? 'shared.actions.saveChanges' : 'trips.form.toRoute') | transloco }} <app-icon name="arrow" />
          </button>
        </div>
      } @else {
        <div class="wizard-actions" modal-actions>
          <button type="button" class="secondary-button" (click)="step.set(1)">{{ 'shared.actions.back' | transloco }}</button>
          <button type="button" class="primary-button" (click)="create()">{{ 'trips.form.toStudio' | transloco }} <app-icon name="arrow" /></button>
        </div>
      }
    </app-modal>
  `,
})
export class TripFormDialog implements DirtyAware {
  /** Lets the actions, outside the form in the dialog's footer, submit it. */
  protected readonly formId = dialogFormId('trip');
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty || this.route().length > 0 || this.coverImage() !== (this.editing?.coverImage ?? null);
  }

  private readonly fb = inject(FormBuilder);
  private readonly store = inject(AtlasStore);
  private readonly ref = inject<DialogRef<string>>(DialogRef);
  private readonly data = inject<TripFormData | null>(DIALOG_DATA, { optional: true });

  protected readonly editing = this.data?.trip;
  protected readonly step = signal<1 | 2>(1);
  /** Built-in currencies, the ones the user added and any already in use. */
  protected readonly currencies = this.store.currencyOptions;
  protected readonly route = signal<RouteStop[]>([]);
  /** Cover photo as a data URL (or the sample's URL); null shows the route map instead. */
  protected readonly coverImage = signal<string | null>(this.editing?.coverImage ?? null);
  protected readonly processingPhoto = signal(false);
  protected readonly photoError = signal<ImageError | null>(null);

  /** Resizes the chosen photo to ≤ 1600 px WebP before keeping it. */
  protected async pickPhoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // picking the same file again still triggers a change
    if (!file) return;
    this.photoError.set(null);
    this.processingPhoto.set(true);
    try {
      this.coverImage.set(await compressCoverImage(file));
    } catch (err) {
      this.photoError.set(err instanceof CoverImageError ? err.reason : 'read');
    } finally {
      this.processingPhoto.set(false);
    }
  }

  protected removePhoto(): void {
    this.coverImage.set(null);
    this.photoError.set(null);
  }

  protected readonly form = this.fb.nonNullable.group(
    {
      name: [this.editing?.name ?? '', [Validators.required, Validators.maxLength(80)]],
      country: [this.editing?.country ?? ''],
      startDate: [this.editing?.startDate ?? addDays(today(), 30), Validators.required],
      endDate: [this.editing?.endDate ?? addDays(today(), 37), Validators.required],
      travelers: [this.editing?.travelers ?? 2, [Validators.required, Validators.min(1)]],
      target: [this.editing?.budget.target ?? (null as number | null)],
      currency: [(this.editing?.currency ?? 'EUR') as CurrencyCode],
      status: [(this.editing?.status ?? 'planning') as TripStatus],
    },
    { validators: dateOrder },
  );

  protected tripNights(): number {
    return Math.max(0, diffDays(this.form.controls.startDate.value, this.form.controls.endDate.value));
  }

  /** Cities with nights that come after one still undecided: their dates cannot be worked out yet. */
  protected undatedAfterGap(): string[] {
    let gap = false;
    const names: string[] = [];
    for (const c of this.route()) {
      if (c.dayTrip) continue;
      if (!c.nights) gap = true;
      else if (gap) names.push(c.name);
    }
    return names;
  }

  /** Dates out of order: shown once a date field was left (or on continuing, which touches every field). */
  protected showDateError(): boolean {
    const c = this.form.controls;
    return !!this.form.errors?.['dateOrder'] && (c.startDate.touched || c.endDate.touched);
  }

  protected plannedNights(): number {
    return this.route().reduce((n, c) => n + (c.nights || 0), 0);
  }

  protected next(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    if (this.editing) {
      const v = this.form.getRawValue();
      this.store.updateTripInfo(this.editing.id, {
        name: v.name.trim(),
        country: v.country.trim(),
        startDate: v.startDate,
        endDate: v.endDate,
        travelers: v.travelers,
        currency: v.currency,
        coverImage: this.coverImage() ?? undefined,
        status: v.status,
        target: v.target ?? 0,
      });
      this.ref.close(this.editing.id);
      return;
    }
    this.step.set(2);
  }

  protected addCity(r: GeoResult): void {
    // No dates by default: the route can be sketched first and scheduled later.
    this.route.update((list) => [...list, { ...r, nights: null, dayTrip: false }]);
    if (!this.form.controls.country.value && r.country) this.form.controls.country.setValue(r.country);
  }

  protected setNights(i: number, nights: number): void {
    const value = Number.isFinite(nights) && nights > 0 ? Math.floor(nights) : null;
    this.route.update((list) => list.map((c, idx) => (idx === i ? { ...c, nights: value } : c)));
  }

  protected setDayTrip(i: number, dayTrip: boolean): void {
    this.route.update((list) => list.map((c, idx) => (idx === i ? { ...c, dayTrip, nights: dayTrip ? null : c.nights } : c)));
  }

  protected removeCity(i: number): void {
    this.route.update((list) => list.filter((_, idx) => idx !== i));
  }

  protected reorder(event: CdkDragDrop<RouteStop[]>): void {
    const list = [...this.route()];
    moveItemInArray(list, event.previousIndex, event.currentIndex);
    this.route.set(list);
  }

  protected create(): void {
    const v = this.form.getRawValue();
    const trip = this.store.createTrip({
      name: v.name,
      country: v.country,
      startDate: v.startDate,
      endDate: v.endDate,
      travelers: v.travelers,
      currency: v.currency,
      target: v.target ?? 0,
      coverImage: this.coverImage() ?? undefined,
      route: this.route().map((c) => ({ name: c.name, lat: c.lat, lng: c.lng, country: c.country, nights: c.dayTrip ? null : c.nights, dayTrip: c.dayTrip })),
    });
    this.ref.close(trip.id);
  }
}
