import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { foldName, GeocodingError, GeocodingService, GeoResult, samePlace } from '../core/geocoding.service';
import type { MapProblem } from '../map/map-provider';
import { IconComponent } from './icon.component';

let nextListId = 0;

/**
 * Text input with place suggestions: the offline list of cities at once, then
 * Stadia Maps' autocomplete after a pause in typing (3 characters or more).
 */
@Component({
  selector: 'app-place-search',
  imports: [TranslocoPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; position: relative; }
    .place-input { position: relative; }
    .place-input .icon { position: absolute; left: 12px; top: 13px; width: 15px; height: 15px; color: var(--muted); }
    .place-input input { padding-left: 34px !important; }
    .place-input.clearable input { padding-right: 38px !important; }
    .clear { position: absolute; right: 5px; top: 5px; width: 32px; height: 32px; border-radius: 7px; display: grid; place-items: center; color: var(--muted); }
    .clear:hover { background: var(--ivory); color: var(--ink); }
    .clear .icon { position: static; width: 13px; height: 13px; }
    /* Phones: a 44 px touch target, centred on the field. */
    @media (max-width: 767.98px) { .clear { width: 44px; height: 44px; top: 50%; right: 0; transform: translateY(-50%); } .place-input.clearable input { padding-right: 46px !important; } }
    .suggestions { position: absolute; z-index: 30; left: 0; right: 0; top: calc(100% + 4px); background: white; border: 1px solid var(--line);
      border-radius: 10px; padding: 4px; box-shadow: 0 14px 30px #17324d24; max-height: 240px; overflow: auto; }
    .suggestions button { width: 100%; text-align: left; padding: 8px 10px; border-radius: 7px; display: block; }
    .suggestions button:hover, .suggestions button.hl { background: var(--ivory); }
    .suggestions strong { display: block; font-size: 12px; color: var(--ink); }
    .suggestions small { display: block; font-size: 11px; color: var(--muted); font-weight: 400; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .state { padding: 9px 10px; font-size: 11px; color: var(--muted); font-weight: 400; }
  `,
  template: `
    <div class="place-input" [class.clearable]="!!value()">
      <app-icon name="pin" />
      <input
        type="text"
        autocomplete="off"
        spellcheck="false"
        [attr.aria-label]="label() || placeholder() || ('shared.placeSearch.placeholder' | transloco)"
        [attr.aria-controls]="listId"
        [attr.aria-required]="required() || null"
        [attr.aria-activedescendant]="open() && results().length ? listId + '-' + highlighted() : null"
        [placeholder]="placeholder() || ('shared.placeSearch.placeholder' | transloco)"
        [value]="text()"
        (input)="onInput($any($event.target).value)"
        (focus)="open.set(text().length > 1)"
        (blur)="closeSoon()"
        (keydown.arrowdown)="move(1, $event)"
        (keydown.arrowup)="move(-1, $event)"
        (keydown.enter)="pickHighlighted($event)"
        (keydown.escape)="onEscape($event)"
        role="combobox"
        [attr.aria-expanded]="open()"
        aria-autocomplete="list"
      />
      @if (value()) {
        <button type="button" class="clear" (click)="clearValue()" [attr.aria-label]="clearLabel() || ('shared.actions.clear' | transloco)"><app-icon name="close" /></button>
      }
    </div>
    @if (open()) {
      <div class="suggestions" role="listbox" [id]="listId" [attr.aria-label]="label() || placeholder() || ('shared.placeSearch.placeholder' | transloco)" [attr.aria-busy]="loading()">
        @for (r of results(); track r.label + $index) {
          <button
            type="button"
            role="option"
            tabindex="-1"
            [id]="listId + '-' + $index"
            [class.hl]="$index === highlighted()"
            [attr.aria-selected]="$index === highlighted()"
            (mousedown)="pick(r)"
          >
            <strong>{{ r.name }}</strong><small>{{ r.label }}</small>
          </button>
        }
        @if (loading()) {
          <div class="state" role="status">{{ 'shared.placeSearch.searching' | transloco }}</div>
        } @else if (error(); as error) {
          <div class="state" role="status">{{ 'shared.placeSearch.' + (error === 'unavailable' ? 'offline' : error) | transloco }}</div>
        } @else if (!results().length) {
          <div class="state" role="status">{{ 'shared.placeSearch.empty' | transloco }}</div>
        }
      </div>
    }
  `,
})
export class PlaceSearchComponent {
  private readonly geo = inject(GeocodingService);
  /** Defaults to a generic "Search for a place…". */
  readonly placeholder = input('');
  /** Accessible name; defaults to the placeholder. */
  readonly label = input('');
  protected readonly listId = `place-list-${++nextListId}`;
  readonly initial = input('');
  /** Marks the field as required for assistive tech (the form shows the asterisk). */
  readonly required = input(false);
  readonly picked = output<GeoResult>();
  /**
   * Controlled mode: the name of the place currently chosen (null for none).
   * The field shows it, a × button clears it (`cleared`), and text typed without
   * picking a suggestion goes back to it on leaving the field.
   */
  readonly value = input<string | null | undefined>(undefined);
  /** Accessible name of the × button. */
  readonly clearLabel = input('');
  readonly cleared = output<void>();

  protected readonly text = signal('');
  protected readonly results = signal<GeoResult[]>([]);
  protected readonly open = signal(false);
  protected readonly loading = signal(false);
  /** Why the online search failed; the offline cities still show. */
  protected readonly error = signal<MapProblem | null>(null);
  protected readonly highlighted = signal(0);

  private timer?: ReturnType<typeof setTimeout>;
  private abort?: AbortController;

  constructor() {
    effect(() => {
      const value = this.value();
      if (value !== undefined) untracked(() => this.text.set(value ?? ''));
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.timer);
      this.abort?.abort();
    });
  }

  ngOnInit(): void {
    this.text.set(this.initial());
  }

  protected onInput(value: string): void {
    this.text.set(value);
    this.highlighted.set(0);
    this.error.set(null);
    const offline = this.geo.searchOffline(value);
    this.results.set(offline);
    this.open.set(value.trim().length > 1);
    clearTimeout(this.timer);
    this.abort?.abort();
    if (value.trim().length < 3) return;
    this.timer = setTimeout(async () => {
      this.abort = new AbortController();
      this.loading.set(true);
      this.error.set(null);
      try {
        const online = await this.geo.search(value, this.abort.signal);
        // Stadia's answer for a city already offered offline (same place, same name in any spelling) is left out.
        const known = (o: GeoResult) => offline.some((c) => samePlace(c, o) && foldName(c.name) === foldName(o.name));
        this.results.set([...offline, ...online.filter((o) => !known(o))].slice(0, 7));
      } catch (e) {
        if ((e as Error).name !== 'AbortError') this.error.set(e instanceof GeocodingError ? e.reason : 'unavailable');
      } finally {
        this.loading.set(false);
      }
    }, 450);
  }

  /** Escape closes the suggestions first, without also closing the surrounding dialog. */
  protected onEscape(event: Event): void {
    if (this.open()) {
      event.stopPropagation();
      event.preventDefault();
      this.open.set(false);
    }
  }

  protected move(delta: number, event: Event): void {
    event.preventDefault();
    const n = this.results().length;
    if (n) this.highlighted.set((this.highlighted() + delta + n) % n);
  }

  protected pickHighlighted(event: Event): void {
    const r = this.results()[this.highlighted()];
    if (r && this.open()) {
      event.preventDefault();
      this.pick(r);
    }
  }

  protected pick(r: GeoResult): void {
    this.text.set(r.name);
    this.open.set(false);
    this.picked.emit(r);
  }

  protected closeSoon(): void {
    setTimeout(() => {
      this.open.set(false);
      const value = this.value();
      if (!value) return;
      // Emptied by hand: no place. Edited without picking: keep the chosen one.
      if (!this.text().trim()) this.cleared.emit();
      else if (this.text() !== value) this.text.set(value);
    }, 150);
  }

  protected clearValue(): void {
    this.clear();
    this.open.set(false);
    this.cleared.emit();
  }

  clear(): void {
    this.text.set('');
    this.results.set([]);
  }
}
