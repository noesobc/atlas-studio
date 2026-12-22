import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Alternative, AlternativeGroup, CurrencyCode, durationLabel } from '@atlas/domain';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { dialogFormId, ModalComponent } from '../../shared/dialog/modal.component';
import { AtlasStore } from '../../state/atlas.store';
import { TimeFieldComponent } from '../../shared/time-field.component';

export interface AlternativeFormData {
  group: AlternativeGroup;
  alternative?: Alternative;
}

@Component({
  selector: 'app-alternative-form-dialog',
  imports: [TimeFieldComponent, TranslocoPipe, ReactiveFormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../planner/planner-forms.scss',
  template: `
    <app-modal [eyebrow]="data.group.title" [heading]="(data.alternative ? 'studio.alternatives.form.editHeading' : 'studio.alternatives.form.newHeading') | transloco">
      <form [id]="formId" [formGroup]="form" (ngSubmit)="save()">
        <div class="form-row">
          <label class="field">
            <span>{{ 'studio.alternatives.form.title.' + kind | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input formControlName="title" name="title" required autocomplete="off" [placeholder]="'studio.alternatives.form.titlePlaceholder.' + kind | transloco" />
          </label>
          <label class="field">{{ 'studio.alternatives.form.provider' | transloco }}<input formControlName="provider" name="provider" autocomplete="off" [placeholder]="'studio.alternatives.form.providerPlaceholder.' + kind | transloco" /></label>
        </div>
        <label class="field">{{ 'studio.alternatives.form.details' | transloco }}<input formControlName="details" name="details" autocomplete="off" [placeholder]="'studio.alternatives.form.detailsPlaceholder' | transloco" /></label>
        @if (kind !== 'stay' && kind !== 'rental') {
          <div class="form-row">
            <label class="field">{{ 'shared.fields.departure' | transloco }}<app-time-field formControlName="startTime" name="startTime" /></label>
            <label class="field">{{ 'shared.fields.arrival' | transloco }}<app-time-field formControlName="endTime" name="endTime" /></label>
          </div>
        } @else {
          <label class="field">{{ 'studio.alternatives.form.rating' | transloco }}<input type="number" min="0" max="5" step="0.1" formControlName="rating" name="rating" autocomplete="off" /></label>
        }
        <div class="form-row wide-first">
          <label class="field">
            <span>{{ (kind === 'stay' ? 'studio.alternatives.form.pricePerNight' : kind === 'rental' ? 'studio.alternatives.form.pricePerDay' : 'studio.alternatives.form.pricePerPerson') | transloco }} <span class="req" aria-hidden="true">*</span></span>
            <input type="number" min="0" step="0.01" formControlName="price" name="price" required autocomplete="off" inputmode="decimal" />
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
        <label class="field">{{ 'studio.alternatives.form.link' | transloco }}<input type="url" formControlName="url" name="url" autocomplete="off" placeholder="https://" /></label>
      </form>
      <div class="form-actions" modal-actions>
        <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
        <button type="submit" [attr.form]="formId" class="primary-button">{{ (data.alternative ? 'shared.actions.saveChanges' : 'studio.alternatives.addOption') | transloco }}</button>
      </div>
    </app-modal>
  `,
})
export class AlternativeFormDialog implements DirtyAware {
  /** Lets the actions, outside the form in the dialog's footer, submit it. */
  protected readonly formId = dialogFormId('option');
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty;
  }

  private readonly store = inject(AtlasStore);
  protected readonly ref = inject(DialogRef);
  protected readonly data = inject<AlternativeFormData>(DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  /** Built-in currencies, the ones the user added and any already in use. */
  protected readonly currencies = this.store.currencyOptions;
  protected readonly kind = this.data.group.kind;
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
