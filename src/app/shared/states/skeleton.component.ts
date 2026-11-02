import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** The screens that have a loading skeleton. */
export type SkeletonVariant = 'dashboard' | 'trips' | 'studio' | 'scenarios' | 'calendar' | 'budget';

/**
 * Placeholder in the shape of a screen while its data loads. Screen readers
 * hear "Loading…" once; the blocks themselves are hidden from them.
 */
@Component({
  selector: 'app-skeleton',
  imports: [TranslocoPipe, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status', 'aria-live': 'polite', '[attr.data-variant]': 'variant()' },
  template: `
    <h1 class="sr-only">{{ 'shared.states.loading' | transloco }}</h1>
    <div class="sk-page" aria-hidden="true">
      @switch (variant()) {
        @case ('dashboard') {
          <div class="sk-row end"><i class="sk sk-button"></i></div>
          <i class="sk sk-hero"></i>
          <div class="sk-cols two">
            <div class="sk-card">@for (n of rows(4); track n) { <i class="sk sk-line" [style.width.%]="90 - n * 12"></i> }</div>
            <div class="sk-card">@for (n of rows(4); track n) { <i class="sk sk-line" [style.width.%]="80 - n * 10"></i> }</div>
          </div>
          <i class="sk sk-heading"></i>
          <div class="sk-grid">@for (n of rows(3); track n) { <ng-container *ngTemplateOutlet="tripCard" /> }</div>
        }
        @case ('trips') {
          <ng-container *ngTemplateOutlet="head" />
          <div class="sk-row between"><i class="sk sk-tabs"></i><i class="sk sk-search"></i></div>
          <div class="sk-grid">@for (n of rows(6); track n) { <ng-container *ngTemplateOutlet="tripCard" /> }</div>
        }
        @case ('studio') {
          <ng-container *ngTemplateOutlet="head" />
          <div class="sk-cols studio">
            <div class="sk-card">
              <i class="sk sk-tabs"></i>
              @for (n of rows(5); track n) {
                <div class="sk-item"><i class="sk sk-dot"></i><span><i class="sk sk-line" [style.width.%]="70 - n * 6"></i><i class="sk sk-line short"></i></span></div>
              }
            </div>
            <i class="sk sk-map"></i>
            <div class="sk-card">@for (n of rows(6); track n) { <i class="sk sk-line" [style.width.%]="95 - n * 9"></i> }</div>
          </div>
        }
        @case ('scenarios') {
          <ng-container *ngTemplateOutlet="head" />
          <div class="sk-grid">
            @for (n of rows(3); track n) {
              <div class="sk-card tall">
                <i class="sk sk-line" style="width: 50%"></i>
                <i class="sk sk-line short"></i>
                <div class="sk-stats">@for (m of rows(4); track m) { <i class="sk sk-stat"></i> }</div>
              </div>
            }
          </div>
          <div class="sk-card">@for (n of rows(5); track n) { <i class="sk sk-line"></i> }</div>
        }
        @case ('calendar') {
          <ng-container *ngTemplateOutlet="head" />
          <div class="sk-row between"><i class="sk sk-tabs"></i><i class="sk sk-search"></i></div>
          <div class="sk-calendar">
            @for (n of rows(7); track n) {
              <div class="sk-day">
                <i class="sk sk-line short"></i>
                <i class="sk sk-event" [style.height.px]="40 + (n % 3) * 26" [style.margin-top.px]="(n % 4) * 30"></i>
                @if (n % 2) { <i class="sk sk-event" style="height: 46px"></i> }
              </div>
            }
          </div>
        }
        @case ('budget') {
          <ng-container *ngTemplateOutlet="head" />
          <div class="sk-stats four">@for (n of rows(4); track n) { <div class="sk-card"><i class="sk sk-line short"></i><i class="sk sk-figure"></i></div> }</div>
          <div class="sk-cols two">
            <div class="sk-card"><i class="sk sk-chart"></i></div>
            <div class="sk-card">@for (n of rows(4); track n) { <i class="sk sk-line"></i> }</div>
          </div>
          <div class="sk-card">@for (n of rows(6); track n) { <i class="sk sk-line"></i> }</div>
        }
      }
    </div>

    <ng-template #head>
      <div class="sk-head">
        <span><i class="sk sk-eyebrow"></i><i class="sk sk-title"></i><i class="sk sk-line short"></i></span>
        <i class="sk sk-button"></i>
      </div>
    </ng-template>
    <ng-template #tripCard>
      <div class="sk-card flush"><i class="sk sk-cover"></i><span class="sk-pad"><i class="sk sk-line" style="width: 60%"></i><i class="sk sk-line short"></i><i class="sk sk-line"></i></span></div>
    </ng-template>
  `,
  styleUrl: './skeleton.component.scss',
})
export class SkeletonComponent {
  readonly variant = input.required<SkeletonVariant>();

  protected rows(count: number): number[] {
    return Array.from({ length: count }, (_, i) => i);
  }
}
