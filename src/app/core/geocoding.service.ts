import { Injectable } from '@angular/core';
import { activeLocale } from './i18n/locale';

export interface GeoResult {
  name: string;
  label: string;
  country?: string;
  lat: number;
  lng: number;
}

interface NominatimResult {
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  address?: { country?: string };
}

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

/** Place search backed by OpenStreetMap Nominatim. */
@Injectable({ providedIn: 'root' })
export class GeocodingService {
  private readonly cache = new Map<string, GeoResult[]>();

  searchOffline(query: string): GeoResult[] {
    const q = normalize(query.trim());
    if (q.length < 2) return [];
    return GAZETTEER.filter((g) => normalize(g.name).startsWith(q) || normalize(g.label).includes(q)).slice(0, 5);
  }

  async search(query: string, signal?: AbortSignal): Promise<GeoResult[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    const cached = this.cache.get(q.toLowerCase());
    if (cached) return cached;

    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&accept-language=${activeLocale()}&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Geocoding ${res.status}`);
    const data = (await res.json()) as NominatimResult[];
    const results = data.map((r) => ({
      name: r.name || r.display_name.split(',')[0],
      label: r.display_name,
      country: r.address?.country,
      lat: Number(r.lat),
      lng: Number(r.lon),
    }));
    this.cache.set(q.toLowerCase(), results);
    return results;
  }
}
