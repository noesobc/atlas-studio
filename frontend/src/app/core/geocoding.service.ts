import { Injectable } from '@angular/core';
import { distanceKm, type GeoPoint } from '@atlas/domain';
import { activeLocale } from './i18n/locale';
import { autocompleteUrl, MapProblem, problemFromStatus } from '../map/map-provider';

export interface GeoResult {
  /** Name in the app's language when known ("Zúrich" in Spanish). */
  name: string;
  /** Name and country, for the suggestion list ("Zúrich, Suiza"). */
  label: string;
  /** Country name in the app's language, from its ISO code when there is one. */
  country?: string;
  /** ISO 3166-1 alpha-2 code, e.g. "CH". */
  countryCode?: string;
  lat: number;
  lng: number;
}

/** A place in Stadia's autocomplete answer (GeoJSON, Pelias-compatible). */
interface StadiaFeature {
  geometry: { coordinates: [number, number] };
  properties: { name?: string; label?: string; country?: string; country_code?: string };
}

/** The search service refused or couldn't be reached; `reason` says why. */
export class GeocodingError extends Error {
  constructor(readonly reason: MapProblem) {
    super(`Geocoding unavailable: ${reason}`);
  }
}

/** After a refusal, no request is sent for this long (quota) or for the rest of the session (domain). */
const QUOTA_PAUSE_MS = 5 * 60_000;

/**
 * A country's name in the given language from its ISO 3166-1 alpha-2 code
 * ("CH" → "Suiza" in Spanish, "Elveția" in Romanian), or undefined if unknown.
 */
export function countryName(code: string | undefined, locale = activeLocale()): string | undefined {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return undefined;
  try {
    const name = new Intl.DisplayNames([locale], { type: 'region' }).of(code.toUpperCase());
    return name && name !== code.toUpperCase() ? name : undefined;
  } catch {
    return undefined;
  }
}

/** One city of the offline list: its name in English, and in Spanish and Romanian where they differ. */
type City = [en: string, es: string | null, ro: string | null, country: string, lat: number, lng: number];

/** Offline fallback so common destinations work without network access, named in each language of the app. */
const CITIES: City[] = [
  ['Naples', 'Nápoles', 'Napoli', 'IT', 40.8518, 14.2681],
  ['Rome', 'Roma', 'Roma', 'IT', 41.9028, 12.4964],
  ['Florence', 'Florencia', 'Florența', 'IT', 43.7696, 11.2558],
  ['Venice', 'Venecia', 'Veneția', 'IT', 45.4408, 12.3155],
  ['Milan', 'Milán', 'Milano', 'IT', 45.4642, 9.19],
  ['Positano', null, null, 'IT', 40.6281, 14.485],
  ['Amalfi', null, null, 'IT', 40.634, 14.6027],
  ['Sorrento', null, null, 'IT', 40.6263, 14.3758],
  ['Capri', null, null, 'IT', 40.5507, 14.2426],
  ['Praiano', null, null, 'IT', 40.6122, 14.5233],
  ['Ravello', null, null, 'IT', 40.6492, 14.6117],
  ['Barcelona', null, null, 'ES', 41.3874, 2.1686],
  ['Madrid', null, null, 'ES', 40.4168, -3.7038],
  ['Seville', 'Sevilla', 'Sevilla', 'ES', 37.3891, -5.9845],
  ['Valencia', null, null, 'ES', 39.4699, -0.3763],
  ['Granada', null, null, 'ES', 37.1773, -3.5986],
  ['Palma', null, null, 'ES', 39.5696, 2.6502],
  ['Lisbon', 'Lisboa', 'Lisabona', 'PT', 38.7223, -9.1393],
  ['Porto', 'Oporto', null, 'PT', 41.1579, -8.6291],
  ['Sintra', null, null, 'PT', 38.8029, -9.3817],
  ['Paris', 'París', null, 'FR', 48.8566, 2.3522],
  ['Nice', 'Niza', 'Nisa', 'FR', 43.7102, 7.262],
  ['London', 'Londres', 'Londra', 'GB', 51.5072, -0.1276],
  ['Edinburgh', 'Edimburgo', null, 'GB', 55.9533, -3.1883],
  ['Amsterdam', 'Ámsterdam', null, 'NL', 52.3676, 4.9041],
  ['Berlin', 'Berlín', null, 'DE', 52.52, 13.405],
  ['Munich', 'Múnich', 'München', 'DE', 48.1351, 11.582],
  ['Vienna', 'Viena', 'Viena', 'AT', 48.2082, 16.3738],
  ['Prague', 'Praga', 'Praga', 'CZ', 50.0755, 14.4378],
  ['Copenhagen', 'Copenhague', 'Copenhaga', 'DK', 55.6761, 12.5683],
  ['Zurich', 'Zúrich', 'Zürich', 'CH', 47.3769, 8.5417],
  ['Basel', 'Basilea', null, 'CH', 47.5596, 7.5886],
  ['Bern', 'Berna', 'Berna', 'CH', 46.948, 7.4474],
  ['Lucerne', 'Lucerna', 'Lucerna', 'CH', 47.0502, 8.3093],
  ['Geneva', 'Ginebra', 'Geneva', 'CH', 46.2044, 6.1432],
  ['Strasbourg', 'Estrasburgo', null, 'FR', 48.5734, 7.7521],
  ['Colmar', null, null, 'FR', 48.079, 7.3585],
  ['Bucharest', 'Bucarest', 'București', 'RO', 44.4268, 26.1025],
  ['Chișinău', 'Chisináu', null, 'MD', 47.0105, 28.8638],
  ['San José', null, null, 'CR', 9.9281, -84.0907],
  ['Stockholm', 'Estocolmo', null, 'SE', 59.3293, 18.0686],
  ['Athens', 'Atenas', 'Atena', 'GR', 37.9838, 23.7275],
  ['Santorini', null, null, 'GR', 36.3932, 25.4615],
  ['Istanbul', 'Estambul', null, 'TR', 41.0082, 28.9784],
  ['Marrakesh', 'Marrakech', 'Marrakech', 'MA', 31.6295, -7.9811],
  ['New York', 'Nueva York', null, 'US', 40.7128, -74.006],
  ['Mexico City', 'Ciudad de México', 'Ciudad de México', 'MX', 19.4326, -99.1332],
  ['Cancún', null, null, 'MX', 21.1619, -86.8515],
  ['Buenos Aires', null, null, 'AR', -34.6037, -58.3816],
  ['Tokyo', 'Tokio', null, 'JP', 35.6762, 139.6503],
  ['Kyoto', 'Kioto', null, 'JP', 35.0116, 135.7681],
  ['Osaka', null, null, 'JP', 34.6937, 135.5023],
  ['Bangkok', null, null, 'TH', 13.7563, 100.5018],
  ['Bali', null, null, 'ID', -8.3405, 115.092],
];

