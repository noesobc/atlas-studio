import { countryName, foldName, GeocodingError, GeocodingService, samePlace, stadiaResult } from './geocoding.service';
import { setActiveLanguage } from './i18n/locale';
import { autocompleteUrl, problemFromStatus, TILE_ATTRIBUTION, TILE_URL } from '../map/map-provider';

const feature = (name: string, label: string, lng: number, lat: number) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lng, lat] },
  properties: { name, label, country: 'Japan' },
});

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('Stadia Maps', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('uses Stadia tiles with the required attribution and no key on the web', () => {
    expect(TILE_URL).toBe('https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png');
    for (const credit of ['Stadia Maps', 'OpenMapTiles', 'OpenStreetMap']) expect(TILE_ATTRIBUTION).toContain(credit);
    expect(autocompleteUrl('Kyoto st', 'es')).toBe('https://api.stadiamaps.com/geocoding/v1/autocomplete?text=Kyoto%20st&size=6&lang=es');
  });

  it('tells a spent quota and an unauthorized domain apart', () => {
    expect(problemFromStatus(429)).toBe('quota');
    expect(problemFromStatus(401)).toBe('unauthorized');
    expect(problemFromStatus(403)).toBe('unauthorized');
    expect(problemFromStatus(500)).toBeNull();
  });

  it('turns autocomplete features into places, and answers the same text from the cache', async () => {
    fetchMock.mockResolvedValue(answer({ features: [feature('Kyoto Station', 'Kyoto Station, Kyoto, Japan', 135.7588, 34.9858)] }));
    const geo = new GeocodingService();
    const results = await geo.search('Kyoto Sta');
    expect(results).toEqual([{ name: 'Kyoto Station', label: 'Kyoto Station, Kyoto, Japan', country: 'Japan', lat: 34.9858, lng: 135.7588 }]);
    expect(await geo.search(' kyoto sta ')).toBe(results);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('api.stadiamaps.com/geocoding/v1/autocomplete?text=Kyoto%20Sta');
  });

  it('runs one request at a time: a new search cancels the one under way', async () => {
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      signals.push(init.signal!);
      return new Promise((resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        setTimeout(() => resolve(answer({ features: [] })), 20);
      });
    });
    const geo = new GeocodingService();
    const first = geo.search('Osak');
    const second = geo.search('Osaka');
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(second).resolves.toEqual([]);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });

  it('stops asking after a refusal, and says why', async () => {
    fetchMock.mockResolvedValue(answer({}, 429));
    const geo = new GeocodingService();
    await expect(geo.search('Lisbo')).rejects.toEqual(new GeocodingError('quota'));
    await expect(geo.search('Lisbon')).rejects.toMatchObject({ reason: 'quota' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValue(answer({}, 401));
    const other = new GeocodingService();
    await expect(other.search('Porto')).rejects.toMatchObject({ reason: 'unauthorized' });
  });

  it('reports a network failure as unavailable, and keeps the offline cities', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const geo = new GeocodingService();
    await expect(geo.search('Rome')).rejects.toMatchObject({ reason: 'unavailable' });
    expect(geo.searchOffline('Kyo').map((r) => r.name)).toContain('Kyoto');
  });
});

describe('place names in the app language', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setActiveLanguage('en');
  });

  it('names countries from their ISO code with Intl, in each language', () => {
    expect(countryName('CH', 'es-ES')).toBe('Suiza');
    expect(countryName('NL', 'es-ES')).toBe('Países Bajos');
    expect(countryName('CH', 'ro-RO')).toBe('Elveția');
    expect(countryName('nl', 'en-US')).toBe('Netherlands');
    expect(countryName(undefined)).toBeUndefined();
    expect(countryName('XYZ')).toBeUndefined();
  });

  it('offers the offline cities in the active language, found by any of their names', () => {
    const geo = new GeocodingService();
    setActiveLanguage('es');
    expect(geo.searchOffline('Zur')[0]).toMatchObject({ name: 'Zúrich', country: 'Suiza', countryCode: 'CH', label: 'Zúrich, Suiza' });
    expect(geo.searchOffline('Ámster')[0]).toMatchObject({ name: 'Ámsterdam', country: 'Países Bajos' });
    expect(geo.searchOffline('Lisbon')[0]).toMatchObject({ name: 'Lisboa', country: 'Portugal' });
    setActiveLanguage('ro');
    expect(geo.searchOffline('Zúrich')[0]).toMatchObject({ name: 'Zürich', country: 'Elveția' });
    setActiveLanguage('en');
    expect(geo.searchOffline('zürich')[0]).toMatchObject({ name: 'Zurich', country: 'Switzerland', label: 'Zurich, Switzerland' });
  });

  it("asks Stadia in the active language and names the country with Intl from the ISO code", async () => {
    setActiveLanguage('es');
    fetchMock.mockResolvedValue(
      answer({
        features: [{ geometry: { coordinates: [8.54, 47.37] }, properties: { name: 'Zúrich', label: 'Zúrich, Schweiz', country: 'Schweiz', country_code: 'CH' } }],
      }),
    );
    const [zurich] = await new GeocodingService().search('Zurich');
    expect(String(fetchMock.mock.calls[0][0])).toContain('&lang=es');
    expect(zurich).toEqual({ name: 'Zúrich', label: 'Zúrich, Suiza', country: 'Suiza', countryCode: 'CH', lat: 47.37, lng: 8.54 });
  });

  it('keeps Stadia’s country name when there is no ISO code', () => {
    expect(stadiaResult({ geometry: { coordinates: [1, 2] }, properties: { name: 'Somewhere', label: 'Somewhere, Atlantis', country: 'Atlantis' } })).toMatchObject({ country: 'Atlantis', label: 'Somewhere, Atlantis' });
  });

  it('recognises the same place across spellings, to offer it once', () => {
    expect(samePlace({ lat: 47.3769, lng: 8.5417 }, { lat: 47.37, lng: 8.54 })).toBe(true);
    expect(samePlace({ lat: 47.3769, lng: 8.5417 }, { lat: 46.948, lng: 7.4474 })).toBe(false);
    expect(foldName('Zürich')).toBe(foldName('Zúrich'));
  });
});
