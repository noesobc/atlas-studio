import { Injectable, signal } from '@angular/core';

/**
 * Stadia Maps API key, replaced at build time with the STADIA_API_KEY
 * environment variable (`scripts/ng.mjs` passes it as `--define`). It is empty
 * on the web: Stadia authenticates browsers by their domain. Only the native
 * app (Capacitor), which has no domain of its own, needs a key. It is never
 * written in the repository; see docs/deployment.md.
 */
declare const STADIA_API_KEY: string;
const API_KEY: string = typeof STADIA_API_KEY === 'string' ? STADIA_API_KEY : '';

const withKey = (url: string) => (API_KEY ? `${url}${url.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(API_KEY)}` : url);

/**
 * Raster tiles: Alidade Smooth, Stadia's muted style (soft colours, quiet
 * labels), which suits the app's palette. `{r}` asks for @2x tiles on sharp screens.
 */
export const TILE_URL = withKey('https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png');
export const TILE_MAX_ZOOM = 20;

/** Attribution Stadia requires on every map: Stadia Maps, OpenMapTiles and OpenStreetMap. */
export const TILE_ATTRIBUTION =
  '&copy; <a href="https://stadiamaps.com/" target="_blank" rel="noopener">Stadia Maps</a> ' +
  '&copy; <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> ' +
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

/** Stadia's place autocomplete (Pelias-compatible GeoJSON). */
export function autocompleteUrl(text: string, lang: string, size = 6): string {
  return withKey(`https://api.stadiamaps.com/geocoding/v1/autocomplete?text=${encodeURIComponent(text)}&size=${size}&lang=${encodeURIComponent(lang)}`);
}

/**
 * Why the map service can't be used:
 * - `quota`: the account's credits ran out (429);
 * - `unauthorized`: this domain (or the key) is not allowed (401/403);
 * - `unavailable`: the service can't be reached.
 */
export type MapProblem = 'quota' | 'unauthorized' | 'unavailable';

export function problemFromStatus(status: number): MapProblem | null {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 429) return 'quota';
  return null;
}

/**
 * What the app knows about the map service, shared by every map and the place
 * search: once tiles fail for a quota or authorization reason, all maps show a
 * notice instead of broken tiles.
 */
@Injectable({ providedIn: 'root' })
export class MapProvider {
  readonly problem = signal<MapProblem | null>(null);
  private checking = false;

  /**
   * An image can't tell why it failed, so the first failed tile is fetched
   * again to read its status. One check at a time; none once a problem is known.
   */
  async tileFailed(url: string): Promise<void> {
    if (this.checking || this.problem() || !url) return;
    this.checking = true;
    try {
      const res = await fetch(url, { cache: 'no-store', referrerPolicy: 'strict-origin-when-cross-origin' });
      const problem = problemFromStatus(res.status);
      if (problem) this.problem.set(problem);
    } catch {
      this.problem.set('unavailable');
    } finally {
      this.checking = false;
    }
  }
}
