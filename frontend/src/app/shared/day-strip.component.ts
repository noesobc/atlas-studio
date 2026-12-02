import { afterRenderEffect, ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { formatDate, ISODate } from '@atlas/domain';
import { PluralPipe } from './pipes';
import { ScrollEdgesDirective } from './scroll-edges.directive';

/** One day of the trip in the strip. */
export interface StripDay {
  date: ISODate;
  /** Day number within the trip, from 1. */
  n: number;
  place?: string;
  /** Plans that day (a dot marks days with any). */
  plans: number;
}

/**
 * The trip's days in a row that scrolls sideways (phones): the chosen one is
 * highlighted and kept in view, and days with plans carry a dot.
 */
@Component({
  selector: 'app-day-strip',
  imports: [TranslocoPipe, PluralPipe, ScrollEdgesDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; position: relative; }
    .strip { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; padding: 2px 2px 4px; scroll-padding: 0 24px; }
    .strip::-webkit-scrollbar { display: none; }
    :host::before, :host::after { content: ''; position: absolute; z-index: 1; top: 0; bottom: 0; width: 28px; pointer-events: none; opacity: 0; transition: opacity .2s; }
    :host::before { left: 0; background: linear-gradient(to right, var(--page) 15%, transparent); }
    :host::after { right: 0; background: linear-gradient(to left, var(--page) 15%, transparent); }
    :host:has(.more-start)::before, :host:has(.more-end)::after { opacity: 1; }
    button { flex: none; width: 54px; min-height: 64px; display: grid; justify-items: center; align-content: center; gap: 1px;
      border: 1px solid var(--line); border-radius: 12px; background: white; color: var(--ink); padding: 6px 0; }
    small { font-size: 11px; font-weight: 700; letter-spacing: .04em; color: var(--muted); text-transform: uppercase; }
    strong { font: 600 18px/1.2 var(--font-display); }
    i { width: 6px; height: 6px; border-radius: 50%; background: transparent; }
    i.has-plans { background: var(--teal); }
    button.selected { background: var(--navy); border-color: var(--navy); color: white; }
    button.selected small { color: #c9d6e0; }
    button.selected i.has-plans { background: #7fdccf; }
  `,
  template: `
    <div class="strip" #strip appScrollEdges role="group" [attr.aria-label]="'shared.dayStrip.label' | transloco">
      @for (d of days(); track d.date) {
        <button
          type="button"
          [class.selected]="d.date === selected()"
          [attr.aria-pressed]="d.date === selected()"
          (click)="pick.emit(d.date)"
        >
          <small>{{ weekday(d.date) }}</small>
          <strong>{{ dayOfMonth(d.date) }}</strong>
          <i [class.has-plans]="d.plans > 0"></i>
          <span class="sr-only">{{ ' · ' + ('shared.dayStrip.day' | transloco: { n: d.n }) + (d.place ? ' · ' + d.place : '') + ' · ' + (d.plans | plural: 'plan') }}</span>
        </button>
      }
    </div>
  `,
})
export class DayStripComponent {
  readonly days = input.required<StripDay[]>();
  readonly selected = input<ISODate | null>(null);
  readonly pick = output<ISODate>();
  private readonly strip = viewChild.required<ElementRef<HTMLElement>>('strip');

  constructor() {
    // Keep the chosen day in view, centred when the strip scrolls. It follows a new choice
    // (a tap, a swipe over the agenda) smoothly; the first placement is instant.
    let placed = false;
    afterRenderEffect(() => {
      const date = this.selected();
      const strip = this.strip().nativeElement;
      const index = this.days().findIndex((d) => d.date === date);
      const button = strip.children[index] as HTMLElement | undefined;
      if (!button) return;
      const left = button.offsetLeft - (strip.clientWidth - button.offsetWidth) / 2;
      const smooth = placed && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      placed = true;
      strip.scrollTo({ left: Math.max(0, left), behavior: smooth ? 'smooth' : 'instant' });
    });
  }

  protected weekday(date: ISODate): string {
    return formatDate(date, { weekday: 'short' }).replace('.', '');
  }

  protected dayOfMonth(date: ISODate): number {
    return Number(date.slice(8));
  }
}
