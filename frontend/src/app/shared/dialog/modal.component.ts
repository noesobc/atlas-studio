import { TranslocoPipe } from '@jsverse/transloco';
import { DialogRef } from '@angular/cdk/dialog';
import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, input, OnDestroy, signal, viewChild } from '@angular/core';
import { IconComponent } from '../icon.component';
import { closeRequests } from './close-guard';

let nextId = 0;

/** A unique id for a dialog's form, so actions outside it can submit it (`<button form="…">`). */
export function dialogFormId(name: string): string {
  return `${name}-form-${++nextId}`;
}

interface LabelledContainer {
  _addAriaLabelledBy?(id: string): void;
  _removeAriaLabelledBy?(id: string): void;
}

/**
 * Visual shell for dialogs and drawers opened through DialogService.
 *
 * Three parts, so a dialog taller than the window keeps its title and buttons
 * in view:
 * - the header: title, plus anything marked `modal-top` (above it) or
 *   `modal-tabs` (below it, e.g. a type selector);
 * - the body: the rest of the content, the only part that scrolls;
 * - the footer: the element marked `modal-actions`. A form's buttons can live
 *   there and still submit it with `form="<form id>"` (see `dialogFormId`).
 */
@Component({
  selector: 'app-modal',
  imports: [TranslocoPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'modal', '[class.drawer]': 'variant() === "drawer"', '[class.wide]': 'wide()', '[class.overflowing]': 'overflowing()' },
  template: `
    <div class="modal-head">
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
      <ng-content select="[modal-tabs]" />
    </div>
    <div class="modal-body" #body>
      <div class="modal-content" #content><ng-content /></div>
    </div>
    <ng-content select="[modal-actions]" />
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
  /** The body has more than fits: lines then separate it from the header and the actions. */
  protected readonly overflowing = signal(false);
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');
  private resize?: ResizeObserver;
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

      // The body's size changes with the window; its content's, with what the form shows.
      if (typeof ResizeObserver === 'undefined') return;
      const body = this.body().nativeElement;
      this.resize = new ResizeObserver(() => this.overflowing.set(body.scrollHeight > body.clientHeight + 1));
      this.resize.observe(body);
      this.resize.observe(this.content().nativeElement);
    });
  }

  protected close(): void {
    const request = closeRequests.get(this.ref);
    if (request) request();
    else this.ref.close();
  }

  ngOnDestroy(): void {
    this.resize?.disconnect();
    this.container._removeAriaLabelledBy?.(this.titleId);
  }
}
