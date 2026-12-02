import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { AtlasStore } from '../../state/atlas.store';
import { IconComponent } from '../icon.component';

/** Shown instead of a screen whose data could not be loaded; "Retry" loads it again. */
@Component({
  selector: 'app-load-error',
  imports: [TranslocoPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="load-error" role="alert">
      <span class="load-error-icon"><app-icon name="warning" /></span>
      <h1>{{ (title() ?? 'shared.states.error.title') | transloco }}</h1>
      <p>{{ 'shared.states.error.message' | transloco }}</p>
      <button type="button" class="primary-button" [disabled]="busy()" (click)="onRetry()">
        <app-icon name="refresh" /> {{ (busy() ? 'shared.states.retrying' : 'shared.states.retry') | transloco }}
      </button>
    </div>
  `,
  styles: `
    :host { display: block; padding: 24px 28px 28px; }
    .load-error {
      max-width: 460px;
      margin: 8vh auto 0;
      background: white;
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-sm);
      padding: 32px 28px;
      display: grid;
      justify-items: center;
      gap: 10px;
      text-align: center;
    }
    .load-error-icon {
      width: 46px; height: 46px; border-radius: 50%;
      display: grid; place-items: center;
      background: var(--warning-soft); color: var(--warning);
    }
    .load-error-icon .icon { width: 22px; }
    h1 { margin: 6px 0 0; font: 600 20px/1.2 var(--font-display); color: var(--ink); }
    p { margin: 0 0 8px; color: var(--muted); font-size: 13px; line-height: 1.6; }
    @media (max-width: 767.98px) { :host { padding: 18px 16px; } }
  `,
})
export class LoadErrorComponent {
  /** Translation key of the heading (defaults to a generic one). */
  readonly title = input<string>();
  private readonly store = inject(AtlasStore);
  protected readonly busy = signal(false);

  protected async onRetry(): Promise<void> {
    this.busy.set(true);
    try {
      await this.store.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
