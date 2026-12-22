import { Directive, output } from '@angular/core';

/**
 * Closes the popover menu it wraps (its trigger and its `appMenu`): Escape
 * emits here, and the open menu (MenuDirective) calls `close()` on a click,
 * tap or scroll outside it, or when the browser tab is hidden. The menu does
 * the detecting because it exists only while open, and listens in the capture
 * phase, before any row or card can stop the click from reaching the page.
 */
@Directive({
  selector: '[appClickOutside]',
  host: {
    '(document:keydown.escape)': 'close()',
  },
})
export class ClickOutsideDirective {
  readonly appClickOutside = output<void>();

  close(): void {
    this.appClickOutside.emit();
  }
}
