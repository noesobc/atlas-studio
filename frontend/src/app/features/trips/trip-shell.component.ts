import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { LoadErrorComponent } from '../../shared/states/load-error.component';
import { SkeletonComponent, SkeletonVariant } from '../../shared/states/skeleton.component';
import { AtlasStore } from '../../state/atlas.store';

const TRIP_SCREENS: SkeletonVariant[] = ['studio', 'scenarios', 'calendar', 'budget'];

/**
 * Binds the `:tripId` route param to the store so child pages read the current
 * trip. While the trips load it shows the skeleton of the screen being opened,
 * and the error state (with retry) if they could not be loaded.
 */
@Component({
  selector: 'app-trip-shell',
  imports: [TranslocoPipe, RouterOutlet, RouterLink, SkeletonComponent, LoadErrorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (store.status()) {
      @case ('loading') {
        <app-skeleton [variant]="screen()" />
      }
      @case ('error') {
        <app-load-error title="shared.states.error.tripTitle" />
      }
      @default {
        @if (ready()) {
          <router-outlet />
        } @else {
          <div class="page">
            <div class="empty-state">
              <strong>{{ 'trips.notFound.title' | transloco }}</strong>
              {{ 'trips.notFound.message' | transloco }}
              <a class="primary-button" routerLink="/trips">{{ 'trips.notFound.action' | transloco }}</a>
            </div>
          </div>
        }
      }
    }
  `,
})
export class TripShellComponent {
  protected readonly store = inject(AtlasStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly tripId = input.required<string>();

  protected readonly ready = computed(() => this.store.currentTrip()?.id === this.tripId());

  /** Child route being shown (trips/:id/<screen>). */
  private childPath(): string | undefined {
    // During activation the child route exists but has no snapshot yet.
    return this.route.snapshot?.firstChild?.routeConfig?.path ?? this.route.firstChild?.snapshot?.routeConfig?.path;
  }

  private readonly child = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.childPath()),
    ),
    { initialValue: this.childPath() },
  );

  /** Screen being opened, for its skeleton. */
  protected readonly screen = computed<SkeletonVariant>(() => {
    const path = this.child() as SkeletonVariant;
    return TRIP_SCREENS.includes(path) ? path : 'studio';
  });

  constructor() {
    effect(() => {
      if (this.store.loaded()) this.store.selectTrip(this.tripId());
    });
  }
}
