import { t } from '../core/i18n/locale';
import { Directive, input, output } from '@angular/core';

/**
 * Turns the host into a vertical splitter. Emits the horizontal pointer delta
 * (px) while dragging, ±24 px with the arrow keys, and `reset` on double-click.
 */
@Directive({
  selector: '[appResizeHandle]',
  host: {
    role: 'separator',
    'aria-orientation': 'vertical',
    tabindex: '0',
    class: 'resize-handle',
    '[class.dragging]': 'dragging',
    '[attr.aria-valuenow]': 'valueNow()',
    '[attr.aria-valuemin]': 'valueMin()',
    '[attr.aria-valuetext]': 'valueText()',
    '(pointerdown)': 'start($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'end($event)',
    '(pointercancel)': 'end($event)',
    '(dblclick)': 'reset.emit()',
    '(keydown.arrowleft)': 'resized.emit(-24); $event.preventDefault()',
    '(keydown.arrowright)': 'resized.emit(24); $event.preventDefault()',
  },
})
export class ResizeHandleDirective {
  /** Current width of the panel this splitter controls (announced by screen readers). */
  readonly valueNow = input<number | null>(null);
  readonly valueMin = input<number | null>(null);
  readonly resized = output<number>();
  readonly reset = output<void>();
  protected dragging = false;

  protected valueText(): string | null {
    const px = this.valueNow();
    return px === null ? null : t('shared.resize.valueText', { px });
  }
  private lastX = 0;

  protected start(event: PointerEvent): void {
    if (event.button !== 0) return;
    this.dragging = true;
    this.lastX = event.clientX;
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    document.body.classList.add('is-resizing');
    event.preventDefault();
  }

  protected move(event: PointerEvent): void {
    if (!this.dragging) return;
    const dx = event.clientX - this.lastX;
    if (dx) {
      this.lastX = event.clientX;
      this.resized.emit(dx);
    }
  }

  protected end(event: PointerEvent): void {
    if (!this.dragging) return;
    this.dragging = false;
    (event.target as HTMLElement).releasePointerCapture?.(event.pointerId);
    document.body.classList.remove('is-resizing');
  }
}
