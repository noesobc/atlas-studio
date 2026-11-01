import { Injectable } from '@angular/core';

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
  ['Nápoles', 'Italia', 40.8518, 14.2681],
  ['Roma', 'Italia', 41.9028, 12.4964],
  ['Florencia', 'Italia', 43.7696, 11.2558],
  ['Venecia', 'Italia', 45.4408, 12.3155],
  ['Milán', 'Italia', 45.4642, 9.19],
  ['Positano', 'Italia', 40.6281, 14.485],
  ['Amalfi', 'Italia', 40.634, 14.6027],
  ['Sorrento', 'Italia', 40.6263, 14.3758],
  ['Capri', 'Italia', 40.5507, 14.2426],
  ['Praiano', 'Italia', 40.6122, 14.5233],
  ['Ravello', 'Italia', 40.6492, 14.6117],
  ['Barcelona', 'España', 41.3874, 2.1686],
  ['Madrid', 'España', 40.4168, -3.7038],
  ['Sevilla', 'España', 37.3891, -5.9845],
  ['Valencia', 'España', 39.4699, -0.3763],
  ['Granada', 'España', 37.1773, -3.5986],
  ['Palma', 'España', 39.5696, 2.6502],
  ['Lisboa', 'Portugal', 38.7223, -9.1393],
  ['Oporto', 'Portugal', 41.1579, -8.6291],
  ['Sintra', 'Portugal', 38.8029, -9.3817],
  ['París', 'Francia', 48.8566, 2.3522],
  ['Niza', 'Francia', 43.7102, 7.262],
  ['Londres', 'Reino Unido', 51.5072, -0.1276],
  ['Edimburgo', 'Reino Unido', 55.9533, -3.1883],
  ['Ámsterdam', 'Países Bajos', 52.3676, 4.9041],
  ['Berlín', 'Alemania', 52.52, 13.405],
  ['Múnich', 'Alemania', 48.1351, 11.582],
  ['Viena', 'Austria', 48.2082, 16.3738],
  ['Praga', 'Chequia', 50.0755, 14.4378],
  ['Copenhague', 'Dinamarca', 55.6761, 12.5683],
  ['Zúrich', 'Suiza', 47.3769, 8.5417],
  ['Basilea', 'Suiza', 47.5596, 7.5886],
  ['Berna', 'Suiza', 46.948, 7.4474],
  ['Lucerna', 'Suiza', 47.0502, 8.3093],
  ['Ginebra', 'Suiza', 46.2044, 6.1432],
  ['Estrasburgo', 'Francia', 48.5734, 7.7521],
  ['Colmar', 'Francia', 48.079, 7.3585],
  ['San José', 'Costa Rica', 9.9281, -84.0907],
  ['Estocolmo', 'Suecia', 59.3293, 18.0686],
  ['Atenas', 'Grecia', 37.9838, 23.7275],
  ['Santorini', 'Grecia', 36.3932, 25.4615],
  ['Estambul', 'Turquía', 41.0082, 28.9784],
  ['Marrakech', 'Marruecos', 31.6295, -7.9811],
  ['Nueva York', 'Estados Unidos', 40.7128, -74.006],
  ['Ciudad de México', 'México', 19.4326, -99.1332],
  ['Cancún', 'México', 21.1619, -86.8515],
  ['Buenos Aires', 'Argentina', -34.6037, -58.3816],
  ['Tokio', 'Japón', 35.6762, 139.6503],
  ['Kioto', 'Japón', 35.0116, 135.7681],
  ['Osaka', 'Japón', 34.6937, 135.5023],
  ['Bangkok', 'Tailandia', 13.7563, 100.5018],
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

    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&accept-language=es&q=${encodeURIComponent(q)}`;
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
