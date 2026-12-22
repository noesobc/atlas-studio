import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { GeoResult } from '../../core/geocoding.service';
import { Destination } from '@atlas/domain';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { dialogFormId, ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { PlaceSearchComponent } from '../../shared/place-search.component';
import { AtlasStore } from '../../state/atlas.store';
import { formContext } from './form-context';

export interface DestinationFormData {
  destination?: Destination;
}

@Component({
  selector: 'app-destination-form-dialog',
  imports: [TranslocoPipe, ReactiveFormsModule, ModalComponent, IconComponent, PlaceSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <app-modal
      [eyebrow]="data.destination ? ('shared.destinationForm.eyebrow.edit' | transloco) : context"
      [heading]="data.destination ? data.destination.name : ('studio.route.addDestination' | transloco)"
    >
      <form [id]="formId" [formGroup]="form" (ngSubmit)="save()">
        <div class="field">
          <span>{{ 'shared.destinationForm.place' | transloco }} <span class="req" aria-hidden="true">*</span></span>
          <app-place-search [required]="true" [label]="'shared.destinationForm.placeLabel' | transloco" [initial]="data.destination?.name ?? ''" [placeholder]="'shared.destinationForm.placePlaceholder' | transloco" (picked)="pick($event)" />
          @if (point(); as p) {
            <small class="location-chip"><app-icon name="pin" /> {{ p.lat.toFixed(4) }}, {{ p.lng.toFixed(4) }}</small>
          } @else if (submitted()) {
            <span class="field-error">{{ 'shared.destinationForm.pickFromList' | transloco }}</span>
          }
        </div>
        <label class="field"><span>{{ 'shared.destinationForm.displayName' | transloco }} <span class="req" aria-hidden="true">*</span></span><input formControlName="name" name="name" required autocomplete="off" /></label>
        <label class="check-field">
          <input type="checkbox" formControlName="dayTrip" name="dayTrip" />
          <span><strong>{{ 'studio.route.dayTrip' | transloco }}</strong><small>{{ 'shared.destinationForm.dayTripHint' | transloco }}</small></span>
        </label>
        <label class="field">{{ 'shared.fields.notes' | transloco }}<textarea formControlName="notes" name="notes" autocomplete="off" rows="2"></textarea></label>
      </form>
      <div class="form-actions" modal-actions>
        <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
        <button type="submit" [attr.form]="formId" class="primary-button">{{ (data.destination ? 'shared.actions.saveChanges' : 'studio.route.addDestination') | transloco }}</button>
      </div>
    </app-modal>
  `,
})
export class DestinationFormDialog implements DirtyAware {
  /** Lets the actions, outside the form in the dialog's footer, submit it. */
  protected readonly formId = dialogFormId('destination');
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty || this.point()?.lat !== this.data.destination?.lat;
  }

  private readonly store = inject(AtlasStore);
  protected readonly ref = inject(DialogRef);
  protected readonly data = inject<DestinationFormData>(DIALOG_DATA);
  /** Above the heading of a new destination: the trip (and scenario) whose route it joins. */
  protected readonly context = formContext(this.store.currentTrip(), this.store.activeScenario());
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
