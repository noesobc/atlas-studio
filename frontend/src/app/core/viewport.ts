import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

/**
 * The phone layout: below 768 px wide. The stylesheets use the same limit
 * (`max-width: 767.98px`), so the bottom bar and the mobile views of Trip
 * Studio and the calendar switch together.
 */
export const MOBILE_QUERY = '(max-width: 767.98px)';

/** Whether the window is phone-sized, as a signal that follows resizes and rotation. */
@Injectable({ providedIn: 'root' })
export class Viewport {
  private readonly query = inject(DOCUMENT).defaultView?.matchMedia?.(MOBILE_QUERY);
  readonly mobile = signal(this.query?.matches ?? false);

  constructor() {
    const listener = (event: MediaQueryListEvent) => this.mobile.set(event.matches);
    this.query?.addEventListener('change', listener);
    inject(DestroyRef).onDestroy(() => this.query?.removeEventListener('change', listener));
  }
}
