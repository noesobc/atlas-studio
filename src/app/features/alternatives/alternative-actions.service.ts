import { inject, Injectable } from '@angular/core';
import { AlternativeGroup, ID } from '../../domain/models';
import { DialogService } from '../../shared/dialog/dialog.service';
import { AtlasStore } from '../../state/atlas.store';
import { AlternativePanelComponent, AlternativePanelData } from './alternative-panel.component';

/**
 * Entry points to compare options of a single itinerary element (Trip Studio).
 * Scenarios compare whole trips; this compares one flight, stay or activity.
 */
@Injectable({ providedIn: 'root' })
export class AlternativeActions {
  private readonly dialogs = inject(DialogService);
  private readonly store = inject(AtlasStore);

  open(groupId: ID, addOption = false): void {
    this.dialogs.drawer<void, AlternativePanelData>(AlternativePanelComponent, { groupId, addOption });
  }

  /**
   * "Añadir otra opción": starts a comparison from the element's current option
   * (if there is none yet) and opens the panel straight on the new-option form.
   */
  addOption(kind: AlternativeGroup['kind'], targetId: ID, title: string): void {
    const existing = this.store.activeScenario()?.alternativeGroups.find((g) => g.targetId === targetId);
    const id = existing?.id ?? this.store.createAlternativeGroup(kind, targetId, title);
    if (id) this.open(id, true);
  }
}
