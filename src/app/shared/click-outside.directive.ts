import { Directive, ElementRef, inject, output } from '@angular/core';

/** Emits when the user clicks outside the host element or presses Escape (used to close popover menus). */
@Directive({
  selector: '[appClickOutside]',
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'appClickOutside.emit()',
  },
})
export class ClickOutsideDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly appClickOutside = output<void>();

  protected onDocumentClick(event: MouseEvent): void {
    const target = event.target as Node | null;
    // Ignore clicks on nodes already removed from the DOM (e.g. the menu item that closed it).
    if (target && target.isConnected && !this.host.nativeElement.contains(target)) this.appClickOutside.emit();
  }
}
