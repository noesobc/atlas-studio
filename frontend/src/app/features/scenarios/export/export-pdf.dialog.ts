import { TranslocoPipe } from '@jsverse/transloco';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ID } from '@atlas/domain';
import { FileExport } from '../../../core/file-export.service';
import { activeLocale, t } from '../../../core/i18n/locale';
import { ToastService } from '../../../core/toast.service';
import { ModalComponent } from '../../../shared/dialog/modal.component';
import { IconComponent } from '../../../shared/icon.component';
import { AtlasStore } from '../../../state/atlas.store';
import { buildScenarioReport } from './scenario-report';

export interface ExportPdfData {
  scenarioId: ID;
}

const PDF = 'application/pdf';

/** Asks whether to include prices, then makes the scenario PDF in the browser. */
@Component({
  selector: 'app-export-pdf-dialog',
  imports: [TranslocoPipe, ModalComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../../planner/planner-forms.scss',
  // Three actions don't fit side by side on a phone: the main one takes its own row.
  styles: `
    @media (max-width: 520px) {
      .form-actions {
        flex-wrap: wrap;
      }
      .form-actions .primary-button {
        flex: 1 0 100%;
        justify-content: center;
        order: -1;
      }
      .form-actions .secondary-button {
        flex: 1 1 0;
        justify-content: center;
      }
    }
  `,
  template: `
    <app-modal [eyebrow]="'scenarios.export.eyebrow' | transloco" [heading]="scenarioName" [subtitle]="'scenarios.export.subtitle' | transloco">
      <label class="switch-field">
        <input type="checkbox" role="switch" name="includePrices" [checked]="includePrices()" (change)="includePrices.set($any($event.target).checked)" />
        <span>
          <strong>{{ 'scenarios.export.includePrices' | transloco }}</strong>
          <small>{{ 'scenarios.export.includePricesHint' | transloco }}</small>
        </span>
      </label>
      <!-- Day by day is the logistics and what is booked; this adds the plans still to book. -->
      <label class="switch-field">
        <input type="checkbox" role="switch" name="includeUnbooked" [checked]="includeUnbooked()" (change)="includeUnbooked.set($any($event.target).checked)" />
        <span>
          <strong>{{ 'scenarios.export.includeUnbooked' | transloco }}</strong>
          <small>{{ 'scenarios.export.includeUnbookedHint' | transloco }}</small>
        </span>
      </label>
      <p class="notice"><app-icon name="info" /> {{ 'scenarios.export.privacyNote' | transloco }}</p>
      <div class="form-actions" modal-actions>
        <button type="button" class="secondary-button" (click)="ref.close()">{{ 'shared.actions.cancel' | transloco }}</button>
        @if (canShare) {
          <button type="button" class="secondary-button" [disabled]="busy()" (click)="export('share')"><app-icon name="share" /> {{ 'scenarios.export.share' | transloco }}</button>
        }
        <button type="button" class="primary-button" [disabled]="busy()" [attr.aria-busy]="busy()" (click)="export('download')">
          <app-icon name="download" /> {{ (busy() ? 'scenarios.export.creating' : 'scenarios.export.download') | transloco }}
        </button>
      </div>
    </app-modal>
  `,
})
export class ExportPdfDialog {
  private readonly store = inject(AtlasStore);
  private readonly files = inject(FileExport);
  private readonly toast = inject(ToastService);
  protected readonly ref = inject(DialogRef);
  private readonly data = inject<ExportPdfData>(DIALOG_DATA);

  protected readonly scenarioName = this.store.currentTrip()?.scenarios.find((s) => s.id === this.data.scenarioId)?.name ?? '';
  protected readonly includePrices = signal(true);
  protected readonly includeUnbooked = signal(false);
  protected readonly busy = signal(false);
  protected readonly canShare = this.files.canShare(PDF);

  protected async export(how: 'download' | 'share'): Promise<void> {
    const trip = this.store.currentTrip();
    const scenario = trip?.scenarios.find((s) => s.id === this.data.scenarioId);
    if (!trip || !scenario || this.busy()) return;
    this.busy.set(true);
    try {
      const report = buildScenarioReport(trip, scenario, this.store.rates(), { includePrices: this.includePrices(), includeUnbooked: this.includeUnbooked() });
      // Loaded on demand: pdfmake and the fonts stay out of the app bundle.
      const { renderScenarioPdf } = await import('./scenario-pdf');
      const file = new File([await renderScenarioPdf(report, activeLocale())], report.fileName, { type: PDF });
      if (how === 'share') {
        try {
          if ((await this.files.share(file, report.title)) === 'cancelled') return;
        } catch {
          // Sharing can be refused (e.g. the click is too old by the time the file is ready): download instead.
          this.files.download(file);
        }
      } else {
        this.files.download(file);
        this.toast.show(t('scenarios.export.saved'));
      }
      this.ref.close();
    } catch (error) {
      console.error(error);
      this.toast.show(t('scenarios.export.failed'), 'error');
    } finally {
      this.busy.set(false);
    }
  }
}
