import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { GeoResult } from '../../core/geocoding.service';
import { addDays, diffDays, today } from '../../domain/dates';
import { CurrencyCode, Trip, TripCover, TripStatus } from '../../domain/models';
import { CURRENCIES } from '../../domain/money';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { PlaceSearchComponent } from '../../shared/place-search.component';
import { COVER_GRADIENTS, COVERS } from '../../shared/ui-helpers';
import { AtlasStore } from '../../state/atlas.store';
import { PluralPipe } from '../../shared/pipes';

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
  imports: [PluralPipe, ReactiveFormsModule, ModalComponent, IconComponent, PlaceSearchComponent, CdkDropList, CdkDrag, CdkDragHandle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './trip-form.dialog.scss',
  template: `
    <app-modal
      [wide]="step() === 2"
      [eyebrow]="editing ? 'EDITAR VIAJE' : step() === 1 ? 'INFORMACIÓN GENERAL' : 'RUTA INICIAL'"
      [heading]="editing ? editing.name : step() === 1 ? 'Empecemos por lo esencial' : 'Traza una primera idea'"
      [subtitle]="
        editing
          ? 'Los cambios de fecha desplazan todo el itinerario.'
          : step() === 1
            ? 'Solo necesitas una idea inicial. Podrás cambiarlo todo más adelante.'
            : 'Añade las ciudades que tengas claras. Podrás completar la ruta en Trip Studio.'
      "
    >
      @if (!editing) {
        <div class="wizard-progress" modal-top>
          <span class="active">1</span><i></i><span [class.active]="step() === 2">2</span>
          <small>Paso {{ step() }} de 2</small>
        </div>
      }

      @if (step() === 1) {
        <form [formGroup]="form" (ngSubmit)="next()">
          <label class="field">
            Nombre o idea del viaje
            <input formControlName="name" name="name" autocomplete="off" placeholder="Ej. Costa Amalfitana en septiembre" />
            @if (form.controls.name.touched && form.controls.name.invalid) {
              <span class="field-error">Ponle un nombre a tu viaje</span>
            }
          </label>
          <div class="form-row">
            <label class="field">País o región<input formControlName="country" name="country" autocomplete="off" placeholder="Ej. Italia" /></label>
            <label class="field">
              Viajeros
              <input type="number" min="1" formControlName="travelers" name="travelers" autocomplete="off" inputmode="numeric" />
            </label>
          </div>
          <div class="form-row">
            <label class="field">Fecha de inicio<input type="date" formControlName="startDate" name="startDate" autocomplete="off" /></label>
            <label class="field" [class.invalid]="form.errors?.['dateOrder']">
              Fecha de finalización<input type="date" formControlName="endDate" name="endDate" autocomplete="off" />
            </label>
          </div>
          @if (form.errors?.['dateOrder']) {
            <p class="field-error form-error">La fecha de finalización debe ser posterior al inicio.</p>
          }
          <div class="form-row wide-first">
            <label class="field">
              Presupuesto objetivo <small>Opcional</small>
              <input type="number" min="0" formControlName="target" name="target" autocomplete="off" inputmode="decimal" placeholder="2800" />
            </label>
            <label class="field">
              Moneda
              <select formControlName="currency" name="currency">
                @for (c of currencies; track c.code) {
                  <option [value]="c.code">{{ c.code }}</option>
                }
              </select>
            </label>
          </div>
          @if (editing) {
            <label class="field">
              Estado
              <select formControlName="status" name="status">
                <option value="planning">En planificación</option>
                <option value="confirmed">Confirmado</option>
                <option value="finished">Finalizado</option>
              </select>
            </label>
          }
          <div class="field">
            Portada
            <div class="cover-picker">
              @for (c of covers; track c.value) {
                <button
                  type="button"
                  [style.background]="gradients[c.value]"
                  [class.active]="form.controls.cover.value === c.value"
                  (click)="form.controls.cover.setValue(c.value)"
                  [attr.aria-label]="c.label"
                  [title]="c.label"
                ></button>
              }
            </div>
          </div>
          <button class="primary-button full" type="submit">
            {{ editing ? 'Guardar cambios' : 'Continuar a la ruta' }} <app-icon name="arrow" />
          </button>
        </form>
      } @else {
        <div class="city-list" cdkDropList (cdkDropListDropped)="reorder($event)">
          @for (city of route(); track city.label + $index; let i = $index) {
            <div class="city-row" cdkDrag>
              <span class="drag-handle" cdkDragHandle aria-label="Arrastrar para reordenar"><app-icon name="drag" /></span>
              <b>{{ i + 1 }}</b>
              <span class="city-name"><strong>{{ city.name }}</strong><small>{{ city.country }}</small></span>
              <div class="stop-kind" role="group" [attr.aria-label]="'Tipo de parada en ' + city.name">
                <button type="button" [class.active]="!city.dayTrip" [attr.aria-pressed]="!city.dayTrip" (click)="setDayTrip(i, false)">Dormimos</button>
                <button type="button" [class.active]="city.dayTrip" [attr.aria-pressed]="city.dayTrip" (click)="setDayTrip(i, true)">Excursión</button>
              </div>
              @if (!city.dayTrip) {
                <label class="nights">
                  Noches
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
                <span class="day-trip-note">Sin noche</span>
              }
              <button type="button" class="icon-button plain" (click)="removeCity(i)" aria-label="Quitar ciudad"><app-icon name="close" /></button>
            </div>
          } @empty {
            <div class="empty-route">Todavía no hay ciudades. Busca la primera parada abajo.</div>
          }
        </div>
        <div class="add-city">
          <app-place-search #search label="Añadir ciudad a la ruta" placeholder="Añadir otra ciudad…" (picked)="addCity($event); search.clear()" />
        </div>
        <p class="nights-summary" [class.over]="plannedNights() > tripNights()">
          @if (plannedNights() > 0) {
            {{ plannedNights() }} de {{ tripNights() | plural: 'nightAssigned' }}.
            @if (plannedNights() > tripNights()) {
              Son más noches de las que tiene el viaje.
            } @else if (undatedAfterGap().length) {
              {{ undatedAfterGap().join(', ') }} {{ undatedAfterGap().length | plural: 'remainsUndated' }} sin fechas porque antes hay una ciudad sin noches; podrás ajustarlo en Trip Studio.
            } @else {
              Las ciudades sin noches quedan sin fechas; podrás asignarlas en Trip Studio.
            }
          } @else {
            Las noches son opcionales: indícalas solo si ya las sabes. Marca «Excursión» para las ciudades que visitaréis sin dormir allí.
          }
        </p>
        <div class="wizard-actions">
          <button type="button" class="secondary-button" (click)="step.set(1)">Atrás</button>
          <button type="button" class="primary-button" (click)="create()">Continuar a Trip Studio <app-icon name="arrow" /></button>
        </div>
      }
    </app-modal>
  `,
})
export class TripFormDialog implements DirtyAware {
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty || this.route().length > 0;
  }

  private readonly fb = inject(FormBuilder);
  private readonly store = inject(AtlasStore);
  private readonly ref = inject<DialogRef<string>>(DialogRef);
  private readonly data = inject<TripFormData | null>(DIALOG_DATA, { optional: true });

  protected readonly editing = this.data?.trip;
  protected readonly step = signal<1 | 2>(1);
  protected readonly currencies = CURRENCIES;
  protected readonly covers = COVERS;
  protected readonly gradients = COVER_GRADIENTS;
  protected readonly route = signal<RouteStop[]>([]);

  protected readonly form = this.fb.nonNullable.group(
    {
      name: [this.editing?.name ?? '', [Validators.required, Validators.maxLength(80)]],
      country: [this.editing?.country ?? ''],
      startDate: [this.editing?.startDate ?? addDays(today(), 30), Validators.required],
      endDate: [this.editing?.endDate ?? addDays(today(), 37), Validators.required],
      travelers: [this.editing?.travelers ?? 2, [Validators.required, Validators.min(1)]],
      target: [this.editing?.budget.target ?? (null as number | null)],
      currency: [(this.editing?.currency ?? 'EUR') as CurrencyCode],
      cover: [(this.editing?.cover ?? 'sea') as TripCover],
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
        cover: v.cover,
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
      cover: v.cover,
      route: this.route().map((c) => ({ name: c.name, lat: c.lat, lng: c.lng, country: c.country, nights: c.dayTrip ? null : c.nights, dayTrip: c.dayTrip })),
    });
    this.ref.close(trip.id);
  }
}
