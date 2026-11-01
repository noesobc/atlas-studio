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
  imports: [ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [heading]="data.title" [subtitle]="data.message">
      <div class="form-actions">
        <button type="button" class="secondary-button" (click)="ref.close(false)">Cancelar</button>
        <button type="button" [class]="data.danger ? 'danger-button' : 'primary-button'" (click)="ref.close(true)">
          {{ data.confirmLabel ?? 'Confirmar' }}
        </button>
      </div>
    </app-modal>
  `,
})
export class ConfirmDialogComponent {
  readonly data = inject<ConfirmOptions>(DIALOG_DATA);
  readonly ref = inject<DialogRef<boolean>>(DialogRef);
}
