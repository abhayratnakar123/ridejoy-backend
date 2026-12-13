import { OsrmClient } from './osrm.client';

describe('OsrmClient', () => {
  const ORIGINAL = global.fetch;
  afterEach(() => {
    global.fetch = ORIGINAL;
  });

  it('builds the URL with lng,lat;lng,lat path and overview=full geojson', async () => {
    let captured = '';
    global.fetch = (async (url: string) => {
      captured = url;
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [
            {
              geometry: { type: 'LineString', coordinates: [] },
              distance: 0,
              duration: 0,
            },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    const client = new OsrmClient();
    await client.route([
      { lat: 39.7, lng: -104.9 },
      { lat: 40.7, lng: -111.8 },
    ]);
    expect(captured).toContain('/route/v1/driving/-104.9,39.7;-111.8,40.7');
    expect(captured).toContain('overview=full');
    expect(captured).toContain('geometries=geojson');
  });

  it('throws on non-2xx', async () => {
    global.fetch = (async () =>
      new Response('Bad', { status: 400 })) as typeof fetch;
    const client = new OsrmClient();
    await expect(
      client.route([
        { lat: 0, lng: 0 },
        { lat: 1, lng: 1 },
      ]),
    ).rejects.toThrow(/OSRM 400/);
  });

  it('rejects requests with fewer than 2 coords', async () => {
    const client = new OsrmClient();
    await expect(client.route([{ lat: 0, lng: 0 }])).rejects.toThrow(
      /at least 2/,
    );
  });
});
