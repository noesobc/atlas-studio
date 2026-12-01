import { t } from '../../core/i18n/locale';
import { Dialog, DialogConfig, DialogRef } from '@angular/cdk/dialog';
import { Overlay } from '@angular/cdk/overlay';
import { ComponentType } from '@angular/cdk/portal';
import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { closeRequests, DirtyAware } from './close-guard';
import { ConfirmDialogComponent, ConfirmOptions } from './confirm-dialog.component';

@Injectable({ providedIn: 'root' })
export class DialogService {
  private readonly dialog = inject(Dialog);
  private readonly overlay = inject(Overlay);
  private readonly document = inject(DOCUMENT);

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
    this.lockPage();
    const ref = this.dialog.open<R, D, C>(component, {
      ...config,
      disableClose: true,
      autoFocus: 'first-tabbable',
      restoreFocus: true,
    });
    ref.closed.subscribe(() => this.unlockPage());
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

  private openDialogs = 0;

  /**
   * While a dialog is open the page stops scrolling and hides its scrollbar
   * (`html.dialog-open` in styles/_overlays.scss), so the backdrop covers the
   * whole window. The bar's width is kept in --page-scrollbar to pad the page by
   * as much: nothing moves. Done here rather than relying on CDK's block
   * strategy, which skips pages that fit only thanks to their scrollbar.
   */
  private lockPage(): void {
    if (this.openDialogs++ > 0) return;
    const html = this.document.documentElement;
    const view = this.document.defaultView;
    if (view) html.style.setProperty('--page-scrollbar', `${Math.max(0, view.innerWidth - html.clientWidth)}px`);
    html.classList.add('dialog-open');
  }

  private unlockPage(): void {
    if (--this.openDialogs > 0) return;
    this.openDialogs = 0;
    this.document.documentElement.classList.remove('dialog-open');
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
