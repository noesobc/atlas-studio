import { TranslocoPipe } from '@jsverse/transloco';
import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CurrencyCode, currencyName, currencySymbol, isBuiltInCurrency, isCurrencyCode } from '@atlas/domain';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { AtlasStore, CurrencyOption } from '../../state/atlas.store';

type AddError = 'invalidCode' | 'exists' | 'invalidRate';

/** Every ISO 4217 code the browser knows, to suggest while typing. */
const ISO_CODES: readonly string[] = (() => {
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  return typeof supported === 'function' ? supported('currency') : [];
})();

let nextId = 0;

/**
 * Trip currency and exchange rates, opened from the budget header. Users can
 * also add any ISO 4217 currency with its rate, change it, or remove one no
 * trip uses. Nothing is applied until Save.
 */
@Component({
  selector: 'app-currency-dialog',
  imports: [TranslocoPipe, ModalComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './currency.dialog.scss',
  template: `
    <app-modal
      [eyebrow]="tripName"
      [heading]="'budget.currency.heading' | transloco"
      [subtitle]="'budget.currency.subtitle' | transloco"
    >
      <div class="currency-options" role="radiogroup" [attr.aria-label]="'budget.currency.label' | transloco">
        @for (c of options(); track c.code) {
          <button type="button" role="radio" class="currency-option" [class.active]="base() === c.code" [attr.aria-checked]="base() === c.code" (click)="selectBase(c.code)">
            <span class="symbol">{{ c.symbol }}</span>
            <span><strong>{{ c.code }}</strong><small>{{ c.name }}</small></span>
            @if (c.code === original) {
              <em>{{ 'budget.currency.current' | transloco }}</em>
            }
          </button>
        }
      </div>

      @if (base() !== original) {
        <p class="notice"><app-icon name="info" /> {{ 'budget.currency.convertNotice' | transloco: { currency: base() } }}</p>
      }

      <h3 class="rates-title">{{ 'budget.currency.rates' | transloco }}</h3>
      @if (foreign().length) {
        <div class="rates-grid">
          @for (c of foreign(); track c.code) {
            <label>
              <span>1 {{ base() }} =</span>
              <input
                type="number"
                inputmode="decimal"
                autocomplete="off"
                min="0"
                step="0.0001"
                [name]="'rate-' + c.code"
                [value]="rateFor(c.code)"
                (input)="setDraft(c.code, $any($event.target).valueAsNumber)"
                [attr.aria-label]="'budget.currency.rateLabel' | transloco: { code: c.code, base: base() }"
              />
              <b>{{ c.code }}</b>
            </label>
          }
        </div>
      } @else {
        <p class="rates-help">{{ 'budget.currency.ratesHelp' | transloco: { currency: base() } }}</p>
      }

      <section class="custom" [attr.aria-labelledby]="ids.title">
        <h3 class="rates-title" [id]="ids.title">{{ 'budget.currency.custom.title' | transloco }}</h3>
        <p class="rates-help">{{ 'budget.currency.custom.hint' | transloco }}</p>

        @if (custom().length) {
          <ul class="custom-list">
            @for (c of custom(); track c.code) {
              <li>
                <span class="symbol" aria-hidden="true">{{ c.symbol }}</span>
                <span class="custom-name"><strong>{{ c.code }}</strong><small>{{ c.name }}</small></span>
                <label class="custom-rate">
                  <span>1 {{ base() }} =</span>
                  <input
                    type="number"
                    inputmode="decimal"
                    autocomplete="off"
                    min="0"
                    step="0.0001"
                    [name]="'rate-' + c.code"
                    [value]="rateFor(c.code)"
                    (input)="setDraft(c.code, $any($event.target).valueAsNumber)"
                    [attr.aria-label]="'budget.currency.rateLabel' | transloco: { code: c.code, base: base() }"
                  />
                </label>
                <button
                  type="button"
                  class="icon-button plain"
                  [disabled]="!removable(c.code)"
                  (click)="remove(c.code)"
                  [attr.aria-label]="'budget.currency.custom.remove' | transloco: { code: c.code }"
                  [attr.aria-describedby]="removable(c.code) ? null : ids.inUse + c.code"
                >
                  <app-icon name="trash" />
                </button>
                @if (!removable(c.code)) {
                  <small class="in-use" [id]="ids.inUse + c.code">{{ (c.code === base() ? 'budget.currency.custom.isBase' : 'budget.currency.custom.inUse') | transloco }}</small>
                }
              </li>
            }
          </ul>
        }

        <form class="add-currency" (submit)="$event.preventDefault(); add()" [attr.aria-label]="'budget.currency.custom.add' | transloco">
          <label class="field">
            {{ 'budget.currency.custom.code' | transloco }}
            <input
              name="newCode"
              maxlength="3"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              [attr.list]="ids.list"
              [placeholder]="'budget.currency.custom.codePlaceholder' | transloco"
              [value]="newCode()"
              (input)="typeCode($any($event.target))"
              [attr.aria-invalid]="error() === 'invalidCode' || error() === 'exists'"
              [attr.aria-describedby]="ids.preview"
            />
          </label>
          <label class="field">
            1 {{ base() }} =
            <input
              type="number"
              name="newRate"
              inputmode="decimal"
              autocomplete="off"
              min="0"
              step="0.0001"
              [value]="newRate() ?? ''"
              (input)="newRate.set($any($event.target).valueAsNumber)"
              [attr.aria-invalid]="error() === 'invalidRate'"
              [attr.aria-label]="'budget.currency.rateLabel' | transloco: { code: preview()?.code || '…', base: base() }"
            />
          </label>
          <button type="submit" class="secondary-button"><app-icon name="plus" /> {{ 'budget.currency.custom.add' | transloco }}</button>
          <datalist [id]="ids.list">
            @for (code of suggestions(); track code) {
              <option [value]="code">{{ nameOf(code) }}</option>
            }
          </datalist>
        </form>
        <p class="preview" [id]="ids.preview" aria-live="polite">
          @if (preview(); as p) {
            <span class="symbol" aria-hidden="true">{{ p.symbol }}</span> {{ p.name }}
          }
        </p>
        @if (error(); as e) {
          <p class="field-error" role="alert">{{ 'budget.currency.custom.errors.' + e | transloco: { code: newCode() } }}</p>
        }
      </section>

      <div class="form-actions" modal-actions>
        <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
        <button type="button" class="primary-button" (click)="save()">{{ 'shared.actions.saveChanges' | transloco }}</button>
      </div>
    </app-modal>
  `,
})
export class CurrencyDialog implements DirtyAware {
  private readonly store = inject(AtlasStore);
  protected readonly ref = inject(DialogRef);
  protected readonly original = this.store.currentTrip()!.currency;
  /** Above the heading: the trip whose currency this is. */
  protected readonly tripName = this.store.currentTrip()!.name;
  protected readonly base = signal<CurrencyCode>(this.original);
  /** Edited rates as "units of <code> per 1 <base>", keyed by code. */
  private readonly drafts = signal<Partial<Record<CurrencyCode, number>>>({});
  /** Currencies added in this dialog, with their rate per 1 EUR. */
  private readonly added = signal<Record<CurrencyCode, number>>({});
  /** Added currencies removed in this dialog. */
  private readonly removed = signal<ReadonlySet<CurrencyCode>>(new Set());

  protected readonly newCode = signal('');
  protected readonly newRate = signal<number | null>(null);
  protected readonly error = signal<AddError | null>(null);

  protected readonly ids = { title: `custom-title-${++nextId}`, list: `iso-codes-${nextId}`, preview: `code-preview-${nextId}`, inUse: `in-use-${nextId}-` };

  /** Rates as they will be once saved: the stored ones, plus the added, minus the removed. */
  private readonly rates = computed(() => {
    const removed = this.removed();
    return Object.fromEntries(Object.entries({ ...this.store.rates(), ...this.added() }).filter(([code]) => !removed.has(code)));
  });

  /** The currencies to choose from, with the ones added here. */
  protected readonly options = computed<CurrencyOption[]>(() => {
    const removed = this.removed();
    const known = this.store.currencyOptions().filter((c) => !removed.has(c.code));
    const fresh = Object.keys(this.added())
      .filter((code) => !removed.has(code) && !known.some((c) => c.code === code))
      .map((code) => this.optionFor(code));
    return [...known, ...fresh];
  });

  /** The user's own currencies, with what was added or removed here. */
  protected readonly custom = computed(() => this.options().filter((c) => c.custom && c.code in this.rates()));

  /** Built-in currencies used by any cost of the trip, besides the base (the user's own are in their section). */
  protected readonly foreign = computed(() => {
    const trip = this.store.currentTrip()!;
    const used = new Set<CurrencyCode>([trip.currency]);
    for (const s of trip.scenarios) {
      s.stays.forEach((x) => used.add(x.nightlyRate.currency));
      s.items.forEach((x) => used.add(x.cost.currency));
    }
    return this.options().filter((c) => !c.custom && used.has(c.code) && c.code !== this.base());
  });

  /** What the typed code is, once it is a valid one. */
  protected readonly preview = computed(() => {
    const code = this.newCode();
    return isCurrencyCode(code) ? this.optionFor(code) : null;
  });

  /** ISO codes to suggest: the ones not in the list yet. */
  protected readonly suggestions = computed(() => {
    const listed = new Set(this.options().map((c) => c.code));
    return ISO_CODES.filter((code) => !listed.has(code));
  });

  isDirty(): boolean {
    return this.base() !== this.original || Object.keys(this.drafts()).length > 0 || Object.keys(this.added()).length > 0 || this.removed().size > 0;
  }

  protected nameOf(code: CurrencyCode): string {
    return currencyName(code);
  }

  private optionFor(code: CurrencyCode): CurrencyOption {
    return { code, symbol: currencySymbol(code), name: currencyName(code), custom: !isBuiltInCurrency(code) };
  }

  /** Units of `code` per 1 unit of the selected base (stored rates are per EUR). */
  protected rateFor(code: CurrencyCode): number {
    const drafted = this.drafts()[code];
    if (drafted) return drafted;
    const rates = this.rates();
    return +(rates[code] / rates[this.base()]).toFixed(4);
  }

  /** Typed rates are relative to the base they were typed against, so a new base starts clean. */
  protected selectBase(code: CurrencyCode): void {
    this.base.set(code);
    this.drafts.set({});
  }

  protected setDraft(code: CurrencyCode, value: number): void {
    if (value > 0) this.drafts.update((d) => ({ ...d, [code]: value }));
  }

  /** A currency can go when no trip uses it and it is not the one being chosen. */
  protected removable(code: CurrencyCode): boolean {
    return code !== this.base() && !this.store.usedCurrencies().has(code);
  }

  protected typeCode(input: HTMLInputElement): void {
    const code = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    if (input.value !== code) input.value = code;
    this.newCode.set(code);
    this.error.set(null);
  }

  protected add(): void {
    const code = this.newCode();
    const rate = this.newRate();
    let error: AddError | null = null;
    if (!isCurrencyCode(code)) error = 'invalidCode';
    else if (code in this.rates() || isBuiltInCurrency(code)) error = 'exists';
    else if (!(rate !== null && rate > 0 && Number.isFinite(rate))) error = 'invalidRate';
    this.error.set(error);
    if (error || rate === null) return;
    // Typed against the selected base; kept per 1 EUR like every stored rate.
    const perEur = rate * this.rates()[this.base()];
    this.removed.update((r) => new Set([...r].filter((c) => c !== code)));
    this.added.update((a) => ({ ...a, [code]: perEur }));
    this.newCode.set('');
    this.newRate.set(null);
  }

  protected remove(code: CurrencyCode): void {
    if (!this.removable(code)) return;
    if (code in this.added()) {
      this.added.update(({ [code]: _gone, ...rest }) => rest);
    } else {
      this.removed.update((r) => new Set([...r, code]));
    }
    this.drafts.update(({ [code]: _gone, ...rest }) => rest);
  }

  protected save(): void {
    for (const code of this.removed()) this.store.removeCurrency(code);
    for (const [code, perEur] of Object.entries(this.added())) {
      // Removed and added again in this dialog: it is still stored, so only its rate changes.
      if (code in this.store.rates()) this.store.setRate(code, perEur);
      else this.store.addCurrency(code, perEur);
    }
    const base = this.base();
    const entries = Object.entries(this.drafts()) as [CurrencyCode, number][];
    // Stored rates are "per 1 EUR": a rate typed against EUR fixes the base itself, so apply it first.
    const eur = entries.find(([code]) => code === 'EUR');
    if (eur && base !== 'EUR') this.store.setRate(base, 1 / eur[1]);
    for (const [code, value] of entries) {
      if (code !== 'EUR') this.store.setRate(code, value * this.store.rates()[base]);
    }
    if (base !== this.original) this.store.setTripCurrency(base);
    this.ref.close(true);
  }
}
