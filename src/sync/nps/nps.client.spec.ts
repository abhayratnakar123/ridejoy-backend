import { NpsClient } from './nps.client';

describe('NpsClient', () => {
  const ORIGINAL_FETCH = global.fetch;

  afterEach(() => {
    global.fetch = ORIGINAL_FETCH;
  });

  it('builds the URL with query params and X-Api-Key header', async () => {
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    global.fetch = (async (input: string, init: RequestInit) => {
      capturedUrl = input;
      capturedHeaders = init.headers as Record<string, string>;
      return new Response(
        JSON.stringify({ total: '0', limit: '10', start: '0', data: [] }),
        { status: 200, headers: { 'X-RateLimit-Remaining': '999' } },
      );
    }) as typeof fetch;

    const client = new NpsClient('https://api.nps.gov/v1', 'k'.repeat(40));
    await client.listParks({
      stateCode: ['WY', 'MT'],
      limit: 10,
      start: 0,
      fields: ['images', 'activities'],
    });

    expect(capturedUrl).toContain('https://api.nps.gov/v1/parks');
    expect(capturedUrl).toContain('stateCode=WY%2CMT');
    expect(capturedUrl).toContain('limit=10');
    expect(capturedUrl).toContain('fields=images%2Cactivities');
    expect(capturedHeaders['X-Api-Key']).toBe('k'.repeat(40));
  });

  it('throws on non-2xx response', async () => {
    global.fetch = (async () =>
      new Response('Too Many Requests', { status: 429 })) as typeof fetch;
    const client = new NpsClient('https://api.nps.gov/v1', 'k');
    await expect(client.listParks({})).rejects.toThrow(/NPS API 429/);
  });

  it('returns parsed data + rate-limit headroom on success', async () => {
    global.fetch = (async () =>
      new Response(
        JSON.stringify({
          total: '1',
          limit: '50',
          start: '0',
          data: [{ id: 'i', parkCode: 'yell', fullName: 'Yellowstone' }],
        }),
        { status: 200, headers: { 'X-RateLimit-Remaining': '950' } },
      )) as typeof fetch;
    const client = new NpsClient('https://api.nps.gov/v1', 'k');
    const res = await client.listParks({});
    expect(res.data).toHaveLength(1);
    expect(res.data[0].parkCode).toBe('yell');
    expect(res.rateLimitRemaining).toBe(950);
  });

  it('listAlerts hits /alerts with correct headers', async () => {
    let capturedUrl = '';
    global.fetch = (async (input: string, init: RequestInit) => {
      capturedUrl = input;
      void init;
      return new Response(
        JSON.stringify({ total: '0', limit: '50', start: '0', data: [] }),
        { status: 200 },
      );
    }) as typeof fetch;

    const client = new NpsClient('https://api.nps.gov/v1', 'k');
    const res = await client.listAlerts({ parkCode: ['yell'] });
    expect(capturedUrl).toContain('https://api.nps.gov/v1/alerts');
    expect(capturedUrl).toContain('parkCode=yell');
    expect(res.data).toEqual([]);
  });

  it('listCampgrounds hits /campgrounds with fields param', async () => {
    let capturedUrl = '';
    global.fetch = (async (input: string, init: RequestInit) => {
      capturedUrl = input;
      void init;
      return new Response(
        JSON.stringify({ total: '0', limit: '50', start: '0', data: [] }),
        { status: 200 },
      );
    }) as typeof fetch;

    const client = new NpsClient('https://api.nps.gov/v1', 'k');
    await client.listCampgrounds({ fields: ['amenities'] });
    expect(capturedUrl).toContain('https://api.nps.gov/v1/campgrounds');
    expect(capturedUrl).toContain('fields=amenities');
  });

  it('listPlaces hits /places', async () => {
    let capturedUrl = '';
    global.fetch = (async (input: string) => {
      capturedUrl = input;
      return new Response(
        JSON.stringify({ total: '0', limit: '50', start: '0', data: [] }),
        { status: 200 },
      );
    }) as typeof fetch;
    const client = new NpsClient('https://api.nps.gov/v1', 'k');
    await client.listPlaces({ parkCode: ['yell'] });
    expect(capturedUrl).toContain('https://api.nps.gov/v1/places');
    expect(capturedUrl).toContain('parkCode=yell');
  });

  it('listThingsToDo hits /thingstodo', async () => {
    let capturedUrl = '';
    global.fetch = (async (input: string) => {
      capturedUrl = input;
      return new Response(
        JSON.stringify({ total: '0', limit: '50', start: '0', data: [] }),
        { status: 200 },
      );
    }) as typeof fetch;
    const client = new NpsClient('https://api.nps.gov/v1', 'k');
    await client.listThingsToDo({ parkCode: ['yell'] });
    expect(capturedUrl).toContain('https://api.nps.gov/v1/thingstodo');
  });

  it('listVisitorCenters hits /visitorcenters', async () => {
    let capturedUrl = '';
    global.fetch = (async (input: string) => {
      capturedUrl = input;
      return new Response(
        JSON.stringify({ total: '0', limit: '50', start: '0', data: [] }),
        { status: 200 },
      );
    }) as typeof fetch;
    const client = new NpsClient('https://api.nps.gov/v1', 'k');
    await client.listVisitorCenters({ parkCode: ['yell'] });
    expect(capturedUrl).toContain('https://api.nps.gov/v1/visitorcenters');
  });

  it('listWebcams hits /webcams', async () => {
    let capturedUrl = '';
    global.fetch = (async (input: string) => {
      capturedUrl = input;
      return new Response(
        JSON.stringify({ total: '0', limit: '50', start: '0', data: [] }),
        { status: 200 },
      );
    }) as typeof fetch;
    const client = new NpsClient('https://api.nps.gov/v1', 'k');
    await client.listWebcams({});
    expect(capturedUrl).toContain('https://api.nps.gov/v1/webcams');
  });
});
