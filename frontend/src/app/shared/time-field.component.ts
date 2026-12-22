import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, forwardRef, inject, Injector, input, signal, viewChild } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { TimeOfDay } from '@atlas/domain';
import { formatTimeInput, parseTimeInput } from './date-time-input';
import { IconComponent } from './icon.component';

const POSITIONS: ConnectedPosition[] = [
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
];

/** Every quarter of an hour, for the list. */
const TIMES: TimeOfDay[] = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);

let nextId = 0;

/**
 * A time field in 24 hours, in every language, like the rest of the app
 * ("14:30", never "2:30 PM"). The time can be typed ("930", "9:30", "21.15")
 * or picked from a list of quarter hours that opens from the button (or
 * Alt+↓): arrows, Page Up/Down and Home/End move, Enter picks, Escape closes.
 * The value is "HH:mm" ('' for none), as before.
 */
@Component({
  selector: 'app-time-field',
  imports: [CdkConnectedOverlay, CdkOverlayOrigin, IconComponent, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => TimeFieldComponent), multi: true }],
  host: { class: 'time-field' },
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
        [required]="required()"
        [disabled]="disabled()"
        [value]="text()"
        [placeholder]="'shared.timeField.pattern' | transloco"
        [attr.aria-labelledby]="ariaLabelledby()"
        [attr.aria-invalid]="ariaInvalid()"
        [attr.aria-describedby]="hintId"
        (input)="typed($any($event.target).value)"
        (blur)="commit()"
        (keydown.alt.arrowdown)="$event.preventDefault(); openPicker()"
      />
      <span class="sr-only" [id]="hintId">{{ 'shared.timeField.hint' | transloco }}</span>
      <button type="button" class="open" [disabled]="disabled()" (click)="isOpen() ? close() : openPicker()" [attr.aria-label]="'shared.timeField.open' | transloco" aria-haspopup="listbox" [attr.aria-expanded]="isOpen()">
        <app-icon name="clock" />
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
      <div class="picker time-picker" role="listbox" tabindex="0" [attr.aria-label]="'shared.timeField.list' | transloco" [attr.aria-activedescendant]="optionId(cursor())" (keydown)="onListKey($event)">
        @for (time of times; track time) {
          <div
            class="picker-time"
            role="option"
            [id]="optionId(time)"
            [attr.data-time]="time"
            [class.selected]="time === value()"
            [class.active]="time === cursor()"
            [attr.aria-selected]="time === value()"
            (click)="pick(time)"
          >
            {{ time }}
          </div>
        }
      </div>
    </ng-template>
  `,
})
export class TimeFieldComponent implements ControlValueAccessor {
  readonly name = input<string | null>(null);
  readonly required = input(false);
  readonly ariaLabelledby = input<string | null>(null);
  readonly ariaInvalid = input<boolean | null>(null);
  /** Where the list starts when the field is empty ("09:00" by default). */
  readonly suggested = input<TimeOfDay>('09:00');

  protected readonly positions = POSITIONS;
  protected readonly times = TIMES;
  private readonly uid = ++nextId;
  protected readonly hintId = `time-hint-${this.uid}`;
  protected readonly value = signal<TimeOfDay | ''>('');
  private readonly draft = signal<string | null>(null);
  protected readonly text = computed(() => this.draft() ?? formatTimeInput(this.value()));
  protected readonly disabled = signal(false);
  protected readonly isOpen = signal(false);
  /** The highlighted time in the list. */
  protected readonly cursor = signal<TimeOfDay>('09:00');

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly injector = inject(Injector);
  private onChange: (value: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: string | null): void {
    this.value.set((value as TimeOfDay) || '');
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

  protected optionId(time: TimeOfDay): string {
    return `time-${this.uid}-${time.replace(':', '')}`;
  }

  /** A complete time takes effect as it is typed; an empty field clears the value. */
  protected typed(text: string): void {
    this.draft.set(text);
    // "9" or "93" may still become "9:30": only take times that cannot grow.
    const settled = /[:.h\s]\d{2}$|^\d{3,4}$/.test(text.trim());
    const parsed = settled ? parseTimeInput(text) : null;
    if (parsed) this.set(parsed);
    else if (!text.trim()) this.set('');
  }

  /** Leaving the field reads what was typed ("9" is 09:00) and shows it as HH:mm. */
  protected commit(): void {
    const draft = this.draft();
    if (draft !== null) {
      const parsed = parseTimeInput(draft);
      if (parsed) this.set(parsed);
    }
    this.draft.set(null);
    // The bound text may not have changed (the same value as before typing): write it back.
    this.field().nativeElement.value = this.text();
    this.onTouched();
  }

  protected openPicker(): void {
    if (this.disabled()) return;
    this.cursor.set(this.nearest(this.value() || this.suggested()));
    this.isOpen.set(true);
    afterNextRender(
      () => {
        const list = document.querySelector<HTMLElement>('.time-picker');
        list?.focus();
        this.scrollToCursor();
      },
      { injector: this.injector },
    );
  }

  protected close(refocus = false): void {
    if (!this.isOpen()) return;
    this.isOpen.set(false);
    this.onTouched();
    if (refocus) this.field().nativeElement.focus();
  }

  protected pick(time: TimeOfDay): void {
    this.draft.set(null);
    this.set(time);
    this.close(true);
  }

  protected onOverlayKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    }
  }

  protected onListKey(event: KeyboardEvent): void {
    const i = TIMES.indexOf(this.cursor());
    const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: 4, PageUp: -4, Home: -i, End: TIMES.length - 1 - i };
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.pick(this.cursor());
      return;
    }
    if (!(event.key in steps)) return;
    event.preventDefault();
    this.cursor.set(TIMES[Math.min(TIMES.length - 1, Math.max(0, i + steps[event.key]))]);
    this.scrollToCursor();
  }

  /** The quarter hour at or just before a time (09:40 starts the list at 09:30). */
  private nearest(time: TimeOfDay): TimeOfDay {
    const [h, m] = time.split(':').map(Number);
    return TIMES[h * 4 + Math.floor(m / 15)];
  }

  private set(value: TimeOfDay | ''): void {
    if (value === this.value()) return;
    this.value.set(value);
    this.onChange(value);
  }

  private scrollToCursor(): void {
    afterNextRender(() => document.querySelector<HTMLElement>(`.time-picker [data-time="${this.cursor()}"]`)?.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
  }
}
