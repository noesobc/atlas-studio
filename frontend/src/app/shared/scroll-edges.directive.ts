import { afterNextRender, DestroyRef, Directive, ElementRef, inject, signal } from '@angular/core';

/**
 * Marks a sideways scroller with `more-start` / `more-end` while there is
 * content hidden past its left / right edge, so its container can fade that
 * edge and show that it scrolls (e.g. the trip filters on phones).
 */
@Directive({
  selector: '[appScrollEdges]',
  host: {
    '(scroll)': 'update()',
    '[class.more-start]': 'start()',
    '[class.more-end]': 'end()',
  },
})
export class ScrollEdgesDirective {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly start = signal(false);
  protected readonly end = signal(false);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.update();
      // Its width changes with the window and its content with the language.
      const observer = new ResizeObserver(() => this.update());
      observer.observe(this.el);
      for (const child of Array.from(this.el.children)) observer.observe(child);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected update(): void {
    const { scrollLeft, scrollWidth, clientWidth } = this.el;
    this.start.set(scrollLeft > 1);
    this.end.set(scrollLeft + clientWidth < scrollWidth - 1);
  }
}
