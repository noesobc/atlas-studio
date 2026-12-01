import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ModalComponent } from './modal.component';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
}

@Component({
  selector: 'app-confirm-dialog',
  imports: [TranslocoPipe, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [heading]="data.title" [subtitle]="data.message">
      <div class="form-actions" modal-actions>
        <button type="button" class="secondary-button" (click)="ref.close(false)">{{ 'shared.actions.cancel' | transloco }}</button>
        <button type="button" [class]="data.danger ? 'danger-button' : 'primary-button'" (click)="ref.close(true)">
          {{ data.confirmLabel ?? ('shared.actions.confirm' | transloco) }}
        </button>
      </div>
    </app-modal>
  `,
})
export class ConfirmDialogComponent {
  readonly data = inject<ConfirmOptions>(DIALOG_DATA);
  readonly ref = inject<DialogRef<boolean>>(DialogRef);
}
