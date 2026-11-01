import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AtlasStore } from '../../state/atlas.store';

/** Binds the `:tripId` route param to the store so child pages read the current trip. */
@Component({
  selector: 'app-trip-shell',
  imports: [RouterOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (ready()) {
      <router-outlet />
    } @else if (store.loaded()) {
      <div class="page">
        <div class="empty-state">
          <strong>No encontramos este viaje</strong>
          Puede que se haya eliminado o que el enlace no sea correcto.
          <a class="primary-button" routerLink="/trips">Ver mis viajes</a>
        </div>
      </div>
    }
  `,
})
export class TripShellComponent {
  protected readonly store = inject(AtlasStore);
  readonly tripId = input.required<string>();

  protected readonly ready = computed(() => this.store.currentTrip()?.id === this.tripId());

  constructor() {
    effect(() => {
      if (this.store.loaded()) this.store.selectTrip(this.tripId());
    });
  }
}
