import { t } from '../../core/i18n/locale';
import { plural } from '../../core/i18n/plural';
import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Trip } from '@atlas/domain';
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
      title: t('trips.delete.title', { name: trip.name }),
      message: trip.reservations.length
        ? t('trips.delete.messageWithBookings', { bookings: plural(trip.reservations.length, 'booking') })
        : t('trips.delete.message'),
      confirmLabel: t(trip.reservations.length ? 'trips.delete.confirmWithRecords' : 'trips.delete.confirm'),
      danger: true,
    });
    // Only after the user confirmed: then booking records go too.
    if (ok) this.store.deleteTrip(trip.id, { removeReservations: trip.reservations.length > 0 });
  }
}
