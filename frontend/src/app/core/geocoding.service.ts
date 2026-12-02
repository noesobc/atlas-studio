import { Injectable } from '@angular/core';
import { activeLocale } from './i18n/locale';
import { autocompleteUrl, MapProblem, problemFromStatus } from '../map/map-provider';

export interface GeoResult {
  name: string;
  label: string;
  country?: string;
  lat: number;
  lng: number;
}

/** A place in Stadia's autocomplete answer (GeoJSON, Pelias-compatible). */
interface StadiaFeature {
  geometry: { coordinates: [number, number] };
  properties: { name?: string; label?: string; country?: string };
}

/** The search service refused or couldn't be reached; `reason` says why. */
export class GeocodingError extends Error {
  constructor(readonly reason: MapProblem) {
    super(`Geocoding unavailable: ${reason}`);
  }
}

/** After a refusal, no request is sent for this long (quota) or for the rest of the session (domain). */
const QUOTA_PAUSE_MS = 5 * 60_000;

/** Offline fallback so common destinations work without network access. */
const GAZETTEER: GeoResult[] = [
  ['Naples', 'Italy', 40.8518, 14.2681],
  ['Rome', 'Italy', 41.9028, 12.4964],
  ['Florence', 'Italy', 43.7696, 11.2558],
  ['Venice', 'Italy', 45.4408, 12.3155],
  ['Milan', 'Italy', 45.4642, 9.19],
  ['Positano', 'Italy', 40.6281, 14.485],
  ['Amalfi', 'Italy', 40.634, 14.6027],
  ['Sorrento', 'Italy', 40.6263, 14.3758],
  ['Capri', 'Italy', 40.5507, 14.2426],
  ['Praiano', 'Italy', 40.6122, 14.5233],
  ['Ravello', 'Italy', 40.6492, 14.6117],
  ['Barcelona', 'Spain', 41.3874, 2.1686],
  ['Madrid', 'Spain', 40.4168, -3.7038],
  ['Seville', 'Spain', 37.3891, -5.9845],
  ['Valencia', 'Spain', 39.4699, -0.3763],
  ['Granada', 'Spain', 37.1773, -3.5986],
  ['Palma', 'Spain', 39.5696, 2.6502],
  ['Lisbon', 'Portugal', 38.7223, -9.1393],
  ['Porto', 'Portugal', 41.1579, -8.6291],
  ['Sintra', 'Portugal', 38.8029, -9.3817],
  ['Paris', 'France', 48.8566, 2.3522],
  ['Nice', 'France', 43.7102, 7.262],
  ['London', 'United Kingdom', 51.5072, -0.1276],
  ['Edinburgh', 'United Kingdom', 55.9533, -3.1883],
  ['Amsterdam', 'Netherlands', 52.3676, 4.9041],
  ['Berlin', 'Germany', 52.52, 13.405],
  ['Munich', 'Germany', 48.1351, 11.582],
  ['Vienna', 'Austria', 48.2082, 16.3738],
  ['Prague', 'Czechia', 50.0755, 14.4378],
  ['Copenhagen', 'Denmark', 55.6761, 12.5683],
  ['Zurich', 'Switzerland', 47.3769, 8.5417],
  ['Basel', 'Switzerland', 47.5596, 7.5886],
  ['Bern', 'Switzerland', 46.948, 7.4474],
  ['Lucerne', 'Switzerland', 47.0502, 8.3093],
  ['Geneva', 'Switzerland', 46.2044, 6.1432],
  ['Strasbourg', 'France', 48.5734, 7.7521],
  ['Colmar', 'France', 48.079, 7.3585],
  ['San José', 'Costa Rica', 9.9281, -84.0907],
  ['Stockholm', 'Sweden', 59.3293, 18.0686],
  ['Athens', 'Greece', 37.9838, 23.7275],
  ['Santorini', 'Greece', 36.3932, 25.4615],
  ['Istanbul', 'Türkiye', 41.0082, 28.9784],
  ['Marrakesh', 'Morocco', 31.6295, -7.9811],
  ['New York', 'United States', 40.7128, -74.006],
  ['Mexico City', 'Mexico', 19.4326, -99.1332],
  ['Cancún', 'Mexico', 21.1619, -86.8515],
  ['Buenos Aires', 'Argentina', -34.6037, -58.3816],
  ['Tokyo', 'Japan', 35.6762, 139.6503],
  ['Kyoto', 'Japan', 35.0116, 135.7681],
  ['Osaka', 'Japan', 34.6937, 135.5023],
  ['Bangkok', 'Thailand', 13.7563, 100.5018],
  ['Bali', 'Indonesia', -8.3405, 115.092],
].map(([name, country, lat, lng]) => ({ name: name as string, country: country as string, label: `${name}, ${country}`, lat: lat as number, lng: lng as number }));

const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Place search: the offline list of cities, and Stadia Maps' autocomplete.
 * The caller waits for a pause in typing and a minimum of characters
 * (`PlaceSearchComponent`); here answers are cached per language and text,
 * and only one request runs at a time: a new search cancels the one under way.
 */
@Injectable({ providedIn: 'root' })
export class GeocodingService {
  private readonly cache = new Map<string, GeoResult[]>();
  private current?: AbortController;
  /** Set after a refusal: why, and until when (Infinity for the session). */
  private blocked?: { reason: MapProblem; until: number };

  searchOffline(query: string): GeoResult[] {
    const q = normalize(query.trim());
    if (q.length < 2) return [];
    return GAZETTEER.filter((g) => normalize(g.name).startsWith(q) || normalize(g.label).includes(q)).slice(0, 5);
  }

  async search(query: string, signal?: AbortSignal): Promise<GeoResult[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    // Stadia takes the language subtag ("es" from "es-ES").
    const lang = activeLocale().split('-')[0];
    const key = `${lang}:${q.toLowerCase()}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    if (this.blocked && Date.now() < this.blocked.until) throw new GeocodingError(this.blocked.reason);

    // One request at a time: the previous one is cancelled, as is this one if the caller gives up.
    this.current?.abort();
    const controller = new AbortController();
    this.current = controller;
    signal?.addEventListener('abort', () => controller.abort(), { once: true });

    let res: Response;
    try {
      res = await fetch(autocompleteUrl(q, lang), { signal: controller.signal, headers: { Accept: 'application/json' }, referrerPolicy: 'strict-origin-when-cross-origin' });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new GeocodingError('unavailable');
    } finally {
      if (this.current === controller) this.current = undefined;
    }
    if (!res.ok) {
      const reason = problemFromStatus(res.status);
      if (reason) this.blocked = { reason, until: reason === 'quota' ? Date.now() + QUOTA_PAUSE_MS : Infinity };
      throw new GeocodingError(reason ?? 'unavailable');
    }
    const data = (await res.json()) as { features?: StadiaFeature[] };
    const results = (data.features ?? [])
      .filter((f) => f.geometry?.coordinates?.length === 2)
      .map((f) => {
        const [lng, lat] = f.geometry.coordinates;
        const label = f.properties.label ?? f.properties.name ?? '';
        return { name: f.properties.name || label.split(',')[0], label, country: f.properties.country, lat, lng };
      });
    this.cache.set(key, results);
    return results;
  }
}
