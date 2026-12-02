import { DestroyRef, Directive, ElementRef, inject, NgZone, output } from '@angular/core';

/** Shortest horizontal travel that counts as a swipe. */
const MIN_DISTANCE = 56;
/** The move must be clearly sideways: horizontal travel at least this many times the vertical. */
const RATIO = 1.6;
/** Longer touches are drags or reading, not swipes. */
const MAX_DURATION = 800;

/**
 * Emits `swipeLeft` / `swipeRight` when a finger moves clearly sideways over
 * the element (phones). It never blocks the browser: the listeners are passive,
 * so vertical scrolling works as usual, and a mostly vertical move is not a
 * swipe. Touches that start inside an element that scrolls sideways itself
 * (the day strip), or inside `[data-no-swipe]`, are ignored.
 */
@Directive({ selector: '[appSwipe]' })
export class SwipeDirective {
  readonly swipeLeft = output<void>();
  readonly swipeRight = output<void>();

  constructor() {
    const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const zone = inject(NgZone);
    let start: { x: number; y: number; time: number } | null = null;

    const onStart = (e: TouchEvent) => {
      const target = e.target as Element | null;
      start = e.touches.length === 1 && !target?.closest('app-day-strip, [data-no-swipe], input, select, textarea') ? { x: e.touches[0].clientX, y: e.touches[0].clientY, time: e.timeStamp } : null;
    };
    const onEnd = (e: TouchEvent) => {
      if (!start || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;
      const quick = e.timeStamp - start.time <= MAX_DURATION;
      start = null;
      if (!quick || Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < RATIO * Math.abs(dy)) return;
      zone.run(() => (dx < 0 ? this.swipeLeft : this.swipeRight).emit());
    };
    const onCancel = () => (start = null);

    zone.runOutsideAngular(() => {
      el.addEventListener('touchstart', onStart, { passive: true });
      el.addEventListener('touchend', onEnd, { passive: true });
      el.addEventListener('touchcancel', onCancel, { passive: true });
    });
    inject(DestroyRef).onDestroy(() => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
    });
  }
}
