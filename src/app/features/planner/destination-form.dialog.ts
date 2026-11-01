import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { GeoResult } from '../../core/geocoding.service';
import { Destination } from '../../domain/models';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { PlaceSearchComponent } from '../../shared/place-search.component';
import { AtlasStore } from '../../state/atlas.store';

export interface DestinationFormData {
  destination?: Destination;
}

@Component({
  selector: 'app-destination-form-dialog',
  imports: [ReactiveFormsModule, ModalComponent, IconComponent, PlaceSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <app-modal
      [eyebrow]="data.destination ? 'EDITAR DESTINO' : 'NUEVO DESTINO'"
      [heading]="data.destination ? data.destination.name : 'Añadir a la ruta'"
      subtitle="Busca una ciudad o lugar para situarlo en el mapa."
    >
      <form [formGroup]="form" (ngSubmit)="save()">
        <div class="field">
          Lugar
          <app-place-search label="Lugar del destino" [initial]="data.destination?.name ?? ''" placeholder="Ej. Sorrento" (picked)="pick($event)" />
          @if (point(); as p) {
            <small class="location-chip"><app-icon name="pin" /> {{ p.lat.toFixed(4) }}, {{ p.lng.toFixed(4) }}</small>
          } @else if (submitted()) {
            <span class="field-error">Elige un lugar de la lista</span>
          }
        </div>
        <label class="field">Nombre visible<input formControlName="name" name="name" autocomplete="off" /></label>
        <label class="check-field">
          <input type="checkbox" formControlName="dayTrip" name="dayTrip" />
          <span><strong>Excursión de un día</strong><small>Lo visitáis sin dormir allí, así que no necesita estancia.</small></span>
        </label>
        <label class="field">Notas<textarea formControlName="notes" name="notes" autocomplete="off" rows="2"></textarea></label>
        <div class="form-actions">
          <button type="button" class="secondary-button" (click)="ref.close()">Cancelar</button>
          <button type="submit" class="primary-button">{{ data.destination ? 'Guardar' : 'Añadir destino' }}</button>
        </div>
      </form>
    </app-modal>
  `,
})
export class DestinationFormDialog implements DirtyAware {
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty || this.point()?.lat !== this.data.destination?.lat;
  }

  private readonly store = inject(AtlasStore);
  protected readonly ref = inject(DialogRef);
  protected readonly data = inject<DestinationFormData>(DIALOG_DATA);
  private readonly fb = inject(FormBuilder);

  protected readonly submitted = signal(false);
  protected readonly point = signal<{ lat: number; lng: number; country?: string } | null>(
    this.data.destination ? { lat: this.data.destination.lat, lng: this.data.destination.lng, country: this.data.destination.country } : null,
  );

  protected readonly form = this.fb.nonNullable.group({
    name: [this.data.destination?.name ?? '', Validators.required],
    notes: [this.data.destination?.notes ?? ''],
    dayTrip: [!!this.data.destination?.dayTrip],
  });

  protected pick(r: GeoResult): void {
    this.point.set({ lat: r.lat, lng: r.lng, country: r.country });
    this.form.controls.name.setValue(r.name);
  }

  protected save(): void {
    this.submitted.set(true);
    const p = this.point();
    if (!p || this.form.invalid) return;
    const v = this.form.getRawValue();
    const payload = { name: v.name.trim(), notes: v.notes.trim() || undefined, lat: p.lat, lng: p.lng, country: p.country, dayTrip: v.dayTrip || undefined };
    if (this.data.destination) this.store.updateDestination(this.data.destination.id, payload);
    else this.store.addDestination(payload);
    this.ref.close(true);
  }
}
