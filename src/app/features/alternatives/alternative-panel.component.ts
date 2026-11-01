import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ToastService } from '../../core/toast.service';
import { ID } from '../../domain/models';
import { DialogService } from '../../shared/dialog/dialog.service';
import { ModalComponent } from '../../shared/dialog/modal.component';
import { IconComponent } from '../../shared/icon.component';
import { MoneyPipe, PluralPipe } from '../../shared/pipes';
import { AtlasStore } from '../../state/atlas.store';
import { PlannerActions } from '../planner/planner-actions.service';
import { AlternativeFormData, AlternativeFormDialog } from './alternative-form.dialog';
import { alternativeMeta, AlternativeOption, describeGroup, GROUP_KIND_LABELS, GROUP_STATUS_LABELS } from './alternatives.logic';

export interface AlternativePanelData {
  groupId: ID;
  /** Open the new-option form right away (the "Añadir otra opción" shortcut). */
  addOption?: boolean;
}

/** Right-hand panel to compare, edit and choose the options of one group. */
@Component({
  selector: 'app-alternative-panel',
  imports: [PluralPipe, ModalComponent, IconComponent, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './alternative-panel.component.scss',
  template: `
    @if (view(); as v) {
      @let trip = store.currentTrip()!;
      <app-modal variant="drawer" [eyebrow]="kindLabels[v.group.kind] + ' · ' + v.context" [heading]="v.group.title">
        <div class="panel-status">
          <span class="badge" [class]="v.status">{{ statusLabels[v.status] }}</span>
          <span>{{ v.options.length | plural: 'option' }}</span>
        </div>

        @if (store.summary(); as s) {
          <div class="panel-budget" aria-live="polite">
            <span>Presupuesto · {{ store.activeScenario()?.name }}</span>
            @if (s.target > 0) {
              <strong>{{ s.total | money: trip.currency }} <small>/ {{ s.target | money: trip.currency }}</small></strong>
              <em [class.over]="s.available < 0">{{ (s.available < 0 ? -s.available : s.available) | money: trip.currency }} {{ s.available >= 0 ? 'libres' : 'por encima del objetivo' }}</em>
            } @else {
              <strong>{{ s.total | money: trip.currency }}</strong>
              <em>Sin objetivo</em>
            }
          </div>
        }

        <div class="options" role="radiogroup" [attr.aria-label]="'Opciones para ' + v.group.title">
          @for (o of v.options; track o.alternative.id) {
            <div class="option" [class.selected]="o.selected">
              <button
                type="button"
                class="option-select"
                role="radio"
                [attr.aria-checked]="o.selected"
                [disabled]="v.status === 'reserved' && !o.selected"
                (click)="choose(o)"
              >
                <span class="radio"></span>
                <span class="option-main">
                  <span class="option-title">
                    <strong>{{ o.alternative.title }}</strong>
                    @if (o.reserved) {
                      <span class="badge reserved">Reservado</span>
                    }
                    @if (o.totalBase === v.cheapest && v.options.length > 1) {
                      <span class="badge paid">Más económico</span>
                    }
                  </span>
                  @if (meta(o); as m) {
                    <small>{{ m }}</small>
                  }
                  @if (o.alternative.details) {
                    <span class="details">{{ o.alternative.details }}</span>
                  }
                </span>
                <span class="option-price">
                  <strong>{{ o.totalBase | money: trip.currency }}</strong>
                  <span>{{ o.alternative.price.amount | money: o.alternative.price.currency : true }} × {{ o.multiplier }}</span>
                  @if (o.selected) {
                    <em class="chosen"><app-icon name="check" /> Elegida</em>
                  } @else {
                    <em [class.cheaper]="o.delta < 0" [class.pricier]="o.delta > 0">{{ o.delta | money: trip.currency : false : true }}</em>
                  }
                </span>
              </button>
              <div class="option-tools">
                @if (o.alternative.url) {
                  <a class="icon-button plain" [href]="o.alternative.url" target="_blank" rel="noopener" [attr.aria-label]="'Abrir enlace de ' + o.alternative.title"><app-icon name="arrow" /></a>
                }
                <button type="button" class="icon-button plain" (click)="edit(o)" [attr.aria-label]="'Editar opción ' + o.alternative.title"><app-icon name="edit" /></button>
                <button
                  type="button"
                  class="icon-button plain"
                  [disabled]="o.selected"
                  [title]="o.selected ? 'No puedes eliminar la opción elegida' : 'Eliminar opción'"
                  (click)="remove(o)"
                  [attr.aria-label]="'Eliminar opción ' + o.alternative.title"
                >
                  <app-icon name="trash" />
                </button>
              </div>
            </div>
          }
        </div>

        <button type="button" class="dashed-add" (click)="add()"><app-icon name="plus" /> Añadir opción</button>

        @if (v.status === 'reserved') {
          <div class="notice-line">
            <app-icon name="ticket" />
            <span>La opción elegida tiene una reserva registrada, así que la comparación queda bloqueada. Para elegir otra, elimina antes el registro de la reserva (y anúlala con el proveedor si hace falta).</span>
            <button type="button" class="link-button" (click)="manageBooking()">Gestionar reserva</button>
          </div>
        } @else if (v.status === 'single') {
          <p class="notice-line"><app-icon name="info" /> Añade al menos otra opción para poder compararlas.</p>
        }

        <div class="panel-footer">
          <button type="button" class="primary-button full" (click)="ref.close()">Listo</button>
        </div>
      </app-modal>
    }
  `,
})
export class AlternativePanelComponent {
  protected readonly store = inject(AtlasStore);
  protected readonly ref = inject(DialogRef);
  private readonly data = inject<AlternativePanelData>(DIALOG_DATA);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly planner = inject(PlannerActions);
  protected readonly kindLabels = GROUP_KIND_LABELS;
  protected readonly statusLabels = GROUP_STATUS_LABELS;
  protected readonly meta = (o: AlternativeOption) => alternativeMeta(o.alternative);

  /** Recomputed from the store, so edits and choices show up immediately. */
  protected readonly view = computed(() => {
    const trip = this.store.currentTrip();
    const scenario = this.store.activeScenario();
    const group = scenario?.alternativeGroups.find((g) => g.id === this.data.groupId);
    return trip && scenario && group ? describeGroup(trip, scenario, group, this.store.rates()) : null;
  });

  constructor() {
    if (this.data.addOption) afterNextRender(() => this.add());
  }

  protected choose(option: AlternativeOption): void {
    const v = this.view();
    if (!v || option.selected) {
      if (v && !v.group.decided) this.store.setGroupDecided(v.group.id, true);
      return;
    }
    this.store.selectAlternative(v.group.id, option.alternative.id);
  }

  protected manageBooking(): void {
    const v = this.view();
    if (v) this.planner.booking(v.group.kind === 'stay' ? 'stay' : 'item', v.group.targetId);
  }

  protected add(): void {
    const v = this.view();
    if (v) this.dialogs.open<boolean, AlternativeFormData>(AlternativeFormDialog, { group: v.group });
  }

  protected edit(option: AlternativeOption): void {
    const v = this.view();
    if (v) this.dialogs.open<boolean, AlternativeFormData>(AlternativeFormDialog, { group: v.group, alternative: option.alternative });
  }

  protected remove(option: AlternativeOption): void {
    const v = this.view();
    if (!v) return;
    const snapshot = this.store.currentTrip()!;
    this.store.removeAlternative(v.group.id, option.alternative.id);
    this.toast.showWithAction(`Opción «${option.alternative.title}» eliminada`, { label: 'Deshacer', run: () => this.store.restoreTrip(snapshot) });
  }
}