/** Lower case without accents, to compare names in any spelling ("Zürich", "Zúrich", "zurich"). */
export const foldName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** The city named in a language (es, ro, else English). */
function cityName([en, es, ro]: City, lang: string): string {
  return (lang === 'es' ? es : lang === 'ro' ? ro : null) ?? en;
}

function cityResult(city: City, lang: string): GeoResult {
  const name = cityName(city, lang);
  const country = countryName(city[3]);
  return { name, label: country ? `${name}, ${country}` : name, country, countryCode: city[3], lat: city[4], lng: city[5] };
}

/** The offline city within 30 km of a point, named in the active language (for an address on the way: "via Basel"). */
export function nearestCity(point: GeoPoint, lang = activeLocale().split('-')[0]): string | undefined {
  const near = CITIES.map((c) => ({ c, km: distanceKm(point, { lat: c[4], lng: c[5] }) }))
    .filter((x) => x.km < 30)
    .sort((a, b) => a.km - b.km)[0];
  return near ? cityName(near.c, lang) : undefined;
}

/** Two results for the same place (the offline city and Stadia's), whatever their spelling. */
export function samePlace(a: GeoPoint, b: GeoPoint): boolean {
  return Math.abs(a.lat - b.lat) < 0.05 && Math.abs(a.lng - b.lng) < 0.05;
}

/**
 * Place search: the offline list of cities, and Stadia Maps' autocomplete,
 * both in the app's language (place names from Stadia, country names from
 * Intl.DisplayNames and the ISO code). The caller waits for a pause in typing
 * and a minimum of characters (`PlaceSearchComponent`); here answers are
 * cached per language and text, and only one request runs at a time: a new
 * search cancels the one under way.
 */
@Injectable({ providedIn: 'root' })
export class GeocodingService {
  private readonly cache = new Map<string, GeoResult[]>();
  private current?: AbortController;
  /** Set after a refusal: why, and until when (Infinity for the session). */
  private blocked?: { reason: MapProblem; until: number };

  /** Cities of the offline list matching the text in any of their names, named in the app's language. */
  searchOffline(query: string): GeoResult[] {
    const q = foldName(query.trim());
    if (q.length < 2) return [];
    const lang = language();
    return CITIES.filter((city) => {
      const names = [city[0], city[1], city[2]].filter((n): n is string => !!n).map(foldName);
      return names.some((n) => n.startsWith(q)) || foldName(cityResult(city, lang).label).includes(q);
    })
      .slice(0, 5)
      .map((city) => cityResult(city, lang));
  }

  async search(query: string, signal?: AbortSignal): Promise<GeoResult[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    const lang = language();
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
    const results = (data.features ?? []).filter((f) => f.geometry?.coordinates?.length === 2).map((f) => stadiaResult(f));
    this.cache.set(key, results);
    return results;
  }
}

/** The app's language as Stadia takes it: the subtag ("es" from "es-ES"). */
function language(): string {
  return activeLocale().split('-')[0];
}

/**
 * A Stadia feature as a result. Stadia names places in the requested language;
 * the country comes from its ISO code through Intl, so it reads the same as
 * everywhere else in the app (Stadia's own name is the fallback).
 */
export function stadiaResult(f: StadiaFeature): GeoResult {
  const [lng, lat] = f.geometry.coordinates;
  const p = f.properties;
  const label = p.label ?? p.name ?? '';
  const name = p.name || label.split(',')[0];
  const country = countryName(p.country_code) ?? p.country;
  // Stadia's label ends with its own country name: swap it for Intl's.
  const localLabel = p.country && country && label.endsWith(p.country) ? label.slice(0, label.length - p.country.length) + country : label;
  return { name, label: localLabel, country, countryCode: p.country_code?.toUpperCase(), lat, lng };
}
