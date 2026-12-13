import { BadRequestException } from '@nestjs/common';
import { AdminInsightsController } from './admin-insights.controller';
import { AdminInsightsService } from './admin-insights.service';
import { AdminTravelerActivityService } from './admin-traveler-activity.service';

describe('AdminInsightsController', () => {
  const travelers = jest.fn().mockResolvedValue({});
  const people = jest.fn().mockResolvedValue({});
  const timeline = jest.fn().mockResolvedValue({});
  const behavior = jest.fn().mockResolvedValue({});
  const controller = new AdminInsightsController(
    { travelers } as unknown as AdminInsightsService,
    { people, timeline, behavior } as unknown as AdminTravelerActivityService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('defaults to a 30-day window', async () => {
    await controller.travelers();
    expect(travelers).toHaveBeenCalledWith(30);
  });

  it.each([
    ['7', 7],
    ['90', 90],
    ['all', null],
  ])('maps days=%s to %p', async (days, expected) => {
    await controller.travelers(days);
    expect(travelers).toHaveBeenCalledWith(expected);
  });

  it('rejects any other window', () => {
    expect(() => controller.travelers('365')).toThrow(BadRequestException);
    expect(travelers).not.toHaveBeenCalled();
  });

  it('passes a drill-down through', async () => {
    await controller.people('searchers', '7', 'state', 'TN');
    expect(people).toHaveBeenCalledWith('searchers', 7, 'state', 'TN');
  });

  it('rejects unknown drill-down metrics', () => {
    expect(() => controller.people('everything')).toThrow(BadRequestException);
    expect(people).not.toHaveBeenCalled();
  });

  it('audits who opened a timeline', async () => {
    await controller.timeline('11111111-1111-1111-1111-111111111111', {
      user: { sub: 'admin-1' },
      ip: '1.2.3.4',
    } as never);
    expect(timeline).toHaveBeenCalledWith(
      '11111111-1111-1111-1111-111111111111',
      'admin-1',
      '1.2.3.4',
    );
  });

  it('behavior report uses the same windows', async () => {
    await controller.behavior('all');
    expect(behavior).toHaveBeenCalledWith(null);
  });
});
