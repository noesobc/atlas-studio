import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthError, AuthErrorCode, AuthService } from '../../core/auth/auth.service';
import { RepositorySelector } from '../../data/repository-selector';
import { ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';

export interface AccountDangerData {
  action: 'deactivate' | 'delete';
}

/**
 * Confirms deactivating or deleting the account with the password. Closes
 * with true once done (the user is signed out by then).
 */
@Component({
  selector: 'app-account-danger-dialog',
  imports: [FormsModule, TranslocoPipe, ModalComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../planner/planner-forms.scss',
  template: `
    <app-modal [eyebrow]="'account.danger.eyebrow' | transloco" [heading]="'account.danger.' + data.action + '.title' | transloco">
      <form (ngSubmit)="confirm()">
        <p class="notice"><app-icon name="warning" /> {{ 'account.danger.' + data.action + '.message' | transloco }}</p>
        <label class="field">
          <span>{{ 'account.danger.password' | transloco }} <span class="req" aria-hidden="true">*</span></span>
          <input type="password" name="password" autocomplete="current-password" required [ngModel]="password()" (ngModelChange)="password.set($event)" />
        </label>
        @if (error(); as code) {
          <p class="field-error" role="alert">{{ 'auth.errors.' + code | transloco }}</p>
        }
        <div class="form-actions">
          <button type="button" class="secondary-button" (click)="ref.close(false)">{{ 'shared.actions.cancel' | transloco }}</button>
          <button type="submit" class="danger-button" [disabled]="busy()">{{ 'account.danger.' + data.action + '.confirm' | transloco }}</button>
        </div>
      </form>
    </app-modal>
  `,
})
export class AccountDangerDialog {
  protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
  protected readonly data = inject<AccountDangerData>(DIALOG_DATA);
  private readonly auth = inject(AuthService);
  private readonly repositories = inject(RepositorySelector);
  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<AuthErrorCode | 'required' | null>(null);

  protected async confirm(): Promise<void> {
    this.error.set(null);
    if (!this.password()) return this.error.set('required');
    this.busy.set(true);
    try {
      if (this.data.action === 'deactivate') {
        await this.auth.deactivate(this.password());
      } else {
        // The API deletes the account's trips and preferences itself; local data is deleted here.
        const repos = this.repositories.current();
        const userId = await this.auth.deleteAccount(this.password());
        if (repos.kind === 'local') {
          await repos.trips.deleteAllOf(userId);
          await repos.preferences.delete(userId);
        }
      }
      this.ref.close(true);
    } catch (err) {
      this.error.set(err instanceof AuthError ? err.code : 'unavailable');
    } finally {
      this.busy.set(false);
    }
  }
}
