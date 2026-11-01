import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { durationLabel } from '../../domain/dates';
import { Alternative, AlternativeGroup, CurrencyCode } from '../../domain/models';
import { CURRENCIES } from '../../domain/money';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { ModalComponent } from '../../shared/dialog/modal.component';
import { AtlasStore } from '../../state/atlas.store';

export interface AlternativeFormData {
  group: AlternativeGroup;
  alternative?: Alternative;
}

@Component({
  selector: 'app-alternative-form-dialog',
  imports: [ReactiveFormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../planner/planner-forms.scss',
  template: `
    <app-modal [eyebrow]="data.group.title" [heading]="data.alternative ? 'Editar opción' : 'Nueva opción'">
      <form [formGroup]="form" (ngSubmit)="save()">
        <div class="form-row">
          <label class="field">
            {{ isStay ? 'Alojamiento' : isActivity ? 'Actividad' : 'Identificador' }}
            <input formControlName="title" name="title" autocomplete="off" [placeholder]="isStay ? 'Ej. Hotel Villa Sarah' : isActivity ? 'Ej. Tour privado en barco' : 'Ej. VY 6500'" />
          </label>
          <label class="field">Proveedor<input formControlName="provider" name="provider" autocomplete="off" [placeholder]="isStay ? 'Booking, Airbnb…' : isActivity ? 'GetYourGuide, operador local…' : 'Vueling, Trenitalia…'" /></label>
        </div>
        <label class="field">Detalles<input formControlName="details" name="details" autocomplete="off" placeholder="Directo · Equipaje de mano" /></label>
        @if (!isStay) {
          <div class="form-row">
            <label class="field">Salida<input type="time" formControlName="startTime" name="startTime" autocomplete="off" /></label>
            <label class="field">Llegada<input type="time" formControlName="endTime" name="endTime" autocomplete="off" /></label>
          </div>
        } @else {
          <label class="field">Valoración (0–5)<input type="number" min="0" max="5" step="0.1" formControlName="rating" name="rating" autocomplete="off" /></label>
        }
        <div class="form-row wide-first">
          <label class="field">
            {{ isStay ? 'Precio por noche' : 'Precio por persona' }}
            <input type="number" min="0" step="0.01" formControlName="price" name="price" autocomplete="off" inputmode="decimal" />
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
        <label class="field">Enlace <small>Opcional</small><input type="url" formControlName="url" name="url" autocomplete="off" placeholder="https://" /></label>
        <div class="form-actions">
          <button type="button" class="secondary-button" (click)="ref.close()">Cancelar</button>
          <button type="submit" class="primary-button">Guardar</button>
        </div>
      </form>
    </app-modal>
  `,
})
export class AlternativeFormDialog implements DirtyAware {
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty;
  }

  private readonly store = inject(AtlasStore);
  protected readonly ref = inject(DialogRef);
  protected readonly data = inject<AlternativeFormData>(DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  protected readonly currencies = CURRENCIES;
  protected readonly isStay = this.data.group.kind === 'stay';
  protected readonly isActivity = this.data.group.kind === 'activity';
  private readonly a = this.data.alternative;

  protected readonly form = this.fb.nonNullable.group({
    title: [this.a?.title ?? '', Validators.required],
    provider: [this.a?.provider ?? ''],
    details: [this.a?.details ?? ''],
    startTime: [this.a?.startTime ?? ''],
    endTime: [this.a?.endTime ?? ''],
    rating: [this.a?.rating ?? (null as number | null)],
    price: [this.a?.price.amount ?? 0, [Validators.required, Validators.min(0)]],
    currency: [(this.a?.price.currency ?? this.store.currentTrip()!.currency) as CurrencyCode],
    url: [this.a?.url ?? ''],
  });

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.store.saveAlternative(this.data.group.id, {
      id: this.a?.id,
      title: v.title.trim(),
      provider: v.provider.trim(),
      details: v.details.trim(),
      startTime: v.startTime || undefined,
      endTime: v.endTime || undefined,
      duration: v.startTime && v.endTime ? durationLabel(v.startTime, v.endTime) || undefined : undefined,
      rating: v.rating ?? undefined,
      price: { amount: Number(v.price) || 0, currency: v.currency },
      url: v.url.trim() || undefined,
      location: this.a?.location,
    });
    this.ref.close(true);
  }
}
