import { DialogRef } from '@angular/cdk/dialog';

/** Dialog components that can hold unsaved input implement this. */
export interface DirtyAware {
  isDirty(): boolean;
}

/**
 * Close handlers registered by DialogService for each open dialog. Kept in its
 * own module so the modal shell can request a guarded close without importing
 * DialogService (which would create an import cycle through ConfirmDialog).
 */
export const closeRequests = new WeakMap<DialogRef<unknown, unknown>, () => void>();
