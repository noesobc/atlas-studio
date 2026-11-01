import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { t } from '../../core/i18n/locale';
import { ToastService } from '../../core/toast.service';
import { DialogService } from '../../shared/dialog/dialog.service';
import { AtlasStore } from '../../state/atlas.store';
import { AccountDangerData, AccountDangerDialog } from './account-danger.dialog';

/** Account flows shared by the sidebar menu and the settings page. */
@Injectable({ providedIn: 'root' })
export class AccountActions {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly dialogs = inject(DialogService);
  private readonly store = inject(AtlasStore);
  private readonly toast = inject(ToastService);

  async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }

  /** Pauses the account; signing in again reactivates it. */
  async deactivate(): Promise<void> {
    if (!(await this.confirmDanger('deactivate'))) return;
    this.toast.show(t('account.danger.deactivate.done'));
    await this.router.navigateByUrl('/login');
  }

  /** Deletes the account and all its trips. */
  async deleteAccount(): Promise<void> {
    if (!(await this.confirmDanger('delete'))) return;
    this.toast.show(t('account.danger.delete.done'));
    await this.router.navigateByUrl((await this.auth.hasAccounts()) ? '/login' : '/register');
  }

  /** Demo account in development builds only (production has no demo data). */
  async resetDemo(): Promise<void> {
    if (!this.store.isDemoUser()) return;
    const ok = await this.dialogs.confirm({
      title: t('shared.shell.resetDemo'),
      message: t('shared.shell.resetDemoMessage'),
      confirmLabel: t('shared.shell.resetDemoConfirm'),
      danger: true,
    });
    if (!ok) return;
    await this.store.resetDemo();
    await this.router.navigate(['/']);
  }

  private async confirmDanger(action: AccountDangerData['action']): Promise<boolean> {
    const ref = this.dialogs.open<boolean, AccountDangerData>(AccountDangerDialog, { action });
    return (await firstValueFrom(ref.closed)) === true;
  }
}
