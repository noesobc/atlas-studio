import { afterNextRender, Directive, ElementRef, inject, OnDestroy } from '@angular/core';

/**
 * Popover menu behaviour: role="menu", focus moves to the first item when it
 * opens, arrow keys/Home/End move between items, and focus returns to the
 * trigger when the menu closes.
 */
@Directive({
  selector: '[appMenu]',
  host: {
    role: 'menu',
    '(keydown)': 'onKeydown($event)',
  },
})
export class MenuDirective implements OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = (typeof document !== 'undefined' ? document.activeElement : null) as HTMLElement | null;

  constructor() {
    afterNextRender(() => {
      for (const item of this.items()) {
        if (!item.hasAttribute('role')) item.setAttribute('role', 'menuitem');
        item.tabIndex = -1;
      }
      this.items()[0]?.focus();
    });
  }

  private items(): HTMLButtonElement[] {
    return [...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  }

  protected onKeydown(event: KeyboardEvent): void {
    const items = this.items();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const target =
      event.key === 'ArrowDown' ? items[(index + 1) % items.length]
      : event.key === 'ArrowUp' ? items[(index - 1 + items.length) % items.length]
      : event.key === 'Home' ? items[0]
      : event.key === 'End' ? items[items.length - 1]
      : null;
    if (target) {
      event.preventDefault();
      target.focus();
    }
  }

  ngOnDestroy(): void {
    // Only restore focus if it was inside the menu (not when the user clicked elsewhere).
    const active = document.activeElement;
    if ((!active || active === document.body || this.host.nativeElement.contains(active)) && this.trigger?.isConnected) {
      this.trigger.focus();
    }
  }
}
