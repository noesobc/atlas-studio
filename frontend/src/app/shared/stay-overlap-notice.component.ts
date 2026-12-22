import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { overlappingStays, Scenario, stayOverlapMessage } from '@atlas/domain';
import { IconComponent } from './icon.component';

/**
 * A warning when two stays of the scenario share a night (Route & logistics, Budget).
 * Not a schedule conflict: one of them is probably a mistake, and both are paid.
 */
@Component({
  selector: 'app-stay-overlap-notice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, TranslocoPipe],
  // Its own bottom margin, so an empty notice leaves no gap.
  styles: `
    :host {
      display: block;
    }
    .stay-overlap {
      margin-bottom: var(--card-gap, 12px);
      display: grid;
      grid-template-columns: 18px minmax(0, 1fr);
      gap: 9px;
      align-items: start;
      padding: 10px 12px;
      border: 1px solid #eed8b5;
      border-radius: 10px;
      background: var(--warning-soft);
      color: #765735;
      font-size: 12px;
      line-height: 1.4;
    }
    app-icon {
      width: 16px;
      margin-top: 1px;
      color: #a35a1a;
    }
    strong,
    p {
      display: block;
      margin: 0;
    }
    p {
      color: #6f5a42;
    }
  `,
  template: `
    @if (overlaps().length) {
      <div class="stay-overlap" role="note">
        <app-icon name="warning" />
        <div>
          <strong>{{ 'shared.stayOverlap.title' | transloco }}</strong>
          @for (o of overlaps(); track o.first.id + o.second.id) {
            <p>{{ message(o) }}</p>
          }
          <p>{{ 'shared.stayOverlap.hint' | transloco }}</p>
        </div>
      </div>
    }
  `,
})
export class StayOverlapNoticeComponent {
  readonly scenario = input<Pick<Scenario, 'stays'> | null | undefined>();
  protected readonly overlaps = computed(() => {
    const scenario = this.scenario();
    return scenario ? overlappingStays(scenario) : [];
  });
  protected readonly message = stayOverlapMessage;
}
