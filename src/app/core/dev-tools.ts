import { InjectionToken, Type } from '@angular/core';
import { environment } from '../../environments/environment';

/**
 * Tools for development builds only. The production environment leaves them
 * undefined and never imports their code, so none of it ships.
 */
export interface DevTools {
  /**
   * Wraps a repository so that its calls go through a simulated network:
   * a configurable delay and, on demand, failures (to see loading and error states).
   */
  simulateNetwork<T extends object>(repo: T, name: string): T;
  /** Panel shown in Settings to configure the simulated network. */
  panel: Type<unknown>;
}

export const DEV_TOOLS = new InjectionToken<DevTools | null>('DEV_TOOLS', {
  providedIn: 'root',
  factory: () => environment.devTools ?? null,
});
