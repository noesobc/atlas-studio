import { TranslocoPipe } from '@jsverse/transloco';
import { DialogRef } from '@angular/cdk/dialog';
import { afterNextRender, ChangeDetectionStrategy, Component, inject, input, OnDestroy } from '@angular/core';
import { IconComponent } from '../icon.component';
import { closeRequests } from './close-guard';

let nextId = 0;

interface LabelledContainer {
  _addAriaLabelledBy?(id: string): void;
  _removeAriaLabelledBy?(id: string): void;
}

/** Visual shell for dialogs and drawers opened through DialogService. */
@Component({
  selector: 'app-modal',
  imports: [TranslocoPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'modal', '[class.drawer]': 'variant() === "drawer"', '[class.wide]': 'wide()' },
  template: `
    <button type="button" class="modal-close icon-button plain" (click)="close()" [attr.aria-label]="'shared.actions.close' | transloco">
      <app-icon name="close" />
    </button>
    <ng-content select="[modal-top]" />
    @if (eyebrow()) {
      <span class="eyebrow">{{ eyebrow() }}</span>
    }
    <h2 [id]="titleId">{{ heading() }}</h2>
    @if (subtitle()) {
      <p class="modal-subtitle">{{ subtitle() }}</p>
    }
    <ng-content />
  `,
})
export class ModalComponent implements OnDestroy {
  readonly ref = inject(DialogRef);
  readonly eyebrow = input('');
  readonly heading = input.required<string>();
  readonly subtitle = input('');
  readonly variant = input<'modal' | 'drawer'>('modal');
  readonly wide = input(false);

  protected readonly titleId = `modal-title-${++nextId}`;
  // Same mechanism Angular Material's dialog title uses to name the dialog for screen readers.
  private readonly container = this.ref.containerInstance as unknown as LabelledContainer;

  constructor() {
    // Registered after render: changing the container's binding during change
    // detection would throw NG0100. The attribute is also set directly so the
    // dialog is named even before the container is checked again.
    afterNextRender(() => {
      this.container._addAriaLabelledBy?.(this.titleId);
      const host = this.ref.overlayRef.overlayElement.querySelector('[role="dialog"]');
      if (host && !host.getAttribute('aria-labelledby')) host.setAttribute('aria-labelledby', this.titleId);
    });
  }

  protected close(): void {
    const request = closeRequests.get(this.ref);
    if (request) request();
    else this.ref.close();
  }

  ngOnDestroy(): void {
    this.container._removeAriaLabelledBy?.(this.titleId);
  }
}
