import { t } from '../../core/i18n/locale';
import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ID, Scenario } from '@atlas/domain';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { dialogFormId, ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { AtlasStore } from '../../state/atlas.store';
import { PluralPipe } from '../../shared/pipes';

export interface ScenarioFormData {
  /** Rename mode when present. */
  scenario?: Scenario;
  /** Preselect duplication of this scenario. */
  duplicateOf?: ID;
}

@Component({
  selector: 'app-scenario-form-dialog',
  imports: [TranslocoPipe, PluralPipe, ReactiveFormsModule, ModalComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planner-forms.scss',
  template: `
    <app-modal
      [eyebrow]="(data.scenario ? 'shared.scenarioForm.eyebrow.rename' : 'shared.scenarioForm.eyebrow.new') | transloco"
      [heading]="data.scenario ? data.scenario.name : ('shared.scenarioForm.heading' | transloco)"
      [subtitle]="data.scenario ? '' : ('shared.scenarioForm.subtitle' | transloco)"
    >
      <form [id]="formId" [formGroup]="form" (ngSubmit)="save()">
        @if (!data.scenario) {
          <div class="option-grid">
            <button type="button" [class.active]="source() === ''" (click)="source.set('')">
              <strong>{{ 'shared.scenarioForm.blank' | transloco }}</strong><small>{{ 'shared.scenarioForm.blankHint' | transloco }}</small>
            </button>
            @for (s of trip.scenarios; track s.id) {
              <button type="button" [class.active]="source() === s.id" (click)="pickSource(s)">
                <strong>{{ 'shared.scenarioForm.duplicateNamed' | transloco: { name: s.name } }}</strong><small>{{ s.items.length | plural: 'plan' }} · {{ s.destinations.length | plural: 'destination' }}</small>
              </button>
            }
          </div>
          @if (source()) {
            <p class="notice"><app-icon name="info" /> {{ 'shared.scenarioForm.duplicateNotice' | transloco }}</p>
          }
        }
        <label class="field">
          <span>{{ 'shared.scenarioForm.name' | transloco }} <span class="req" aria-hidden="true">*</span></span>
          <input formControlName="name" name="name" required autocomplete="off" [placeholder]="'shared.scenarioForm.namePlaceholder' | transloco" />
          @if (form.controls.name.touched && form.controls.name.invalid) {
            <span class="field-error">{{ 'shared.scenarioForm.nameRequired' | transloco }}</span>
          }
        </label>
        <label class="field">{{ 'shared.scenarioForm.description' | transloco }}<input formControlName="description" name="description" autocomplete="off" [placeholder]="'shared.scenarioForm.descriptionPlaceholder' | transloco" /></label>
      </form>
      <div class="form-actions" modal-actions>
        <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
        <button type="submit" [attr.form]="formId" class="primary-button">{{ (data.scenario ? 'shared.actions.save' : source() ? 'scenarios.menu.duplicate' : 'shared.scenarioForm.create') | transloco }}</button>
      </div>
    </app-modal>
  `,
})
export class ScenarioFormDialog implements DirtyAware {
  /** Lets the actions, outside the form in the dialog's footer, submit it. */
  protected readonly formId = dialogFormId('scenario');
  /** Used by DialogService to confirm before discarding unsaved input. */
  isDirty(): boolean {
    return this.form.dirty || this.source() !== (this.data.duplicateOf ?? '');
  }

  private readonly store = inject(AtlasStore);
  protected readonly ref = inject(DialogRef);
  protected readonly data = inject<ScenarioFormData>(DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  protected readonly trip = this.store.currentTrip()!;

  protected readonly source = signal<ID>(this.data.duplicateOf ?? '');

  protected readonly form = this.fb.nonNullable.group({
    name: [this.data.scenario?.name ?? this.initialName(), Validators.required],
    description: [this.data.scenario?.description ?? ''],
  });

  private initialName(): string {
    const src = this.trip.scenarios.find((s) => s.id === this.data.duplicateOf);
    return src ? t('shared.scenarioForm.copyName', { name: src.name }) : '';
  }

  protected pickSource(s: Scenario): void {
    this.source.set(s.id);
    if (!this.form.controls.name.dirty) this.form.controls.name.setValue(t('shared.scenarioForm.copyName', { name: s.name }));
    if (!this.form.controls.description.dirty) this.form.controls.description.setValue(s.description);
  }

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const { name, description } = this.form.getRawValue();
    if (this.data.scenario) this.store.renameScenario(this.data.scenario.id, name, description);
    else if (this.source()) {
      void this.store.duplicateScenario(this.source(), name);
      if (description) this.store.renameScenario(this.store.activeScenario()!.id, name, description);
    } else this.store.createScenario(name.trim(), description);
    this.ref.close(true);
  }
}
