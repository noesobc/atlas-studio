import { ConnectedPosition, Overlay, OverlayRef } from '@angular/cdk/overlay';
import { DomPortal } from '@angular/cdk/portal';
import { afterNextRender, Directive, ElementRef, inject, OnDestroy } from '@angular/core';

/**
 * Below the trigger, aligned to its right edge; above it when there is no room
 * below (the last rows of a table, the account menu at the foot of the sidebar);
 * aligned to its left edge when the right one would leave the window.
 */
const MENU_POSITIONS: ConnectedPosition[] = [
  { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
  { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -4 },
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
];

/**
 * Popover menu behaviour: role="menu", focus moves to the first item when it
 * opens, arrow keys/Home/End move between items, and focus returns to the
 * trigger when the menu closes.
 *
 * The menu floats above everything in a CDK overlay, anchored to its trigger
 * (the `aria-haspopup="menu"` button beside it), so no scrolling table or card
 * clips it. The element itself moves into the overlay: its bindings, styles and
 * click handlers stay as written in the template.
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
  private readonly overlay = inject(Overlay);
  private readonly trigger = (typeof document !== 'undefined' ? document.activeElement : null) as HTMLElement | null;
  private overlayRef?: OverlayRef;
  /** The button that opened it: focus returns there (Safari does not focus a clicked button). */
  private origin?: HTMLElement;

  constructor() {
    afterNextRender(() => {
      this.float();
      for (const item of this.items()) {
        if (!item.hasAttribute('role')) item.setAttribute('role', 'menuitem');
        item.tabIndex = -1;
      }
      this.items()[0]?.focus();
    });
  }

  /** Moves the menu into an overlay next to its trigger. */
  private float(): void {
    const element = this.host.nativeElement;
    const origin = element.parentElement?.querySelector<HTMLElement>('[aria-haspopup="menu"]');
    if (!origin) return;
    this.origin = origin;
    this.overlayRef = this.overlay.create({
      positionStrategy: this.overlay.position().flexibleConnectedTo(origin).withPositions(MENU_POSITIONS).withFlexibleDimensions(false).withPush(true).withViewportMargin(8),
      // It follows its trigger when the page or a panel scrolls.
      scrollStrategy: this.overlay.scrollStrategies.reposition(),
      panelClass: 'menu-pane',
    });
    this.overlayRef.attach(new DomPortal(element));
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
    const element = this.host.nativeElement;
    // Only restore focus if it was inside the menu (not when the user clicked elsewhere).
    const active = document.activeElement;
    const back = this.origin ?? this.trigger;
    const restore = (!active || active === document.body || element.contains(active)) && back?.isConnected;
    if (this.overlayRef) {
      // Disposing puts the element back where it was; it is closing, so it goes.
      this.overlayRef.dispose();
      element.remove();
    }
    if (restore) back!.focus();
  }
}
