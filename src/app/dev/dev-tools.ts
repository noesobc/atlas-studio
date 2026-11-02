import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { DevTools } from '../core/dev-tools';
import { IconComponent } from '../shared/icon.component';

/**
 * Development-only tools (imported solely by environment.development.ts):
 * a simulated network in front of the repositories, so loading skeletons and
 * error states can be seen with local data, and the panel that configures it.
 */

export interface NetworkSettings {
  /** Average delay of every repository call. */
  latencyMs: number;
  /** Reads (list, get, find…) of trip data fail. */
  failLoads: boolean;
  /** Writes (save, delete…) of trip data fail. */
  failSaves: boolean;
}

const STORAGE_KEY = 'atlas.dev.network';
export const MAX_LATENCY_MS = 10_000;
const READ_METHODS = /^(list|get|find|count|load)/;

export class SimulatedNetworkError extends Error {
  constructor(repository: string, method: string) {
    super(`Simulated network error: ${repository}.${method} (development)`);
    this.name = 'SimulatedNetworkError';
  }
}

/** Current settings: the environment's defaults, overridden by what was chosen in the panel. */
export const networkSettings = signal<NetworkSettings>({ latencyMs: 0, failLoads: false, failSaves: false });

function readSaved(): Partial<NetworkSettings> {
  try {
    return (JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? 'null') as Partial<NetworkSettings> | null) ?? {};
  } catch {
    return {};
  }
}

export function updateNetworkSettings(patch: Partial<NetworkSettings>): void {
  networkSettings.update((s) => ({ ...s, ...patch }));
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(networkSettings()));
  } catch {
    // Not saved; applies until the page reloads.
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Wraps a repository so that every call goes through the simulated network. */
export function simulateNetwork<T extends object>(repo: T, name: string): T {
  return new Proxy(repo, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function' || typeof prop !== 'string') return value;
      return async (...args: unknown[]) => {
        const { latencyMs, failLoads, failSaves } = networkSettings();
        // ±25% so parallel requests do not all arrive at once.
        if (latencyMs > 0) await sleep(latencyMs * (0.75 + Math.random() * 0.5));
        // Accounts only get the delay: failing them would just block signing in.
        const fails = name !== 'users' && (READ_METHODS.test(prop) ? failLoads : failSaves);
        if (fails) throw new SimulatedNetworkError(name, prop);
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

/** Settings → Developer: configures the simulated network. */
@Component({
  selector: 'app-dev-network-panel',
  imports: [TranslocoPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="dev-panel" aria-labelledby="dev-network-title">
      <span class="dev-badge">{{ 'dev.badge' | transloco }}</span>
      <h2 id="dev-network-title">{{ 'dev.network.title' | transloco }}</h2>
      <p>{{ 'dev.network.hint' | transloco }}</p>

      <div class="dev-field">
        <label for="dev-latency">{{ 'dev.network.latency' | transloco }}</label>
        <div class="dev-latency">
          <input id="dev-latency" type="number" min="0" [max]="max" step="100" inputmode="numeric" [value]="settings().latencyMs" (change)="setLatency($event)" />
          <span aria-hidden="true">ms</span>
        </div>
        <div class="dev-presets" role="group" [attr.aria-label]="'dev.network.presets' | transloco">
          @for (ms of presets; track ms) {
            <button type="button" class="chip" [class.active]="settings().latencyMs === ms" [attr.aria-pressed]="settings().latencyMs === ms" (click)="update({ latencyMs: ms })">
              {{ ms ? ms + ' ms' : ('dev.network.off' | transloco) }}
            </button>
          }
        </div>
      </div>

      <label class="dev-check">
        <input type="checkbox" name="failLoads" [checked]="settings().failLoads" (change)="update({ failLoads: checked($event) })" />
        {{ 'dev.network.failLoads' | transloco }}
      </label>
      <label class="dev-check">
        <input type="checkbox" name="failSaves" [checked]="settings().failSaves" (change)="update({ failSaves: checked($event) })" />
        {{ 'dev.network.failSaves' | transloco }}
      </label>

      <button type="button" class="secondary-button" (click)="reload()?.()"><app-icon name="refresh" /> {{ 'dev.network.reload' | transloco }}</button>
    </article>
  `,
  styles: `
    .dev-panel {
      position: relative;
      background: white;
      border: 1px dashed #c9b26b;
      border-radius: var(--radius-lg);
      padding: 22px 24px;
      display: grid;
      gap: 14px;
      align-content: start;
    }
    h2 { margin: 0; font: 600 17px var(--font-display); color: var(--ink); }
    p { margin: -6px 0 0; color: var(--muted); font-size: 13px; }
    .dev-badge {
      position: absolute; top: 16px; right: 18px;
      font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase;
      color: #6b4e00; background: #fbefc6; border-radius: 999px; padding: 3px 9px;
    }
    .dev-field { display: grid; gap: 8px; }
    .dev-field label { font-size: 12px; font-weight: 600; color: var(--ink); }
    .dev-latency { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 13px; }
    .dev-latency input {
      width: 120px; height: 38px; padding: 0 12px;
      border: 1px solid var(--line); border-radius: 10px; background: white;
      font-family: inherit; font-size: 13px; color: var(--ink);
    }
    .dev-latency input:focus-visible { outline: 2px solid var(--teal-700); outline-offset: 1px; border-color: var(--teal); }
    .dev-presets { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      height: 30px; padding: 0 12px; border-radius: 999px;
      border: 1px solid var(--line); background: white; color: var(--ink);
      font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .chip.active { border-color: var(--teal-700); background: #f2f9f7; color: var(--teal-700); }
    .chip:focus-visible { outline: 2px solid var(--teal-700); outline-offset: 2px; }
    .dev-check { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--ink); cursor: pointer; }
    .dev-check input { width: 16px; height: 16px; accent-color: var(--teal-700); }
    .secondary-button { justify-self: start; }
  `,
})
export class DevNetworkPanel {
  /** Reloads the signed-in user's data (passed in by the settings page). */
  readonly reload = input<() => void>();
  protected readonly settings = networkSettings;
  protected readonly presets = [0, 500, 1500, 3000];
  protected readonly max = MAX_LATENCY_MS;
  protected readonly update = updateNetworkSettings;

  protected setLatency(event: Event): void {
    const value = Math.round(Number((event.target as HTMLInputElement).value));
    updateNetworkSettings({ latencyMs: Number.isFinite(value) ? Math.min(MAX_LATENCY_MS, Math.max(0, value)) : 0 });
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}

/** Dev tools with the environment's default network settings (the panel's choices win). */
export function createDevTools(defaults: Partial<NetworkSettings> = {}): DevTools {
  networkSettings.set({ ...networkSettings(), ...defaults, ...readSaved() });
  // Also from the browser console, e.g. atlasDev.network({ latencyMs: 1500, failLoads: true }).
  (globalThis as { atlasDev?: unknown }).atlasDev = {
    network: (patch: Partial<NetworkSettings> = {}) => {
      updateNetworkSettings(patch);
      return networkSettings();
    },
  };
  return { simulateNetwork, panel: DevNetworkPanel };
}
