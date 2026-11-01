import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CurrencyCode } from '../../domain/models';
import { CURRENCIES } from '../../domain/money';
import { DirtyAware } from '../../shared/dialog/close-guard';
import { ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { AtlasStore } from '../../state/atlas.store';

/** Trip currency and exchange rates, opened from the budget header. */
@Component({
  selector: 'app-currency-dialog',
  imports: [ModalComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './currency.dialog.scss',
  template: `
    <app-modal
      eyebrow="MONEDA DEL VIAJE"
      heading="¿En qué moneda ves el presupuesto?"
      subtitle="Los totales, el objetivo y los límites se muestran en esta moneda. Cada gasto conserva la moneda en que lo registraste."
    >
      <div class="currency-options" role="radiogroup" aria-label="Moneda del viaje">
        @for (c of currencies; track c.code) {
          <button type="button" role="radio" class="currency-option" [class.active]="base() === c.code" [attr.aria-checked]="base() === c.code" (click)="selectBase(c.code)">
            <span class="symbol">{{ c.symbol }}</span>
            <span><strong>{{ c.code }}</strong><small>{{ c.label }}</small></span>
            @if (c.code === original) {
              <em>Actual</em>
            }
          </button>
        }
      </div>

      @if (base() !== original) {
        <p class="notice"><app-icon name="info" /> El objetivo y los límites se convertirán a {{ base() }} con los tipos de cambio de abajo.</p>
      }

      <h3 class="rates-title">Tipos de cambio</h3>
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
                [attr.aria-label]="'Cuántos ' + c.code + ' vale 1 ' + base()"
              />
              <b>{{ c.code }}</b>
            </label>
          }
        </div>
      } @else {
        <p class="rates-help">Todos los gastos están en {{ base() }}. Si registras un gasto en otra moneda, podrás ajustar aquí su tipo de cambio.</p>
      }

      <div class="form-actions">
        <button type="button" class="secondary-button" (click)="ref.close()">Cancelar</button>
        <button type="button" class="primary-button" (click)="save()">Guardar</button>
      </div>
    </app-modal>
  `,
})
export class CurrencyDialog implements DirtyAware {
  private readonly store = inject(AtlasStore);
  protected readonly ref = inject(DialogRef);
  protected readonly currencies = CURRENCIES;
  protected readonly original = this.store.currentTrip()!.currency;
  protected readonly base = signal<CurrencyCode>(this.original);
  /** Edited rates as "units of <code> per 1 <base>", keyed by code. */
  private readonly drafts = signal<Partial<Record<CurrencyCode, number>>>({});

  /** Other currencies used by any cost of the trip. */
  protected readonly foreign = computed(() => {
    const trip = this.store.currentTrip()!;
    const used = new Set<CurrencyCode>([trip.currency]);
    for (const s of trip.scenarios) {
      s.stays.forEach((x) => used.add(x.nightlyRate.currency));
      s.items.forEach((x) => used.add(x.cost.currency));
    }
    return CURRENCIES.filter((c) => used.has(c.code) && c.code !== this.base());
  });

  isDirty(): boolean {
    return this.base() !== this.original || Object.keys(this.drafts()).length > 0;
  }

  /** Units of `code` per 1 unit of the selected base (stored rates are per EUR). */
  protected rateFor(code: CurrencyCode): number {
    const drafted = this.drafts()[code];
    if (drafted) return drafted;
    const rates = this.store.rates();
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

  protected save(): void {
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
