import { GeocodingError, GeocodingService } from './geocoding.service';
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
