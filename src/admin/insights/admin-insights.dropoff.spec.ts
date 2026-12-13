import { AdminInsightsService } from './admin-insights.service';

describe('AdminInsightsService.dropoff', () => {
  it('lays the website and app funnels side by side', async () => {
    const query = jest
      .fn()
      // web funnel
      .mockResolvedValueOnce([
        {
          visited: '40',
          viewed_stay: '20',
          tapped_book: '5',
          checkout: '3',
          paid: '1',
          signups: '4',
        },
      ])
      // app funnel
      .mockResolvedValueOnce([
        {
          visited: '30',
          viewed_stay: '12',
          tapped_book: '6',
          checkout: '2',
          paid: '0',
          signups: '9',
        },
      ])
      // sources, landing pages (countBy) and top pages
      .mockResolvedValueOnce([{ key: 'facebook', count: '25' }])
      .mockResolvedValueOnce([{ key: '/', count: '30' }])
      .mockResolvedValueOnce([{ key: '/find-a-stay', count: '18' }]);
    const svc = new AdminInsightsService({ query } as never);

    const r = await svc.dropoff(30);

    expect(r.web.map((s) => s.visitors)).toEqual([40, 20, 5, 3, 1]);
    expect(r.app.map((s) => s.visitors)).toEqual([30, 12, 6, 2, 0]);
    expect(r.web[2].label).toBe('Clicked Book');
    expect(r.signups).toEqual({ web: 4, app: 9 });
    expect(r.webSources).toEqual([{ key: 'facebook', count: 25 }]);
    expect(r.webTopPages).toEqual([{ key: '/find-a-stay', count: 18 }]);
  });
});
