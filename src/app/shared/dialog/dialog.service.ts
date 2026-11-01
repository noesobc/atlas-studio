import { t } from '../../core/i18n/locale';
import { Dialog, DialogConfig, DialogRef } from '@angular/cdk/dialog';
import { Overlay } from '@angular/cdk/overlay';
import { ComponentType } from '@angular/cdk/portal';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { closeRequests, DirtyAware } from './close-guard';
import { ConfirmDialogComponent, ConfirmOptions } from './confirm-dialog.component';

@Injectable({ providedIn: 'root' })
export class DialogService {
  private readonly dialog = inject(Dialog);
  private readonly overlay = inject(Overlay);

  open<R, D = unknown, C = unknown>(component: ComponentType<C>, data?: D): DialogRef<R, C> {
    return this.guarded<R, D, C>(component, {
      data,
      panelClass: 'atlas-dialog-panel',
      backdropClass: 'atlas-backdrop',
      maxWidth: '100vw',
    });
  }

  drawer<R, D = unknown, C = unknown>(component: ComponentType<C>, data?: D): DialogRef<R, C> {
    return this.guarded<R, D, C>(component, {
      data,
      panelClass: 'atlas-drawer-panel',
      backdropClass: 'atlas-backdrop',
      positionStrategy: this.overlay.position().global().right('0').top('0'),
      height: '100%',
      maxWidth: '100vw',
    });
  }

  confirm(options: ConfirmOptions): Promise<boolean> {
    const ref = this.open<boolean, ConfirmOptions>(ConfirmDialogComponent, options);
    return firstValueFrom(ref.closed).then((r) => !!r);
  }

  /**
   * Opens a dialog whose backdrop click, Escape key and close button go through
   * `requestClose`, so a form with unsaved changes asks before discarding them.
   */
  private guarded<R, D, C>(component: ComponentType<C>, config: DialogConfig<D, DialogRef<R, C>>): DialogRef<R, C> {
    const ref = this.dialog.open<R, D, C>(component, {
      ...config,
      disableClose: true,
      autoFocus: 'first-tabbable',
      restoreFocus: true,
    });
    const request = () => void this.requestClose(ref);
    closeRequests.set(ref as DialogRef<unknown, unknown>, request);
    ref.backdropClick.subscribe(request);
    ref.keydownEvents.subscribe((event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        request();
      }
    });
    return ref;
  }

  private async requestClose<R, C>(ref: DialogRef<R, C>): Promise<void> {
    const instance = ref.componentInstance as Partial<DirtyAware> | null;
    if (instance?.isDirty?.()) {
      const discard = await this.confirm({
        title: t('shared.discard.title'),
        message: t('shared.discard.message'),
        confirmLabel: t('shared.discard.confirm'),
        danger: true,
      });
      if (!discard) return;
    }
    ref.close();
  }
}
