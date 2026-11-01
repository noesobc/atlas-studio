import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Trip } from '../../domain/models';
import { DialogService } from '../../shared/dialog/dialog.service';
import { AtlasStore } from '../../state/atlas.store';
import { TripFormData, TripFormDialog } from './trip-form.dialog';

/** UI flows around trips shared by the dashboard and the trips list. */
@Injectable({ providedIn: 'root' })
export class TripActions {
  private readonly dialogs = inject(DialogService);
  private readonly store = inject(AtlasStore);
  private readonly router = inject(Router);

  async create(): Promise<void> {
    const ref = this.dialogs.open<string, TripFormData>(TripFormDialog, {});
    const id = await firstValueFrom(ref.closed);
    if (id) void this.router.navigate(['/trips', id, 'studio']);
  }

  edit(trip: Trip): void {
    this.dialogs.open<string, TripFormData>(TripFormDialog, { trip });
  }

  async remove(trip: Trip): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: `¿Eliminar «${trip.name}»?`,
      message: trip.reservations.length
        ? `Se borrarán sus escenarios y también los registros de sus ${trip.reservations.length} reservas y pagos (no se anulan con los proveedores). Esta acción no se puede deshacer.`
        : 'Se borrarán sus escenarios e itinerarios. Esta acción no se puede deshacer.',
      confirmLabel: trip.reservations.length ? 'Eliminar viaje y registros' : 'Eliminar viaje',
      danger: true,
    });
    if (ok) this.store.deleteTrip(trip.id);
  }
}
