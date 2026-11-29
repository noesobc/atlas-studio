import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { GeocodingService, GeoResult } from '../core/geocoding.service';
import { IconComponent } from './icon.component';

let nextListId = 0;

/** Text input with place suggestions (offline gazetteer + OpenStreetMap Nominatim). */
@Component({
  selector: 'app-place-search',
  imports: [TranslocoPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; position: relative; }
    .place-input { position: relative; }
    .place-input .icon { position: absolute; left: 12px; top: 13px; width: 15px; height: 15px; color: var(--muted); }
    .place-input input { padding-left: 34px !important; }
    .suggestions { position: absolute; z-index: 30; left: 0; right: 0; top: calc(100% + 4px); background: white; border: 1px solid var(--line);
      border-radius: 10px; padding: 4px; box-shadow: 0 14px 30px #17324d24; max-height: 240px; overflow: auto; }
    .suggestions button { width: 100%; text-align: left; padding: 8px 10px; border-radius: 7px; display: block; }
    .suggestions button:hover, .suggestions button.hl { background: var(--ivory); }
    .suggestions strong { display: block; font-size: 12px; color: var(--ink); }
    .suggestions small { display: block; font-size: 11px; color: var(--muted); font-weight: 400; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .state { padding: 9px 10px; font-size: 11px; color: var(--muted); font-weight: 400; }
  `,
  template: `
    <div class="place-input">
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
        } @else if (error() && !results().length) {
          <div class="state" role="status">{{ 'shared.placeSearch.offline' | transloco }}</div>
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

  protected readonly text = signal('');
  protected readonly results = signal<GeoResult[]>([]);
  protected readonly open = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal(false);
  protected readonly highlighted = signal(0);

  private timer?: ReturnType<typeof setTimeout>;
  private abort?: AbortController;

  constructor() {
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
    const offline = this.geo.searchOffline(value);
    this.results.set(offline);
    this.open.set(value.trim().length > 1);
    clearTimeout(this.timer);
    this.abort?.abort();
    if (value.trim().length < 3) return;
    this.timer = setTimeout(async () => {
      this.abort = new AbortController();
      this.loading.set(true);
      this.error.set(false);
      try {
        const online = await this.geo.search(value, this.abort.signal);
        const seen = new Set(offline.map((o) => o.name.toLowerCase()));
        this.results.set([...offline, ...online.filter((o) => !seen.has(o.name.toLowerCase()))].slice(0, 7));
      } catch (e) {
        if ((e as Error).name !== 'AbortError') this.error.set(true);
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
    setTimeout(() => this.open.set(false), 150);
  }

  clear(): void {
    this.text.set('');
    this.results.set([]);
  }
}
