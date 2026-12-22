import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, forwardRef, inject, Injector, input, signal, viewChild } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ISODate, today } from '@atlas/domain';
import { activeLanguage, activeLocale } from '../core/i18n/locale';
import { formatDateInput, monthGrid, parseDateInput, shiftDate, shiftMonth, weekdayNames } from './date-time-input';
import { IconComponent } from './icon.component';

const POSITIONS: ConnectedPosition[] = [
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
  { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
  { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -4 },
];

let nextId = 0;

/**
 * A date field in the app's language, not the browser's: "14/05/2027" in
 * Spanish and Romanian, "05/14/2027" in English. The date can be typed, or
 * picked in a calendar that opens from the button (or Alt+↓): arrows move by
 * day and week, Page Up/Down by month, Home/End to the week's ends, Enter
 * picks, Escape closes. The value is an ISO date ('' for none), as before.
 */
@Component({
  selector: 'app-date-field',
  imports: [CdkConnectedOverlay, CdkOverlayOrigin, IconComponent, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DateFieldComponent), multi: true }],
  host: { class: 'date-field' },
  styles: `
    :host { display: block; }
    .control { position: relative; }
    .control input { width: 100%; padding-right: 44px !important; font-variant-numeric: tabular-nums; }
    .open { position: absolute; right: 2px; top: 50%; transform: translateY(-50%); width: 40px; height: 40px; display: grid; place-items: center; border-radius: 8px; color: var(--muted); }
    .open:hover { background: var(--ivory); color: var(--ink); }
    .open .icon { width: 16px; height: 16px; }
    @media (max-width: 767.98px) { .open { width: 44px; height: 44px; right: 0; } }
  `,
  template: `
    <div class="control" cdkOverlayOrigin #origin="cdkOverlayOrigin">
      <input
        #field
        type="text"
        inputmode="numeric"
        autocomplete="off"
        [attr.name]="name()"
        [attr.id]="inputId()"
        [required]="required()"
        [disabled]="disabled()"
        [value]="text()"
        [placeholder]="'shared.dateField.pattern' | transloco"
        [attr.aria-labelledby]="ariaLabelledby()"
        [attr.aria-invalid]="ariaInvalid()"
        [attr.aria-describedby]="hintId"
        (input)="typed($any($event.target).value)"
        (blur)="commit()"
        (keydown.alt.arrowdown)="$event.preventDefault(); openPicker()"
      />
      <span class="sr-only" [id]="hintId">{{ 'shared.dateField.hint' | transloco: { pattern: ('shared.dateField.pattern' | transloco) } }}</span>
      <button type="button" class="open" [disabled]="disabled()" (click)="isOpen() ? close() : openPicker()" [attr.aria-label]="'shared.dateField.open' | transloco" aria-haspopup="dialog" [attr.aria-expanded]="isOpen()">
        <app-icon name="calendar" />
      </button>
    </div>
    <ng-template
      cdkConnectedOverlay
      [cdkConnectedOverlayOrigin]="origin"
      [cdkConnectedOverlayOpen]="isOpen()"
      [cdkConnectedOverlayPositions]="positions"
      [cdkConnectedOverlayPush]="true"
      [cdkConnectedOverlayViewportMargin]="8"
      cdkConnectedOverlayPanelClass="picker-pane"
      (overlayOutsideClick)="close()"
      (detach)="close()"
      (overlayKeydown)="onOverlayKey($event)"
    >
      <div class="picker calendar-picker" role="dialog" [attr.aria-label]="'shared.dateField.dialog' | transloco" (keydown)="onGridKey($event)">
        <div class="picker-head">
          <button type="button" class="picker-nav" (click)="moveMonth(-1)" [attr.aria-label]="'shared.dateField.previousMonth' | transloco"><app-icon name="chevron-left" /></button>
          <strong aria-live="polite">{{ monthLabel() }}</strong>
          <button type="button" class="picker-nav" (click)="moveMonth(1)" [attr.aria-label]="'shared.dateField.nextMonth' | transloco"><app-icon name="chevron" /></button>
        </div>
        <table role="grid" class="picker-grid" [attr.aria-label]="monthLabel()">
          <thead>
            <tr>
              @for (w of weekdays(); track $index) {
                <th scope="col"><abbr [title]="w[1]">{{ w[0] }}</abbr></th>
              }
            </tr>
          </thead>
          <tbody>
            @for (week of grid(); track $index) {
              <tr>
                @for (day of week; track $index) {
                  <td role="gridcell" [attr.aria-selected]="day ? day === value() : null">
                    @if (day) {
                      <button
                        type="button"
                        class="picker-day"
                        [attr.data-date]="day"
                        [class.selected]="day === value()"
                        [class.today]="day === todayDate"
                        [disabled]="outOfRange(day)"
                        [attr.tabindex]="day === cursor() ? 0 : -1"
                        [attr.aria-label]="dayLabel(day)"
                        [attr.aria-current]="day === todayDate ? 'date' : null"
                        (click)="pick(day)"
                      >
                        {{ +day.slice(8) }}
                      </button>
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
    </ng-template>
  `,
})
export class DateFieldComponent implements ControlValueAccessor {
  readonly name = input<string | null>(null);
  readonly inputId = input<string | null>(null);
  readonly required = input(false);
  readonly min = input<ISODate | '' | null>(null);
  readonly max = input<ISODate | '' | null>(null);
  readonly ariaLabelledby = input<string | null>(null);
  readonly ariaInvalid = input<boolean | null>(null);

  protected readonly positions = POSITIONS;
  protected readonly hintId = `date-hint-${++nextId}`;
  protected readonly todayDate = today();
  protected readonly value = signal<ISODate | ''>('');
  /** What the field shows: the value in the language's format, or what is being typed. */
  private readonly draft = signal<string | null>(null);
  protected readonly text = computed(() => this.draft() ?? formatDateInput(this.value(), activeLanguage()));
  protected readonly disabled = signal(false);
  protected readonly isOpen = signal(false);
  /** The focused day in the calendar; its month is the one shown. */
  protected readonly cursor = signal<ISODate>(this.todayDate);
  protected readonly grid = computed(() => {
    const [y, m] = this.cursor().split('-').map(Number);
    return monthGrid(y, m, activeLanguage());
  });
  protected readonly weekdays = computed(() => weekdayNames(activeLanguage(), activeLocale()));
  protected readonly monthLabel = computed(() => {
    const [y, m] = this.cursor().split('-').map(Number);
    const label = new Intl.DateTimeFormat(activeLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
    return label.charAt(0).toUpperCase() + label.slice(1);
  });

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly injector = inject(Injector);
  private onChange: (value: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: string | null): void {
    this.value.set((value as ISODate) || '');
    this.draft.set(null);
  }
  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }

  /** A complete date (four-digit year) takes effect as it is typed; an empty field clears the value. */
  protected typed(text: string): void {
    this.draft.set(text);
    const parsed = /\d{4}\s*$|^\s*\d{4}\D\d{1,2}\D\d{2}\s*$/.test(text) ? parseDateInput(text, activeLanguage()) : null;
    if (parsed) this.set(parsed);
    else if (!text.trim()) this.set('');
  }

  /** Leaving the field reads what was typed (a two-digit year too) and shows it in the language's format; what cannot be read is dropped. */
  protected commit(): void {
    const draft = this.draft();
    if (draft !== null) {
      const parsed = parseDateInput(draft, activeLanguage());
      if (parsed) this.set(parsed);
    }
    this.draft.set(null);
    // The bound text may not have changed (the same value as before typing): write it back.
    this.field().nativeElement.value = this.text();
    this.onTouched();
  }

  protected openPicker(): void {
    if (this.disabled()) return;
    this.cursor.set(this.clamp(this.value() || this.todayDate));
    this.isOpen.set(true);
    this.focusCursor();
  }

  protected close(refocus = false): void {
    if (!this.isOpen()) return;
    this.isOpen.set(false);
    this.onTouched();
    if (refocus) this.field().nativeElement.focus();
  }

  protected pick(day: ISODate): void {
    if (this.outOfRange(day)) return;
    this.draft.set(null);
    this.set(day);
    this.close(true);
  }

  protected moveMonth(months: number): void {
    this.cursor.set(shiftMonth(this.cursor(), months));
  }

  protected outOfRange(day: ISODate): boolean {
    const min = this.min();
    const max = this.max();
    return (!!min && day < min) || (!!max && day > max);
  }

  protected dayLabel(day: ISODate): string {
    const [y, m, d] = day.split('-').map(Number);
    return new Intl.DateTimeFormat(activeLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
  }

  /** Escape closes the calendar and goes back to the field, without closing the dialog it is in. */
  protected onOverlayKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    }
  }

  protected onGridKey(event: KeyboardEvent): void {
    if (!(event.target as HTMLElement).classList.contains('picker-day')) return;
    const lang = activeLanguage();
    const c = this.cursor();
    const weekday = (new Date(`${c}T00:00:00Z`).getUTCDay() - (lang === 'en' ? 0 : 1) + 7) % 7;
    const moves: Record<string, () => ISODate> = {
      ArrowLeft: () => shiftDate(c, -1),
      ArrowRight: () => shiftDate(c, 1),
      ArrowUp: () => shiftDate(c, -7),
      ArrowDown: () => shiftDate(c, 7),
      PageUp: () => shiftMonth(c, -1),
      PageDown: () => shiftMonth(c, 1),
      Home: () => shiftDate(c, -weekday),
      End: () => shiftDate(c, 6 - weekday),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    this.cursor.set(move());
    this.focusCursor();
  }

  private set(value: ISODate | ''): void {
    if (value === this.value()) return;
    this.value.set(value);
    this.onChange(value);
  }

  private clamp(day: ISODate): ISODate {
    const min = this.min();
    const max = this.max();
    if (min && day < min) return min;
    if (max && day > max) return max;
    return day;
  }

  private focusCursor(): void {
    afterNextRender(() => document.querySelector<HTMLButtonElement>(`.calendar-picker .picker-day[data-date="${this.cursor()}"]`)?.focus(), { injector: this.injector });
  }
}
